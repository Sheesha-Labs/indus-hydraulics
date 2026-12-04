import 'server-only'
import { excludedForTender } from '../tenders/approved-makes'
import { scenarioChanges, type ScenarioKey } from '@indus/ops-core'
import { opsDb, type $Enums, type Prisma } from '@indus/ops-db'
import { SafeError } from '../../lib/safe-message'
import { TX_OPTIONS } from '../../lib/tx-options'
import { bumpCounters, recordCounterKey } from '../assistant/live-counter'
import { setActor, writeTracked } from '../assistant/write-tracked'
import { loadCompare } from './compare-load'
import { ensureDeviationsForLine } from './deviations'

/**
 * Picks on Compare (S16-T02, board 148). Every pick is a new line_selection row, the previous one kept and marked
 * not current, so the history stays; the enquiry line points at its current quote line. A person's pick on a cell
 * is an override ("custom"); applying a scenario re-picks only lines without a person's override unless asked;
 * Accept turns the Assistant's suggestion into the person's pick.
 */
type Tx = Prisma.TransactionClient
export interface Picker {
  id: string
  initials: string
}

async function selectIn(
  tx: Tx,
  input: {
    enquiryId: string
    enquiryLineId: string
    supplierQuoteLineId: string
    by: $Enums.SelectedBy
    scenario: $Enums.SelectionScenario
    reason: string | null
    userId: string | null
    actionId?: string | null
  }
): Promise<boolean> {
  const ql = await tx.supplierQuoteLine.findUnique({
    where: { id: input.supplierQuoteLineId },
    select: {
      enquiryLineId: true,
      quote: {
        select: {
          status: true,
          enquiryId: true,
          supplier: { select: { name: true, supplierProfile: { select: { blockedAt: true } } } },
        },
      },
    },
  })
  if (!ql || ql.enquiryLineId !== input.enquiryLineId || ql.quote.enquiryId !== input.enquiryId)
    throw new SafeError('That quote is not for this line.')
  if (ql.quote.status !== 'confirmed') throw new SafeError('Only a confirmed quote can be picked.')
  if (ql.quote.supplier.supplierProfile?.blockedAt)
    throw new SafeError('That supplier is blocked; its quotes cannot be picked.')
  // S32-T04: an offer excluded on a tender's approved-make check (board 175) is not picked.
  if (await excludedForTender(tx, input.supplierQuoteLineId))
    throw new SafeError('That offer is excluded: its make is not on the buyer’s approved list.')
  const prev = await tx.lineSelection.findFirst({
    where: { enquiryLineId: input.enquiryLineId, isCurrent: true },
    select: { id: true, supplierQuoteLineId: true, scenario: true, selectedBy: true },
  })
  if (
    prev?.supplierQuoteLineId === input.supplierQuoteLineId &&
    prev.scenario === input.scenario &&
    prev.selectedBy === input.by
  )
    return false
  const actor = input.userId
    ? { kind: 'user' as const, id: input.userId }
    : { kind: 'assistant' as const }
  await writeTracked(
    tx,
    {
      actor,
      ...(input.actionId ? { actionId: input.actionId } : {}),
      enquiryId: input.enquiryId,
      subjectType: 'enquiry_line',
      subjectId: input.enquiryLineId,
      changes: [
        {
          field: 'selection.supplierQuoteLineId',
          before: prev?.supplierQuoteLineId ?? null,
          after: input.supplierQuoteLineId,
          kind: 'supplier',
        },
        // The same source re-picked as an override (or accepted) is still a decision on the record.
        {
          field: 'selection.scenario',
          before: prev?.scenario ?? null,
          after: input.scenario,
          kind: 'decision',
        },
      ],
      note:
        input.scenario === 'custom'
          ? `Picked ${ql.quote.supplier.name} · override · ${input.reason ?? ''}`.trim()
          : input.scenario === 'assistant_pick' && input.by === 'user'
            ? `Picked ${ql.quote.supplier.name} (accepted Assistant's pick)`
            : `Picked ${ql.quote.supplier.name} (${input.scenario.replace('_', ' ')})`,
    },
    async (t) => {
      if (prev) await t.lineSelection.update({ where: { id: prev.id }, data: { isCurrent: false } })
      await t.lineSelection.create({
        data: {
          enquiryLineId: input.enquiryLineId,
          supplierQuoteLineId: input.supplierQuoteLineId,
          selectedBy: input.by,
          scenario: input.scenario,
          reason: input.reason,
          userId: input.userId,
          actionId: input.actionId ?? null,
        },
      })
      await t.enquiryLine.update({
        where: { id: input.enquiryLineId },
        data: { selectedQuoteLineId: input.supplierQuoteLineId },
      })
    }
  )
  // Board 150: what the picked quote differs in is captured once, on the line.
  await ensureDeviationsForLine(tx, input.enquiryLineId, input.supplierQuoteLineId)
  return true
}

async function enquiryOf(enquiryLineId: string) {
  const l = await opsDb.enquiryLine.findUnique({
    where: { id: enquiryLineId },
    select: { enquiryId: true, enquiry: { select: { ref: true } } },
  })
  if (!l) throw new SafeError('That line is not on an enquiry.')
  return l
}

/** A person picks a cell, with a reason (board 148 popover). */
export async function pickCell(
  input: { enquiryLineId: string; supplierQuoteLineId: string; reason: string },
  who: Picker
): Promise<{ enquiryRef: string }> {
  const reason = input.reason.trim()
  if (reason.length < 3) throw new SafeError('Say why you pick this source.')
  const l = await enquiryOf(input.enquiryLineId)
  // Board 152's rule: an override that differs from #18's pick is evidence for the learner; one equal to it is not.
  const rec = await opsDb.assistantAction.findFirst({
    where: {
      actionKey: 'recommend_sources',
      subjectId: l.enquiryId,
      state: { in: ['proposed', 'done'] },
    },
    orderBy: { createdAt: 'desc' },
    select: { id: true, output: true },
  })
  const suggested = (
    rec?.output as {
      lines?: { lineId: string; supplierId: string; quoteLineId: string; no: number }[]
    } | null
  )?.lines?.find((x) => x.lineId === input.enquiryLineId)
  await opsDb.$transaction(async (tx) => {
    await setActor(tx, { kind: 'user', id: who.id })
    await selectIn(tx, {
      enquiryId: l.enquiryId,
      enquiryLineId: input.enquiryLineId,
      supplierQuoteLineId: input.supplierQuoteLineId,
      by: 'user',
      scenario: 'custom',
      reason,
      userId: who.id,
    })
    if (rec && suggested && suggested.quoteLineId !== input.supplierQuoteLineId) {
      const chosen = await tx.supplierQuoteLine.findUniqueOrThrow({
        where: { id: input.supplierQuoteLineId },
        select: { quote: { select: { supplierId: true } } },
      })
      await tx.preferenceSignal.create({
        data: {
          kind: 'override',
          actionId: rec.id,
          actionKey: 'recommend_sources',
          companyId: chosen.quote.supplierId,
          payload: {
            lineNo: suggested.no,
            suggestedSupplierId: suggested.supplierId,
            chosenSupplierId: chosen.quote.supplierId,
            reason,
          } as Prisma.InputJsonValue,
          createdById: who.id,
        },
      })
    }
    await bumpCounters([recordCounterKey(l.enquiry.ref)], 1, tx)
  }, TX_OPTIONS)
  return { enquiryRef: l.enquiry.ref }
}

/** Applies a scenario card's picks; a person's overrides stay unless `replaceOverrides`. */
export async function selectScenario(
  input: { ref: string; scenario: ScenarioKey; replaceOverrides?: boolean },
  who: Picker
): Promise<{ changed: number }> {
  const c = await loadCompare(input.ref)
  if (!c) throw new SafeError('That enquiry is not here.')
  const target = c.scenarios.find((s) => s.key === input.scenario)!
  const current = Object.fromEntries(
    [...c.current.entries()].map(([line, s]) => [
      line,
      { supplierId: s.supplierId, byPerson: s.scenario === 'custom' },
    ])
  )
  const changes = scenarioChanges(target.picks, current, !input.replaceOverrides)
  let changed = 0
  await opsDb.$transaction(async (tx) => {
    await setActor(tx, { kind: 'user', id: who.id })
    for (const [lineId, supplierId] of Object.entries(changes)) {
      const row = c.matrix.rows.find((r) => r.line.id === lineId)!
      const cell = row.cells[supplierId]
      if (cell?.kind !== 'quote') continue
      if (
        await selectIn(tx, {
          enquiryId: c.e.id,
          enquiryLineId: lineId,
          supplierQuoteLineId: cell.quoteLineId,
          by: 'user',
          scenario: input.scenario,
          reason: null,
          userId: who.id,
        })
      )
        changed++
    }
    await bumpCounters([recordCounterKey(c.e.ref)], 1, tx)
  }, TX_OPTIONS)
  return { changed }
}

/** "Accept" on a line: the Assistant's suggested source becomes the person's pick. */
export async function acceptPick(
  input: { ref: string; enquiryLineId: string; supplierQuoteLineId: string },
  who: Picker
): Promise<void> {
  const l = await enquiryOf(input.enquiryLineId)
  if (l.enquiry.ref !== input.ref) throw new SafeError('That line is not on this enquiry.')
  await opsDb.$transaction(async (tx) => {
    await setActor(tx, { kind: 'user', id: who.id })
    await selectIn(tx, {
      enquiryId: l.enquiryId,
      enquiryLineId: input.enquiryLineId,
      supplierQuoteLineId: input.supplierQuoteLineId,
      by: 'user',
      scenario: 'assistant_pick',
      reason: "Accepted the Assistant's pick",
      userId: who.id,
    })
    await bumpCounters([recordCounterKey(l.enquiry.ref)], 1, tx)
  }, TX_OPTIONS)
}

/** #18 above Suggest (S16-T04): the Assistant picks lines without a person's override. */
export async function assistantSelect(
  input: {
    enquiryId: string
    picks: { enquiryLineId: string; supplierQuoteLineId: string; reason: string }[]
    actionId: string
  },
  tx: Tx
): Promise<number> {
  let n = 0
  for (const p of input.picks) {
    const cur = await tx.lineSelection.findFirst({
      where: { enquiryLineId: p.enquiryLineId, isCurrent: true },
      select: { scenario: true, selectedBy: true },
    })
    if (cur && cur.selectedBy === 'user') continue
    if (
      await selectIn(tx, {
        enquiryId: input.enquiryId,
        enquiryLineId: p.enquiryLineId,
        supplierQuoteLineId: p.supplierQuoteLineId,
        by: 'assistant',
        scenario: 'assistant_pick',
        reason: p.reason,
        userId: null,
        actionId: input.actionId,
      })
    )
      n++
  }
  return n
}

/** Board 153 "Keep v2": the supplier revised a picked quote; the person keeps the revised line (the same line on v2). */
export async function keepRevised(
  input: { ref: string; enquiryLineId: string },
  who: Picker
): Promise<void> {
  const l = await enquiryOf(input.enquiryLineId)
  if (l.enquiry.ref !== input.ref) throw new SafeError('That line is not on this enquiry.')
  const cur = await opsDb.lineSelection.findFirst({
    where: { enquiryLineId: input.enquiryLineId, isCurrent: true },
    select: { scenario: true, supplierQuoteLine: { select: { quoteId: true } } },
  })
  if (!cur) throw new SafeError('Nothing is picked on that line.')
  const v2 = await opsDb.supplierQuoteLine.findFirst({
    where: {
      enquiryLineId: input.enquiryLineId,
      quote: { supersedesId: cur.supplierQuoteLine.quoteId, status: 'confirmed' },
    },
    select: { id: true },
  })
  if (!v2) throw new SafeError('The revised quote has no price for this line yet.')
  await opsDb.$transaction(async (tx) => {
    await setActor(tx, { kind: 'user', id: who.id })
    await selectIn(tx, {
      enquiryId: l.enquiryId,
      enquiryLineId: input.enquiryLineId,
      supplierQuoteLineId: v2.id,
      by: 'user',
      scenario: cur.scenario,
      reason: 'Kept the revised quote (v2)',
      userId: who.id,
    })
    await bumpCounters([recordCounterKey(l.enquiry.ref)], 1, tx)
  }, TX_OPTIONS)
}
