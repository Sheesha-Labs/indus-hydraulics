import 'server-only'
import {
  backFromLeave,
  buildFollowUpEmail,
  changeSentence,
  dateKey,
  DEFAULT_COUNTRY_WEEKENDS,
  impactOfChanges,
  internalLineRef,
  linesTable,
  localTimeLabel,
  longDate,
  salutation,
  tzForCountry,
  wallTime,
  type ImpactRfq,
  type LineChange,
  type RecipientStatus,
  type RfqMessagesPreview,
} from '@indus/ops-core'
import { opsDb, Prisma, type $Enums } from '@indus/ops-db'
import { SafeError } from '../../lib/safe-message'
import { TX_OPTIONS } from '../../lib/tx-options'
import { setActor } from '../assistant/write-tracked'
import type { ModelCall } from '../identity/check'
import { holidaysFor } from '../mail-send/slot'
import { getSettings } from '../settings/get'
import { sentDescriptionOf } from './draft-rfq'
import { followUpRows, writeFollowUpDrafts } from './followups'
import { rfqEmailLines } from './rfq-lines'

/**
 * RFQ changes after sending (S14-T03, board 139; ADR-07 threading, ADR-13):
 *
 *   recordRfqChanges   on ops/enquiry.lines.changed: per touched RFQ an rfq_change row (who gets it, who waits for
 *                      their return, what is untouched), the RFQ's lines as sent updated (an added line, a new
 *                      quantity, a dropped line), and quotes already captured on a changed line marked stale until
 *                      the supplier revises. An RFQ whose every line is dropped is returned for withdrawal instead.
 *   draftRfqChange     one email per affected supplier in their own thread (template supplier_rfq_change), a supplier
 *                      on leave drafted with the day it may go; each identifier-checked
 *   rfqChangePreview   the card's preview (board 139: client change, who gets it, untouched groups, effect)
 */
export const changeKey = (changeId: string) => `rfqchange:${changeId}`

const STALE: Partial<Record<LineChange['kind'], string>> = {
  change_quantity: 'quantity_changed_awaiting_revision',
  spec_update: 'spec_changed_awaiting_revision',
}

const day = (d: Date | null | undefined) => (d ? d.toISOString().slice(0, 10) : null)

export interface RecordedChanges {
  changes: Array<{ rfqId: string; changeId: string }>
  withdraw: string[]
  untouched: string[]
}

export async function recordRfqChanges(input: {
  enquiryId: string
  changes: readonly LineChange[]
  causeType?: string | null
  causeId?: string | null
  now?: Date
}): Promise<RecordedChanges> {
  const now = input.now ?? new Date()
  const rfqs = await opsDb.supplierRfq.findMany({
    where: { enquiryId: input.enquiryId, status: 'sent' },
    orderBy: { ref: 'asc' },
    select: {
      id: true,
      ref: true,
      tradeGroupId: true,
      lines: {
        where: { droppedAt: null },
        orderBy: { position: 'asc' },
        select: { lineId: true, position: true },
      },
      recipients: {
        select: {
          id: true,
          status: true,
          removedAt: true,
          outOfOfficeUntil: true,
          contact: { select: { outOfOfficeUntil: true } },
          supplier: { select: { country: true } },
          quotes: {
            select: {
              lines: { where: { unitPrice: { not: null } }, select: { enquiryLineId: true } },
            },
          },
        },
      },
    },
  })
  const countries = [
    ...new Set(
      rfqs.flatMap((r) => r.recipients.map((x) => x.supplier.country?.toUpperCase() ?? 'AE'))
    ),
  ]
  const [[weekends], holidays] = await Promise.all([
    getSettings(['calendar.country_weekends'] as const),
    holidaysFor(['AE', ...countries], now),
  ])
  const today = dateKey(wallTime(now, 'Asia/Dubai'))
  const impactRfqs: ImpactRfq[] = rfqs.map((q) => ({
    rfqId: q.id,
    rfqRef: q.ref,
    tradeGroupId: q.tradeGroupId,
    lines: q.lines,
    recipients: q.recipients.map((r) => {
      const ooo = day(r.outOfOfficeUntil) ?? day(r.contact?.outOfOfficeUntil)
      return {
        recipientId: r.id,
        status: r.status as RecipientStatus,
        removed: !!r.removedAt,
        awayUntil:
          ooo && ooo >= today
            ? backFromLeave(
                ooo,
                r.supplier.country?.toUpperCase() ?? 'AE',
                holidays,
                weekends ?? DEFAULT_COUNTRY_WEEKENDS
              )
            : null,
        quotedLineIds: r.quotes.flatMap((x) =>
          x.lines.map((l) => l.enquiryLineId).filter((v): v is string => !!v)
        ),
      }
    }),
  }))
  const impact = impactOfChanges(input.changes, impactRfqs, today)
  const out: RecordedChanges = { changes: [], withdraw: [], untouched: impact.untouched }
  const enquiry = await opsDb.enquiry.findUniqueOrThrow({
    where: { id: input.enquiryId },
    select: { ref: true },
  })
  const lines = await opsDb.enquiryLine.findMany({
    where: { id: { in: input.changes.map((c) => c.lineId) } },
    select: {
      id: true,
      no: true,
      description: true,
      qty: true,
      clientPartNo: true,
      clientItemCode: true,
    },
  })
  for (const r of impact.rfqs) {
    const q = rfqs.find((x) => x.id === r.rfqId)!
    const changeId = await opsDb.$transaction(async (tx) => {
      await setActor(tx, { kind: 'system' })
      let next = q.lines.length ? Math.max(...q.lines.map((l) => l.position)) : 0
      for (const c of r.changes) {
        if (c.kind === 'add_lines') {
          const l = lines.find((x) => x.id === c.lineId)
          if (!l) continue
          next += 1
          await tx.supplierRfqLine.upsert({
            where: { rfqId_lineId: { rfqId: r.rfqId, lineId: c.lineId } },
            create: {
              rfqId: r.rfqId,
              lineId: c.lineId,
              position: next,
              qtyAsked: l.qty,
              sentDescription: sentDescriptionOf(
                l.description,
                [l.clientPartNo, l.clientItemCode],
                internalLineRef(enquiry.ref, l.no)
              ),
              addedAfterSendAt: now,
            },
            update: { droppedAt: null, addedAfterSendAt: now },
          })
        } else if (c.kind === 'change_quantity' && c.qtyAfter) {
          await tx.supplierRfqLine.updateMany({
            where: { rfqId: r.rfqId, lineId: c.lineId },
            data: { qtyAsked: new Prisma.Decimal(c.qtyAfter) },
          })
        } else if (c.kind === 'drop_lines') {
          await tx.supplierRfqLine.updateMany({
            where: { rfqId: r.rfqId, lineId: c.lineId },
            data: { droppedAt: now },
          })
        }
        const stale = STALE[c.kind]
        if (stale)
          await tx.supplierQuoteLine.updateMany({
            where: { enquiryLineId: c.lineId, quote: { rfqId: r.rfqId } },
            data: { staleReason: stale },
          })
      }
      if (r.leavesEmpty) return null
      const row = await tx.rfqChange.create({
        data: {
          rfqId: r.rfqId,
          kind: r.kinds[0] as $Enums.RfqChangeKind,
          details: {
            changes: r.changes,
            affected: r.affected,
            deferred: r.deferred,
            untouched: impact.untouched,
          } as unknown as Prisma.InputJsonValue,
          causeType: (input.causeType ?? null) as $Enums.RecordType | null,
          causeId: input.causeId ?? null,
          recipientIds: [
            ...r.affected.map((a) => a.recipientId),
            ...r.deferred.map((d) => d.recipientId),
          ],
          deferredRecipientIds: r.deferred.map((d) => d.recipientId),
          status: 'draft',
        },
        select: { id: true },
      })
      return row.id
    }, TX_OPTIONS)
    if (r.leavesEmpty) out.withdraw.push(r.rfqId)
    else if (changeId && (r.affected.length || r.deferred.length))
      out.changes.push({ rfqId: r.rfqId, changeId })
  }
  return out
}

interface StoredDetails {
  changes: LineChange[]
  affected: Array<{ recipientId: string; reason: string }>
  deferred: Array<{ recipientId: string; until: string }>
  untouched: string[]
  /** S32: a tender's plan moved the suppliers' reply-by (YYYY-MM-DD); the change carries no line. */
  replyBy?: { before: string | null; after: string }
}

/** The sentence a reply-by move puts in the supplier's update (S32): the date only, nothing about the buyer. */
export function replyBySentence(after: string): string {
  return `we now need your quotation by ${longDate(`${after}T00:00:00.000Z`)}`
}

/** The emails of one change, one per supplier it reaches, in their own thread. */
export async function draftRfqChange(
  changeId: string,
  deps: { now?: Date; model?: ModelCall } = {}
): Promise<Array<{ recipientId: string; outboundId: string | null; passed: boolean }>> {
  const ch = await opsDb.rfqChange.findUniqueOrThrow({
    where: { id: changeId },
    select: { rfqId: true, details: true, recipientIds: true },
  })
  const d = ch.details as unknown as StoredDetails
  const [template, all] = await Promise.all([
    opsDb.emailTemplate.findUnique({ where: { key: 'supplier_rfq_change' } }),
    rfqEmailLines(ch.rfqId),
  ])
  if (!template)
    throw new SafeError('The RFQ update wording is missing; add it in Settings › Templates.')
  const pos = new Map(all.map((l) => [l.lineId, l.position]))
  const added = all.filter((l) =>
    d.changes.some((c) => c.kind === 'add_lines' && c.lineId === l.lineId)
  )
  const sentence =
    d.changes.length === 0 && d.replyBy
      ? replyBySentence(d.replyBy.after)
      : changeSentence(d.changes, (c) => pos.get(c.lineId) ?? c.lineNo)
  const recipients = await opsDb.supplierRfqRecipient.findMany({
    where: { id: { in: ch.recipientIds } },
    select: { id: true, contact: { select: { salutation: true, firstName: true, name: true } } },
  })
  const items = []
  for (const r of recipients) {
    const original = await opsDb.outboundEmail.findFirst({
      where: {
        subjectType: 'supplier_rfq_recipient',
        subjectId: r.id,
        kind: 'supplier_rfq',
        status: 'sent',
      },
      select: { subject: true },
    })
    const email = buildFollowUpEmail({
      subjectTemplate: template.subjectTemplate,
      bodyTemplate: template.bodyTemplate,
      originalSubject: original?.subject ?? null,
      values: { salutation: salutation(r.contact), change_lines: sentence },
      ...(added.length ? { tables: { added_table: linesTable(added) } } : {}),
      optional: ['added_table'],
    })
    if (email.missing.length)
      throw new SafeError(`The RFQ update wording is missing ${email.missing.join(', ')}.`)
    const away = d.deferred.find((x) => x.recipientId === r.id)
    items.push({
      recipientId: r.id,
      subject: email.subject,
      bodyText: email.bodyText,
      bodyHtml: email.bodyHtml,
      ...(away ? { notBefore: new Date(`${away.until}T05:00:00Z`) } : {}),
    })
  }
  return writeFollowUpDrafts({
    kind: 'supplier_rfq_change',
    key: changeKey(changeId),
    items,
    actor: { kind: 'assistant' },
    ...(deps.now ? { now: deps.now } : {}),
    ...(deps.model ? { model: deps.model } : {}),
  })
}

/** Board 139's card preview for one change. */
export async function rfqChangePreview(
  changeId: string,
  now = new Date()
): Promise<RfqMessagesPreview> {
  const ch = await opsDb.rfqChange.findUniqueOrThrow({
    where: { id: changeId },
    select: {
      id: true,
      details: true,
      causeType: true,
      causeId: true,
      createdAt: true,
      rfq: {
        select: {
          id: true,
          ref: true,
          replyBy: true,
          enquiry: { select: { id: true, ref: true } },
          tradeGroup: { select: { name: true } },
          recipients: {
            select: {
              id: true,
              threadId: true,
              supplierTimezone: true,
              supplier: { select: { id: true, name: true, country: true } },
            },
          },
        },
      },
    },
  })
  const d = ch.details as unknown as StoredDetails
  const drafts = await opsDb.outboundEmail.findMany({
    where: {
      kind: 'supplier_rfq_change',
      status: 'draft',
      idempotencyKey: { startsWith: `${changeKey(changeId)}:` },
    },
    select: { id: true },
  })
  const rows0 = await followUpRows(drafts.map((x) => x.id))
  const undo = (await getSettings(['undo'] as const))[0].sendWindowMinutes
  const cause =
    ch.causeType === 'mail_message' && ch.causeId
      ? await opsDb.mailMessage.findUnique({
          where: { id: ch.causeId },
          select: {
            id: true,
            threadId: true,
            fromName: true,
            sentAt: true,
            summaryEn: true,
            bodyText: true,
          },
        })
      : null
  const all = [
    ...d.affected.map((a) => ({ ...a, until: null as string | null })),
    ...d.deferred.map((x) => ({
      recipientId: x.recipientId,
      reason: 'Out of office',
      until: x.until,
    })),
  ]
  const rows = all.map((a) => {
    const r = ch.rfq.recipients.find((x) => x.id === a.recipientId)!
    const draft = rows0.find((x) => x.recipientId === a.recipientId) ?? null
    const tz = r.supplierTimezone ?? tzForCountry(r.supplier.country)
    return {
      recipientId: a.recipientId,
      outboundId: draft?.outboundId ?? null,
      supplierId: r.supplier.id,
      supplier: r.supplier.name,
      to: draft?.to ?? '',
      sendLabel: localTimeLabel(new Date(now.getTime() + undo * 60_000), tz),
      passed: draft?.passed ?? false,
      reason: draft
        ? draft.passed
          ? null
          : 'The identifier check has not passed for this exact email'
        : 'No draft yet',
      note: a.reason,
      deferredUntil: a.until,
      threadId: r.threadId,
    }
  })
  const stale = d.changes.filter((c) => c.kind === 'change_quantity' || c.kind === 'spec_update')
  const sample = rows0.find((r) => !r.notBefore) ?? rows0[0]
  return {
    variant: 'change',
    rfqId: ch.rfq.id,
    rfqRef: ch.rfq.ref,
    enquiryId: ch.rfq.enquiry.id,
    enquiryRef: ch.rfq.enquiry.ref,
    groupName: ch.rfq.tradeGroup?.name ?? null,
    n: null,
    rows,
    sample: sample
      ? {
          from: sample.mailbox ?? '',
          to: sample.to,
          cc: sample.cc,
          subject: sample.subject,
          body: sample.bodyText,
        }
      : null,
    undoMinutes: undo,
    allPassed: rows.length > 0 && rows.every((r) => r.passed),
    cause:
      d.replyBy && d.changes.length === 0
        ? {
            label: 'Tender plan moved',
            quote: `Supplier reply-by moves to ${longDate(`${d.replyBy.after}T00:00:00.000Z`)}.`,
            href: null,
          }
        : {
            label: `Client change · ${longDate((cause?.sentAt ?? ch.createdAt).toISOString()).replace(/ (\w{3})\w*$/, ' $1')}`,
            quote: cause
              ? (cause.summaryEn ?? cause.bodyText?.slice(0, 300) ?? null)
              : describeChanges(d.changes),
            href: cause ? `/mail/all/${cause.threadId}` : null,
          },
    untouched: d.untouched,
    effect: [
      ...(stale.length
        ? [
            `Quotes already captured for line ${stale.map((c) => c.lineNo).join(', ')} are marked “${stale.some((c) => c.kind === 'change_quantity') ? 'quantity changed' : 'spec changed'} · awaiting revision” on Compare.`,
          ]
        : []),
      d.replyBy
        ? `Reply-by moves to ${longDate(`${d.replyBy.after}T00:00:00.000Z`).replace(/ (\w{3})\w*$/, ' $1')}.`
        : ch.rfq.replyBy
          ? `Reply-by stays ${longDate(ch.rfq.replyBy.toISOString()).replace(/ (\w{3})\w*$/, ' $1')}.`
          : 'Reply-by is unchanged.',
    ],
    answer: null,
    escalation: null,
  }
}

/** "Line 2 quantity 40 → 30 pcs; line 12 added" (when the change came from a person, not an email). */
export function describeChanges(changes: readonly LineChange[]): string {
  return changes
    .map((c) =>
      c.kind === 'change_quantity'
        ? `Line ${c.lineNo} quantity ${c.qtyBefore ?? '?'} → ${c.qtyAfter ?? '?'}${c.uom ? ` ${c.uom}` : ''}`
        : c.kind === 'spec_update'
          ? `Line ${c.lineNo} spec: ${c.specAfter ?? ''}`
          : c.kind === 'drop_lines'
            ? `Line ${c.lineNo} dropped`
            : `Line ${c.lineNo} added`
    )
    .join('; ')
}

/** After the send settles: the change is sent when every email left, partially sent when some did. */
export async function settleChangeStatus(
  tx: Prisma.TransactionClient,
  changeId: string
): Promise<void> {
  const rows = await tx.outboundEmail.groupBy({
    by: ['status'],
    where: {
      kind: 'supplier_rfq_change',
      idempotencyKey: { startsWith: `${changeKey(changeId)}:` },
      status: { not: 'draft' },
    },
    _count: { _all: true },
  })
  const count = (s: string[]) =>
    rows.filter((r) => s.includes(r.status)).reduce((n, r) => n + r._count._all, 0)
  const sent = count(['sent'])
  const pending = count(['scheduled', 'held', 'waiting_for_mailbox', 'sending'])
  const failed = count(['failed', 'unknown', 'superseded'])
  const status = pending ? null : sent && !failed ? 'sent' : sent ? 'partially_sent' : null
  if (!status) return
  const ch = await tx.rfqChange.update({
    where: { id: changeId },
    data: { status },
    select: { rfqId: true, details: true, recipientIds: true },
  })
  // S32: a reply-by move takes effect once the suppliers were told.
  const moved = (ch.details as unknown as StoredDetails).replyBy
  if (moved) {
    const replyBy = new Date(`${moved.after}T00:00:00.000Z`)
    await tx.supplierRfq.update({ where: { id: ch.rfqId }, data: { replyBy } })
    await tx.supplierRfqRecipient.updateMany({
      where: { id: { in: ch.recipientIds } },
      data: { replyBy },
    })
  }
}

/** The change follows its card (bookkeeping on the change row; the emails carry their own history). */
export async function setChangeStatus(
  tx: Prisma.TransactionClient,
  changeId: string,
  status: 'proposed' | 'cancelled',
  actionId: string,
  outboundIds?: readonly string[]
): Promise<void> {
  await tx.rfqChange.update({
    where: { id: changeId },
    data: { status, actionId, ...(outboundIds ? { outboundIds: [...outboundIds] } : {}) },
  })
}
