import 'server-only'
import {
  changeCount,
  diffRevision,
  revisionImpact,
  rfqImpactSentence,
  type CurrentLine,
  type GroupTarget,
  type ImpactRow,
  type LineChange,
  type LineSource,
  type RevisedLine,
  type RevisionDiff,
  type RevisionImpact,
} from '@indus/ops-core'
import { opsDb, Prisma } from '@indus/ops-db'
import { emitEventOrThrow } from '../../../inngest/emit'
import { SafeError } from '../../../lib/safe-message'
import { TX_OPTIONS } from '../../../lib/tx-options'
import { setActor, writeTracked } from '../../assistant/write-tracked'
import { stopFollowUps } from '../../followup/pause'
import { applyLineEditsTx, emitLinesChanged, type LineEdit } from '../lines'
import { changeEnquiryStage, changeLineStatus } from '../transition'

/**
 * A client's revision (S23-T01, board 24). Recorded once (`enquiry_revision`, label R<n>: the revision the next
 * quotation will carry), shown as a diff against the enquiry's lines with what it means for each supplier, and
 * applied once, in one transaction:
 *
 *   lines             quantities changed, new lines added to the trade group a person chose, removed lines dropped
 *                     and cancelled ("Removed by client revision R2"); a line that needs a new price goes back to
 *                     Sourcing (its quote is stale)
 *   suppliers         only the changes a supplier must hear about (re-quote, add, drop) go into
 *                     `ops/enquiry.lines.changed`: S14 records the rfq_change rows and drafts the follow-ups (Draft
 *                     and ask, purchase@, identifier-checked). A quantity within what was quoted tells nobody.
 *   enquiry           Sourcing when new prices are needed, else Pricing
 *   quotation         client status "asked for changes", follow-ups stopped and paused; it stays live (not
 *                     superseded) until the revision is SENT (S23-T02)
 *   then              `ops/enquiry.revision.applied`: ops.revision.ready drafts R<n> once every affected line has a
 *                     price again (at once when no supplier is affected)
 *
 * (decision) Revision detection from mail (S08's "revision detected") was never built, so a person records the
 * revision on the Quotation tab: the client's new quantities, removed lines and added lines. Mail detection can
 * write the same row later; ambiguous matches are Unsure and block Apply.
 */

export const REVISION_APPLIED = 'ops/enquiry.revision.applied' as const

type Actor = { id: string }

export type RevisedEntry = RevisedLine & { tradeGroupId?: string | null }

export interface RevisionChangesJson {
  revised: RevisedEntry[]
  note: string | null
  quotationId: string | null
  impact?: Array<Pick<ImpactRow, 'lineNo' | 'change' | 'impact' | 'r1Qty' | 'r2Qty'>>
}

const num = (d: Prisma.Decimal | null | undefined) => (d == null ? null : Number(d.toString()))

/** The enquiry's live quotation: the latest sent one not superseded. */
async function liveQuotation(
  enquiryId: string,
  db: Prisma.TransactionClient | typeof opsDb = opsDb
) {
  return db.quotation.findFirst({
    where: {
      enquiryId,
      sentAt: { not: null },
      status: { in: ['sent', 'viewed', 'evaluating'] },
      supersededBy: null,
    },
    orderBy: { sentAt: 'desc' },
    select: { id: true, number: true, revision: true, sentAt: true, version: true },
  })
}

export async function currentLines(
  enquiryId: string,
  db: Prisma.TransactionClient | typeof opsDb = opsDb
): Promise<CurrentLine[]> {
  const lines = await db.enquiryLine.findMany({
    where: { enquiryId, cancelledAt: null, status: { notIn: ['cancelled', 'regretted'] } },
    orderBy: { no: 'asc' },
    select: {
      id: true,
      no: true,
      description: true,
      clientPartNo: true,
      qty: true,
      uom: true,
      specNotes: true,
    },
  })
  return lines.map((l) => ({
    lineId: l.id,
    lineNo: l.no,
    description: l.description,
    clientPartNo: l.clientPartNo,
    qty: Number(l.qty.toString()),
    uom: l.uom,
    specNotes: l.specNotes,
  }))
}

/** Record (or re-record, while not applied) the client's revision. */
export async function recordClientRevision(
  actor: Actor,
  i: {
    enquiryId: string
    revised: RevisedEntry[]
    note?: string | null
    sourceMessageId?: string | null
  }
): Promise<{ label: string }> {
  return opsDb.$transaction(async (tx) => {
    await setActor(tx, { kind: 'user', id: actor.id })
    return recordClientRevisionTx(tx, { kind: 'user', id: actor.id }, i)
  }, TX_OPTIONS)
}

/**
 * The same, inside the caller's transaction: a person on board 24, a person applying an intake as a revision
 * (board 17), or the create-enquiry card's "Open revision impact" (actor assistant, with the card's action id).
 */
export async function recordClientRevisionTx(
  tx: Prisma.TransactionClient,
  actor: { kind: 'user'; id: string } | { kind: 'assistant'; actionId: string },
  i: {
    enquiryId: string
    revised: RevisedEntry[]
    note?: string | null
    sourceMessageId?: string | null
  }
): Promise<{ label: string }> {
  if (!i.revised.length) throw new SafeError('Enter the lines as the client now wants them.')
  const [q, orders] = await Promise.all([
    liveQuotation(i.enquiryId, tx),
    tx.order.count({ where: { enquiryId: i.enquiryId } }),
  ])
  if (orders) throw new SafeError('This enquiry has an order. Client changes go through the order.')
  if (!q) throw new SafeError('A revision changes a sent quotation; none has been sent.')
  const label = `R${q.revision + 1}`
  const changes: RevisionChangesJson = {
    revised: i.revised,
    note: i.note?.trim() || null,
    quotationId: q.id,
  }
  const prior = await tx.enquiryRevision.findUnique({
    where: { enquiryId_label: { enquiryId: i.enquiryId, label } },
    select: { id: true, appliedAt: true },
  })
  if (prior?.appliedAt)
    throw new SafeError(`Client revision ${label} was already applied; it is being quoted.`)
  await writeTracked(
    tx,
    {
      actor: actor.kind === 'user' ? { kind: 'user', id: actor.id } : { kind: 'assistant' },
      ...(actor.kind === 'assistant' ? { actionId: actor.actionId } : {}),
      enquiryId: i.enquiryId,
      subjectType: 'enquiry',
      subjectId: i.enquiryId,
      changes: [{ field: 'revision', before: null, after: label, kind: 'other' }],
      note: `Client revision ${label} recorded`,
    },
    async (t) => {
      const data = {
        changes: changes as unknown as Prisma.InputJsonValue,
        sourceMessageId: i.sourceMessageId ?? null,
      }
      if (prior) await t.enquiryRevision.update({ where: { id: prior.id }, data })
      else await t.enquiryRevision.create({ data: { enquiryId: i.enquiryId, label, ...data } })
    }
  )
  return { label }
}

export interface RevisionView {
  enquiryId: string
  enquiryRef: string
  label: string
  applied: boolean
  appliedAt: string | null
  sourceMessageId: string | null
  /** The client's email the revision came from, to open in Mail. */
  sourceThreadId: string | null
  note: string | null
  quotation: { id: string; number: string | null } | null
  hasOrder: boolean
  diff: RevisionDiff
  impact: RevisionImpact
  changes: number
  rfqs: Array<{ rfqId: string; rfqRef: string; sentence: string }>
  revised: RevisedEntry[]
}

/** The diff and its impact, for board 24 and for Apply (one computation for both). */
export async function loadRevision(
  enquiryRef: string,
  label: string
): Promise<RevisionView | null> {
  const e = await opsDb.enquiry.findUnique({
    where: { ref: enquiryRef },
    select: {
      id: true,
      ref: true,
      revisions: {
        where: { label },
        select: { label: true, changes: true, appliedAt: true, sourceMessageId: true },
      },
      _count: { select: { orders: true } },
    },
  })
  const rev = e?.revisions[0]
  if (!e || !rev) return null
  const ch = rev.changes as unknown as RevisionChangesJson
  const [cur, q, groups, source] = await Promise.all([
    currentLines(e.id),
    ch.quotationId
      ? opsDb.quotation.findUnique({
          where: { id: ch.quotationId },
          select: {
            id: true,
            number: true,
            lines: { select: { enquiryLineId: true, rate: true } },
          },
        })
      : null,
    opsDb.tradeGroup.findMany({
      where: { enquiryId: e.id },
      select: {
        id: true,
        name: true,
        rfqs: { where: { status: 'sent' }, select: { id: true, ref: true } },
      },
    }),
    rev.sourceMessageId
      ? opsDb.mailMessage.findUnique({
          where: { id: rev.sourceMessageId },
          select: { threadId: true },
        })
      : null,
  ])
  // An applied revision is shown against what it replaced: its stored impact, not today's lines.
  const diff = diffRevision(cur, ch.revised)
  const lineIds = cur.map((l) => l.lineId)
  const [selected, asked] = await Promise.all([
    opsDb.enquiryLine.findMany({
      where: { id: { in: lineIds }, selectedQuoteLineId: { not: null } },
      select: {
        id: true,
        selectedQuoteLine: {
          select: {
            qtyOffered: true,
            basisQty: true,
            moq: true,
            quote: {
              select: { recipient: { select: { rfq: { select: { id: true, ref: true } } } } },
            },
          },
        },
      },
    }),
    opsDb.supplierRfqLine.findMany({
      where: { lineId: { in: lineIds }, droppedAt: null, rfq: { status: 'sent' } },
      select: { lineId: true, rfq: { select: { id: true, ref: true } } },
    }),
  ])
  const rate = new Map((q?.lines ?? []).map((l) => [l.enquiryLineId, num(l.rate)]))
  const sources = new Map<string, LineSource>()
  for (const l of cur) {
    const s = selected.find((x) => x.id === l.lineId)?.selectedQuoteLine
    sources.set(l.lineId, {
      quotedQty: num(s?.qtyOffered) ?? num(s?.basisQty),
      moq: num(s?.moq),
      rfq: s?.quote.recipient?.rfq ?? null,
      askedOn: asked.filter((a) => a.lineId === l.lineId).map((a) => a.rfq),
      rate: rate.get(l.lineId) ?? null,
    })
  }
  const groupOf = (row: { item: string; change: string }): GroupTarget | null => {
    if (row.change !== 'added') return null
    const entry = ch.revised.find((r) => r.description === row.item)
    const g = groups.find((x) => x.id === entry?.tradeGroupId)
    return g ? { groupName: g.name, rfqs: g.rfqs } : null
  }
  const impact = revisionImpact(diff.rows, sources, groupOf)
  return {
    enquiryId: e.id,
    enquiryRef: e.ref,
    label: rev.label,
    applied: !!rev.appliedAt,
    appliedAt: rev.appliedAt?.toISOString() ?? null,
    sourceMessageId: rev.sourceMessageId,
    sourceThreadId: source?.threadId ?? null,
    note: ch.note,
    quotation: q ? { id: q.id, number: q.number } : null,
    hasOrder: e._count.orders > 0,
    diff,
    impact,
    changes: changeCount(diff),
    rfqs: impact.rfqs.map((s) => ({
      rfqId: s.rfqId,
      rfqRef: s.rfqRef,
      sentence: rfqImpactSentence(s),
    })),
    revised: ch.revised,
  }
}

/** Board 24 "Apply revision": once, in one transaction; the events after the commit. */
export async function applyClientRevision(
  actor: Actor,
  i: { enquiryRef: string; label: string }
): Promise<{ label: string; needsNewPrices: boolean; supplierChanges: number }> {
  const v = await loadRevision(i.enquiryRef, i.label)
  if (!v) throw new SafeError('That revision was not found.')
  if (v.applied)
    return { label: v.label, needsNewPrices: v.impact.needsNewPrices, supplierChanges: 0 }
  if (v.hasOrder)
    throw new SafeError('This enquiry has an order. Client changes go through the order.')
  if (v.diff.unsure.length)
    throw new SafeError(
      `Say which line ${v.diff.unsure.length === 1 ? 'one revised line is' : `${v.diff.unsure.length} revised lines are`} first.`
    )
  if (!v.changes) throw new SafeError('Nothing changed against the current lines.')
  for (const r of v.impact.rows)
    if (r.change === 'added' && !r.rfqs.length && !groupIdOf(v, r))
      throw new SafeError(`Choose a trade group for the new line “${r.item}”.`)

  const edits: LineEdit[] = []
  for (const r of v.impact.rows) {
    if (r.change === 'qty_up' || r.change === 'qty_down')
      edits.push({ kind: 'change_quantity', lineId: r.lineId!, qty: String(r.r2Qty) })
    else if (r.change === 'spec_changed')
      edits.push({ kind: 'spec_update', lineId: r.lineId!, specNotes: r.specAfter ?? '' })
    else if (r.change === 'removed') edits.push({ kind: 'drop_lines', lineId: r.lineId! })
    else if (r.change === 'added')
      edits.push({
        kind: 'add_lines',
        tradeGroupId: groupIdOf(v, r)!,
        description: r.item,
        qty: String(r.r2Qty),
        uom: r.uom,
      })
  }
  const tell = new Set(
    v.impact.rows.filter((r) => r.impact === 're_quote' || r.impact === 'drop').map((r) => r.lineId)
  )
  const by = { kind: 'user' as const, id: actor.id }
  let changes: LineChange[] = []
  const today = new Date()
  await opsDb.$transaction(async (tx) => {
    await setActor(tx, by)
    const rev = await tx.enquiryRevision.findUniqueOrThrow({
      where: { enquiryId_label: { enquiryId: v.enquiryId, label: v.label } },
      select: { id: true, appliedAt: true },
    })
    if (rev.appliedAt) throw new SafeError(`Client revision ${v.label} was already applied.`)
    changes = await applyLineEditsTx(tx, {
      enquiryId: v.enquiryId,
      edits,
      actor: by,
      cause: { type: 'enquiry', id: v.enquiryId },
    })
    // Lines that need a new price go back to Sourcing; dropped lines end; new lines are being sourced.
    for (const r of v.impact.rows) {
      if (r.impact === 're_quote' && r.lineId) {
        const l = await tx.enquiryLine.findUniqueOrThrow({
          where: { id: r.lineId },
          select: { status: true },
        })
        if (l.status === 'quoted')
          await changeLineStatus(tx, {
            lineId: r.lineId,
            to: 'sourcing',
            ctx: { staleReason: `Client revision ${v.label}` },
            actor: by,
            note: `${r.impactText} (client revision ${v.label})`,
          })
      }
      if (r.change === 'removed' && r.lineId)
        await changeLineStatus(tx, {
          lineId: r.lineId,
          to: 'cancelled',
          actor: by,
          data: { statusReason: `Removed by client revision ${v.label}` },
          note: `Removed by client revision ${v.label}`,
        })
    }
    for (const c of changes.filter((x) => x.kind === 'add_lines'))
      await changeLineStatus(tx, {
        lineId: c.lineId,
        to: 'sourcing',
        actor: by,
        note: `Added by client revision ${v.label}`,
      })
    await moveStage(tx, v.enquiryId, v.impact.needsNewPrices, by, v.label)
    if (v.quotation) {
      await stopFollowUps(tx, v.quotation.id, `client revision ${v.label}`)
      await tx.quotation.update({
        where: { id: v.quotation.id },
        data: {
          clientStatus: 'asked_for_changes',
          // Nothing more to chase on a quotation the client is changing; R<n> restarts the cadence when sent.
          remindersPausedUntil: new Date(today.getTime() + 90 * 86_400_000),
        },
      })
    }
    await writeTracked(
      tx,
      {
        actor: by,
        enquiryId: v.enquiryId,
        subjectType: 'enquiry',
        subjectId: v.enquiryId,
        changes: [
          { field: 'revision', before: v.label, after: `${v.label} applied`, kind: 'decision' },
        ],
        note: `Client revision ${v.label} applied · ${v.changes} change${v.changes === 1 ? '' : 's'}`,
      },
      (t) =>
        t.enquiryRevision.update({
          where: { id: rev.id },
          data: {
            appliedAt: today,
            appliedById: actor.id,
            changes: {
              revised: v.revised,
              note: v.note,
              quotationId: v.quotation?.id ?? null,
              impact: v.impact.rows.map((r) => ({
                lineNo: r.lineNo,
                change: r.change,
                impact: r.impact,
                r1Qty: r.r1Qty,
                r2Qty: r.r2Qty,
              })),
            } as unknown as Prisma.InputJsonValue,
          },
        })
    )
  }, TX_OPTIONS)
  // After the commit: only the changes a supplier must hear about, then the revision itself.
  const toTell = changes.filter((c) => c.kind === 'add_lines' || tell.has(c.lineId))
  if (toTell.length)
    await emitLinesChanged(
      { enquiryId: v.enquiryId, cause: { type: 'enquiry', id: v.enquiryId } },
      toTell
    )
  await emitEventOrThrow({
    name: REVISION_APPLIED,
    id: `revision-applied:${v.enquiryId}:${v.label}`,
    data: { enquiryId: v.enquiryId, label: v.label },
  })
  return { label: v.label, needsNewPrices: v.impact.needsNewPrices, supplierChanges: toTell.length }
}

function groupIdOf(v: RevisionView, r: ImpactRow): string | null {
  return v.revised.find((x) => x.description === r.item)?.tradeGroupId ?? null
}

/**
 * New prices needed: back to Sourcing (quoted → sourcing; negotiation through Pricing). Otherwise Pricing
 * (quoted through Negotiation).
 */
async function moveStage(
  tx: Prisma.TransactionClient,
  enquiryId: string,
  resource: boolean,
  actor: { kind: 'user'; id: string },
  label: string
) {
  const e = await tx.enquiry.findUniqueOrThrow({
    where: { id: enquiryId },
    select: { stage: true },
  })
  const note = `Client revision ${label}`
  const path: Record<string, readonly ('sourcing' | 'pricing' | 'negotiation')[]> = resource
    ? {
        quoted: ['sourcing'],
        negotiation: ['pricing', 'sourcing'],
        pricing: ['sourcing'],
        quotes_in: ['sourcing'],
      }
    : { quoted: ['negotiation', 'pricing'], negotiation: ['pricing'] }
  for (const to of path[e.stage] ?? [])
    await changeEnquiryStage(tx, { enquiryId, to, ctx: { resource: true }, actor, note })
}
