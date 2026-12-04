import 'server-only'
import {
  fmtClock,
  fmtWeekdayDay,
  transitionTender,
  type LineChange,
  type TenderStatusValue,
} from '@indus/ops-core'
import { opsDb, type Prisma } from '@indus/ops-db'
import type { AuditEntry } from '../../lib/audit'
import { SafeError } from '../../lib/safe-message'
import { TX_OPTIONS } from '../../lib/tx-options'
import { isAssistantPaused } from '../assistant/state'
import { setActor } from '../assistant/write-tracked'
import { applyLineEditsTx, emitLinesChanged } from '../enquiry/lines'
import { createTask } from '../tasks/tasks'
import { instantToWall, updateTenderDates, wallToInstant, tenderFields } from './flag'

/**
 * Addenda, bid bond and portal registration (S32-T06, board 177). An addendum a person records is applied at once:
 * a moved closing or TQ deadline goes through the date edit (the plan is recomputed, late flags that no longer
 * hold clear, a moved reply-by is proposed to suppliers, Draft and ask); a quantity change goes through the S14
 * line path (one RFQ update per affected supplier, Draft and ask) and marks the priced schedule and the compliance
 * statement changed. Bank and portal work are the Owner's tasks, never automation.
 */
type Actor = { id: string; role: 'owner' | 'helper' }

export interface AddendumInput {
  receivedAt: Date
  summary: string
  /** Wall times in the buyer's zone ("2025-11-27T12:00"). */
  closingMovedTo: string | null
  tqDeadlineMovedTo: string | null
  quantities: Array<{ lineNo: number; qty: string }>
  documentId: string | null
}

export async function recordAddendum(
  tenderId: string,
  a: AddendumInput,
  actor: Actor
): Promise<{
  addendumNo: number
  audit: AuditEntry[]
  replyByChanges: Array<{ rfqId: string; changeId: string }>
  sentence: string
}> {
  const paused = await isAssistantPaused()
  let changes: LineChange[] = []
  let enquiryId = ''
  const out = await opsDb.$transaction(async (tx) => {
    await setActor(tx, { kind: 'user', id: actor.id })
    const t = await tx.tender.findUniqueOrThrow({
      where: { id: tenderId },
      select: {
        id: true,
        enquiryId: true,
        status: true,
        version: true,
        tenderRef: true,
        buyerCompanyId: true,
        submissionMethod: true,
        portalUrl: true,
        issuedAt: true,
        tqDeadline: true,
        siteVisitAt: true,
        clarificationsCloseAt: true,
        closingAt: true,
        buyerTimezone: true,
        bidValidityDays: true,
        bidBondRequired: true,
        awardExpectedAt: true,
        portalRegistrationRequired: true,
      },
    })
    enquiryId = t.enquiryId
    if (t.status !== 'preparing')
      throw new SafeError(
        'An addendum after submission is a clarification; record it on the TQs tab.'
      )
    const summary = a.summary.trim()
    if (summary.length < 3) throw new SafeError('Say what the addendum changes.')
    const last = await tx.tenderAddendum.findFirst({
      where: { tenderId },
      orderBy: { no: 'desc' },
      select: { no: true },
    })
    const no = (last?.no ?? 0) + 1
    const tz = t.buyerTimezone
    const closing = a.closingMovedTo ? wallToInstant(a.closingMovedTo, tz, 12) : null
    const tq = a.tqDeadlineMovedTo ? wallToInstant(a.tqDeadlineMovedTo, tz, 12) : null
    await tx.tenderAddendum.create({
      data: {
        tenderId,
        no,
        receivedAt: a.receivedAt,
        summary,
        closingMovedTo: closing,
        changes: {
          quantities: a.quantities,
          tqDeadlineMovedTo: tq?.toISOString() ?? null,
        } as unknown as Prisma.InputJsonValue,
        sourceDocumentId: a.documentId,
      },
    })
    const parts: string[] = []
    let replyByChanges: Array<{ rfqId: string; changeId: string }> = []
    const audit: AuditEntry[] = [
      {
        subjectType: 'enquiry',
        subjectId: t.enquiryId,
        enquiryId: t.enquiryId,
        kind: 'terms',
        field: 'tender.addendum',
        after: { no, summary },
        note: `Addendum ${no}: ${summary}`,
      },
    ]
    if (closing || tq) {
      const fields = tenderFields.parse({
        tenderRef: t.tenderRef,
        buyerCompanyId: t.buyerCompanyId,
        submissionMethod: t.submissionMethod,
        portalUrl: t.portalUrl ?? '',
        issuedAt: instantToWall(t.issuedAt, tz, false),
        tqDeadline: tq ? instantToWall(tq, tz) : instantToWall(t.tqDeadline, tz),
        siteVisitAt: instantToWall(t.siteVisitAt, tz),
        clarificationsCloseAt: instantToWall(t.clarificationsCloseAt, tz),
        closingAt: instantToWall(closing ?? t.closingAt, tz),
        buyerTimezone: tz,
        bidValidityDays: t.bidValidityDays,
        bidBondRequired: t.bidBondRequired,
        awardExpectedAt: t.awardExpectedAt ? t.awardExpectedAt.toISOString().slice(0, 10) : '',
        portalRegistrationRequired: t.portalRegistrationRequired,
      })
      const r = await updateTenderDates(tx, tenderId, fields, t.version, {
        now: new Date(),
        paused,
        reason: `Addendum ${no} moved the dates.`,
      })
      audit.push(...r.audit)
      replyByChanges = r.replyByChanges
      const reply = r.plan.steps.find((s) => s.key === 'supplier_reply_by')
      const sub = r.plan.steps.find((s) => s.key === 'submission')
      if (closing)
        parts.push(
          `closing moved to ${fmtWeekdayDay(closing)} ${fmtClock(closing)}. Plan recalculated: supplier reply-by ${reply ? fmtWeekdayDay(reply.plannedAt) : '—'}, submission ${sub ? fmtWeekdayDay(sub.plannedAt) : '—'}. Late flags cleared.`
        )
      else parts.push(`TQ deadline moved to ${fmtWeekdayDay(tq!)} ${fmtClock(tq!)}.`)
    }
    if (a.quantities.length) {
      const lines = await tx.enquiryLine.findMany({
        where: {
          enquiryId: t.enquiryId,
          no: { in: a.quantities.map((q) => q.lineNo) },
          cancelledAt: null,
        },
        select: { id: true, no: true, qty: true },
      })
      const edits = a.quantities.map((q) => {
        const l = lines.find((x) => x.no === q.lineNo)
        if (!l) throw new SafeError(`Line ${q.lineNo} is not on this tender.`)
        if (!/^\d+(\.\d+)?$/.test(q.qty))
          throw new SafeError(`Write line ${q.lineNo}’s quantity as a number.`)
        return {
          kind: 'change_quantity' as const,
          lineId: l.id,
          qty: q.qty,
          before: l.qty.toString(),
          no: l.no,
        }
      })
      changes = await applyLineEditsTx(tx, {
        enquiryId: t.enquiryId,
        edits: edits.map(({ kind, lineId, qty }) => ({ kind, lineId, qty })),
        actor: { kind: 'user', id: actor.id },
        cause: { type: 'enquiry', id: t.enquiryId },
      })
      await tx.bidPackItem.updateMany({
        where: { tenderId, kind: { in: ['priced_schedule', 'compliance_statement'] } },
        data: { stale: true },
      })
      parts.push(
        `${edits.map((e) => `line ${e.no} from ${e.before} to ${e.qty}`).join(', ')}. Suppliers on ${edits.length === 1 ? 'that line are' : 'those lines are'} asked to revise (in Review); priced schedule marked changed.`
      )
    }
    const sentence = `Addendum ${no} · ${parts.join(' ') || summary}`
    await tx.tenderAddendum.update({
      where: { tenderId_no: { tenderId, no } },
      data: {
        changes: {
          quantities: a.quantities,
          tqDeadlineMovedTo: tq?.toISOString() ?? null,
          sentence,
        } as unknown as Prisma.InputJsonValue,
      },
    })
    return { addendumNo: no, audit, replyByChanges, sentence }
  }, TX_OPTIONS)
  if (changes.length)
    await emitLinesChanged({ enquiryId, cause: { type: 'enquiry', id: enquiryId } }, changes)
  return out
}

/** A bid bond: the tender's figures, one Owner task to arrange it with the bank, and a pack item. */
export async function requireBidBond(
  tenderId: string,
  b: {
    pct: string | null
    amount: string | null
    currency: string | null
    bank: string | null
    validDays: number | null
  },
  actor: Actor
): Promise<AuditEntry[]> {
  return opsDb.$transaction(async (tx) => {
    await setActor(tx, { kind: 'user', id: actor.id })
    const t = await tx.tender.update({
      where: { id: tenderId },
      data: {
        bidBondRequired: true,
        bidBondPct: b.pct,
        bidBondAmount: b.amount,
        bidBondCurrency: b.currency,
        bidBondBank: b.bank,
        bidBondValidDays: b.validDays,
      },
      select: { enquiryId: true, tenderRef: true },
    })
    const owner = await tx.user.findFirst({
      where: { role: 'owner', status: 'active' },
      select: { id: true },
    })
    const figure = [
      b.pct ? `${b.pct}%` : null,
      b.amount && b.currency ? `${b.currency} ${Number(b.amount).toLocaleString('en-US')}` : null,
      b.validDays ? `valid ${b.validDays} days` : null,
    ]
      .filter(Boolean)
      .join(' · ')
    await createTask(
      tx,
      { id: actor.id, role: 'owner' },
      {
        title: `Bid bond${figure ? ` ${figure}` : ''} for ${t.tenderRef}`,
        kind: 'bid_bond',
        dueAt: null,
        durationMinutes: 30,
        assigneeId: owner?.id ?? null,
        notes: `Arrange the bank guarantee${b.bank ? ` with ${b.bank}` : ''} and record the bank’s reference on the tender. The Assistant doesn’t arrange it.`,
        enquiryId: t.enquiryId,
      }
    )
    return [
      {
        subjectType: 'enquiry',
        subjectId: t.enquiryId,
        enquiryId: t.enquiryId,
        kind: 'terms',
        field: 'tender.bidBond',
        after: figure || 'required',
      },
    ]
  }, TX_OPTIONS)
}

/** Portal registration: the flag and one Owner task listing the company documents a vendor registration asks for. */
export async function requirePortalRegistration(
  tenderId: string,
  actor: Actor
): Promise<AuditEntry[]> {
  return opsDb.$transaction(async (tx) => {
    await setActor(tx, { kind: 'user', id: actor.id })
    const t = await tx.tender.update({
      where: { id: tenderId },
      data: { portalRegistrationRequired: true },
      select: { enquiryId: true, tenderRef: true, portalUrl: true },
    })
    const docs = await tx.complianceDocument.findMany({
      where: { companyId: null, archivedAt: null },
      orderBy: { kind: 'asc' },
      select: { title: true, expiresAt: true },
    })
    const owner = await tx.user.findFirst({
      where: { role: 'owner', status: 'active' },
      select: { id: true },
    })
    await createTask(
      tx,
      { id: actor.id, role: 'owner' },
      {
        title: `Register Indus as a vendor on the buyer portal for ${t.tenderRef}`,
        kind: 'register_portal',
        dueAt: null,
        durationMinutes: 45,
        assigneeId: owner?.id ?? null,
        notes: [
          t.portalUrl ? `Portal: ${t.portalUrl}` : 'Portal link: on the tender',
          'Company documents (Settings › Documents):',
          ...docs.map(
            (d) =>
              `· ${d.title}${d.expiresAt ? ` · expires ${d.expiresAt.toISOString().slice(0, 10)}` : ''}`
          ),
        ].join('\n'),
        enquiryId: t.enquiryId,
      }
    )
    return [
      {
        subjectType: 'enquiry',
        subjectId: t.enquiryId,
        enquiryId: t.enquiryId,
        kind: 'terms',
        field: 'tender.portalRegistrationRequired',
        after: true,
      },
    ]
  }, TX_OPTIONS)
}

/** #24: a client PO on a tender enquiry still under evaluation: the tender is awarded with the PO ref. */
export async function awardFromPo(
  tx: Prisma.TransactionClient,
  enquiryId: string,
  poNumber: string | null
): Promise<boolean> {
  const t = await tx.tender.findUnique({
    where: { enquiryId },
    select: { id: true, status: true, tenderRef: true },
  })
  if (!t || !['submitted', 'under_evaluation', 'clarification_requested'].includes(t.status))
    return false
  const d = transitionTender(t.status as TenderStatusValue, 'awarded')
  await tx.tender.update({
    where: { id: t.id },
    data: {
      status: 'awarded',
      awardPoRef: poNumber,
      outcomeNote: 'Awarded: the buyer’s PO arrived',
      version: { increment: 1 },
    },
  })
  await tx.activityEvent.create({
    data: {
      actorKind: 'assistant',
      subjectType: 'enquiry',
      subjectId: enquiryId,
      enquiryId,
      kind: 'status',
      field: 'tender.status',
      before: d.before,
      after: d.after,
      note: `${t.tenderRef} awarded${poNumber ? ` · PO ${poNumber}` : ''}; it goes to the PO check like any order`,
    },
  })
  return true
}
