import 'server-only'
import { partNoNorm } from '@indus/ops-core'
import { opsDb, type Prisma } from '@indus/ops-db'
import { SafeError } from '../../lib/safe-message'
import { TX_OPTIONS } from '../../lib/tx-options'
import { bumpCounters } from '../assistant/live-counter'
import { setActor, writeTracked } from '../assistant/write-tracked'
import { rfqsLiveKey } from '../sourcing/recipient-transition'
import type { Person } from './manage'

/**
 * Board 145's two decisions (S15-T06, Owner). A revised quote (v2) superseded v1, and work built on v1 was flagged
 * "supplier revised". Rebuild re-points the line selections and the DRAFT quotation lines from v1's lines to the
 * matching v2 lines and marks those quotation lines for repricing (S17 prices them); a sent quotation is never
 * touched (S23 proposes a revision). Keep v1 prices records the decision with a reason and clears the flags, v1
 * lines staying referenced. Neither changes a price on its own.
 */
type Tx = Prisma.TransactionClient

async function pairs(tx: Tx, v2Id: string) {
  const v2 = await tx.supplierQuote.findUniqueOrThrow({
    where: { id: v2Id },
    select: {
      id: true,
      status: true,
      supersedesId: true,
      enquiryId: true,
      enquiry: { select: { ref: true } },
      lines: { select: { id: true, enquiryLineId: true, offeredPartNo: true } },
    },
  })
  if (!v2.supersedesId) throw new SafeError('This quote is not a revision.')
  const v1Lines = await tx.supplierQuoteLine.findMany({
    where: { quoteId: v2.supersedesId },
    select: { id: true, enquiryLineId: true, offeredPartNo: true },
  })
  const match = new Map<string, string>()
  for (const a of v1Lines) {
    const b =
      v2.lines.find((x) => a.enquiryLineId && x.enquiryLineId === a.enquiryLineId) ??
      v2.lines.find(
        (x) =>
          partNoNorm(x.offeredPartNo) && partNoNorm(x.offeredPartNo) === partNoNorm(a.offeredPartNo)
      )
    if (b) match.set(a.id, b.id)
  }
  return { v2, v1Lines, match }
}

export async function rebuildFromV2(
  v2Id: string,
  who: Person
): Promise<{ selections: number; quotationLines: number }> {
  if (who.role !== 'owner') throw new SafeError('Rebuilding quotation lines is the Owner’s.')
  return opsDb.$transaction(async (tx) => {
    await setActor(tx, { kind: 'user', id: who.id })
    const { v2, v1Lines, match } = await pairs(tx, v2Id)
    const actor = { kind: 'user' as const, id: who.id }
    let selections = 0
    const sels = await tx.lineSelection.findMany({
      where: { supplierQuoteLineId: { in: v1Lines.map((l) => l.id) }, isCurrent: true },
      select: {
        id: true,
        enquiryLineId: true,
        supplierQuoteLineId: true,
        selectedBy: true,
        scenario: true,
        reason: true,
      },
    })
    for (const s of sels) {
      const to = match.get(s.supplierQuoteLineId)
      if (!to) continue
      await writeTracked(
        tx,
        {
          actor,
          enquiryId: v2.enquiryId,
          subjectType: 'enquiry_line',
          subjectId: s.enquiryLineId,
          changes: [
            {
              field: 'selection.supplierQuoteLineId',
              before: s.supplierQuoteLineId,
              after: to,
              kind: 'supplier',
            },
          ],
          note: 'Rebuilt on the revised quote (v2)',
        },
        async (t) => {
          await t.lineSelection.update({ where: { id: s.id }, data: { isCurrent: false } })
          await t.lineSelection.create({
            data: {
              enquiryLineId: s.enquiryLineId,
              supplierQuoteLineId: to,
              selectedBy: s.selectedBy,
              scenario: s.scenario,
              reason: s.reason,
              userId: who.id,
            },
          })
        }
      )
      selections++
    }
    let quotationLines = 0
    const qls = await tx.quotationLine.findMany({
      where: {
        sourceQuoteLineId: { in: v1Lines.map((l) => l.id) },
        quotation: { status: 'draft' },
      },
      select: { id: true, quotationId: true, sourceQuoteLineId: true, priceGuardFlags: true },
    })
    for (const q of qls) {
      const to = match.get(q.sourceQuoteLineId!)
      if (!to) continue
      await writeTracked(
        tx,
        {
          actor,
          enquiryId: v2.enquiryId,
          subjectType: 'quotation',
          subjectId: q.quotationId,
          changes: [
            {
              field: 'line.sourceQuoteLineId',
              before: q.sourceQuoteLineId,
              after: to,
              kind: 'money',
            },
          ],
          note: 'Rebuilt on v2: reprice before sending',
        },
        (t) =>
          t.quotationLine.update({
            where: { id: q.id },
            data: {
              sourceQuoteLineId: to,
              sourceRevisedAt: null,
              priceGuardFlags: {
                ...((q.priceGuardFlags as Record<string, unknown> | null) ?? {}),
                needsReprice: true,
              } as Prisma.InputJsonValue,
            },
          })
      )
      quotationLines++
    }
    for (const qid of [...new Set(qls.map((q) => q.quotationId))]) {
      const left = await tx.quotationLine.count({
        where: { quotationId: qid, sourceRevisedAt: { not: null } },
      })
      if (!left)
        await tx.quotation.update({ where: { id: qid }, data: { supplierRevisedAt: null } })
    }
    await bumpCounters([rfqsLiveKey(v2.enquiry.ref)], 1, tx)
    return { selections, quotationLines }
  }, TX_OPTIONS)
}

export async function keepV1Prices(v2Id: string, reason: string, who: Person): Promise<void> {
  if (who.role !== 'owner') throw new SafeError('Keeping v1 prices is the Owner’s.')
  if (reason.trim().length < 5) throw new SafeError('Say why, in a few words.')
  await opsDb.$transaction(async (tx) => {
    await setActor(tx, { kind: 'user', id: who.id })
    const { v2, v1Lines } = await pairs(tx, v2Id)
    const ids = v1Lines.map((l) => l.id)
    const flagged = await tx.quotationLine.findMany({
      where: { sourceQuoteLineId: { in: ids }, sourceRevisedAt: { not: null } },
      select: { id: true, quotationId: true },
    })
    await writeTracked(
      tx,
      {
        actor: { kind: 'user', id: who.id },
        enquiryId: v2.enquiryId,
        subjectType: 'supplier_quote',
        subjectId: v2.id,
        changes: [{ field: 'decision.keepV1', before: null, after: reason, kind: 'decision' }],
        note: `Keep v1 prices: ${reason}`,
      },
      async (t) => {
        await t.quotationLine.updateMany({
          where: { id: { in: flagged.map((f) => f.id) } },
          data: { sourceRevisedAt: null },
        })
        for (const qid of [...new Set(flagged.map((f) => f.quotationId))])
          await t.quotation.update({ where: { id: qid }, data: { supplierRevisedAt: null } })
        await t.lineSelection.updateMany({
          where: { supplierQuoteLineId: { in: ids }, sourceSupersededAt: { not: null } },
          data: { sourceSupersededAt: null },
        })
      }
    )
  }, TX_OPTIONS)
}
