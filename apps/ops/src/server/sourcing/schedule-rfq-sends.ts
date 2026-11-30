import 'server-only'
import {
  DEFAULT_COUNTRY_WEEKENDS,
  INDUS_TZ,
  nextSendSlot,
  proposedMessageId,
  tzForCountry,
  wallTime,
} from '@indus/ops-core'
import { opsDb, type Prisma } from '@indus/ops-db'
import { SafeError } from '../../lib/safe-message'
import { TX_OPTIONS } from '../../lib/tx-options'
import { emitEventOrThrow } from '../../inngest/emit'
import { setActor } from '../assistant/write-tracked'
import { contentHash, runFor } from '../identity/check'
import { transitionRecipient } from './recipient-transition'
import { holidaysFor, sentInCapDay } from '../mail-send/slot'
import { undoSend } from '../mail-send/undo'
import { getSettings } from '../settings/get'

/**
 * One approval, many emails (S12-T05, boards 136 and 63; ADR-07, ADR-10, ADR-11). For one IH-RFQ ref:
 *
 *   sendPlan             what the card and board 136 show: per supplier the From / Cc, the currency, the send time in
 *                        the supplier's zone and in Dubai (the S04 supplier-morning slot after the undo hold), first
 *                        contact, whether the identifier check passed for that exact draft, and purchase@'s cap left
 *   scheduleRfqSends     on approval: every draft is checked again (a passing run for its exact hash), then in one
 *                        transaction the drafts become scheduled with one undo window, the recipients scheduled with
 *                        their send label, the RFQ scheduled; then one ops/mail.send.requested per row. Each row is
 *                        its own send run: one failure never blocks or repeats another.
 *   unscheduleRfqSends   undo inside the window: the rows are cancelled (forward-only status), copied back as
 *                        drafts, and the recipients and the RFQ go back to waiting for approval
 */
const DRAFTS = ['draft'] as const

const CITY = (tz: string) => tz.split('/').pop()!.replace(/_/g, ' ')
const DAY = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const hm = (at: Date, tz: string) => {
  const w = wallTime(at, tz)
  return {
    day: DAY[new Date(Date.UTC(w.year, w.month - 1, w.day)).getUTCDay()]!,
    time: `${String(w.hour).padStart(2, '0')}:${String(w.minute).padStart(2, '0')}`,
    key: `${w.year}-${w.month}-${w.day}`,
  }
}

export interface PlanRow {
  recipientId: string
  outboundId: string | null
  supplierId: string
  supplier: string
  place: string
  from: string
  cc: string
  currency: string | null
  sendAt: string
  /** "Now · 10:05 Dubai" or "Mon 09:00 Osaka = 04:00 Dubai" */
  sendLabel: string
  firstContact: boolean
  passed: boolean
  reason: string | null
}

export interface SendPlan {
  rfqId: string
  rfqRef: string
  enquiryId: string
  enquiryRef: string
  groupName: string
  lineCount: number
  rows: PlanRow[]
  replyBy: string | null
  cap: number
  capLeft: number
  mailbox: string | null
  undoMinutes: number
  allPassed: boolean
  firstContacts: string[]
}

const short = (address: string) => (address.includes('@') ? `${address.split('@')[0]}@` : address)

async function rowHashPasses(o: {
  subject: string
  bodyText: string | null
  bodyHtml: string
  toAddresses: string[]
  ccAddresses: string[]
  attachments: { filename: string; file: { sha256: string } }[]
}): Promise<boolean> {
  const hash = contentHash({
    subject: o.subject,
    bodyText: o.bodyText,
    bodyHtml: o.bodyHtml,
    to: o.toAddresses,
    cc: o.ccAddresses,
    attachments: o.attachments.map((a) => ({ fileName: a.filename, sha256: a.file.sha256 })),
  })
  const run = await runFor(hash, 'to_supplier')
  return !!run && (run.passed || run.overridden)
}

const draftSelect = {
  id: true,
  subject: true,
  bodyText: true,
  bodyHtml: true,
  toAddresses: true,
  ccAddresses: true,
  identifierCheck: true,
  mailboxId: true,
  mailbox: {
    select: {
      address: true,
      dailySendCap: true,
      syncState: { select: { sentToday: true, sentTodayDate: true } },
    },
  },
  attachments: {
    orderBy: { position: 'asc' },
    select: {
      filename: true,
      fileId: true,
      documentId: true,
      position: true,
      file: { select: { sha256: true } },
    },
  },
} satisfies Prisma.OutboundEmailSelect

export async function sendPlan(rfqId: string, now = new Date()): Promise<SendPlan> {
  const rfq = await opsDb.supplierRfq.findUniqueOrThrow({
    where: { id: rfqId },
    select: {
      id: true,
      ref: true,
      replyBy: true,
      enquiry: { select: { id: true, ref: true } },
      tradeGroup: { select: { name: true } },
      _count: { select: { lines: { where: { droppedAt: null } } } },
      recipients: {
        where: { removedAt: null },
        orderBy: { createdAt: 'asc' },
        select: {
          id: true,
          firstContact: true,
          askCurrency: true,
          supplierTimezone: true,
          outboundId: true,
          supplier: { select: { id: true, name: true, country: true } },
          contact: { select: { outOfOfficeUntil: true } },
        },
      },
    },
  })
  const drafts = await opsDb.outboundEmail.findMany({
    where: {
      subjectType: 'supplier_rfq_recipient',
      subjectId: { in: rfq.recipients.map((r) => r.id) },
      status: { in: [...DRAFTS] },
    },
    select: { ...draftSelect, subjectId: true },
  })
  const [timing, weekends, undo] = await getSettings([
    'send.timing',
    'calendar.country_weekends',
    'undo',
  ] as const)
  const countries = [...new Set(['AE', ...rfq.recipients.map((r) => r.supplier.country ?? 'AE')])]
  const holidays = await holidaysFor(countries, now)
  const earliest = new Date(now.getTime() + undo.sendWindowMinutes * 60_000)
  const rows: PlanRow[] = []
  for (const r of rfq.recipients) {
    const d = drafts.find((x) => x.subjectId === r.id) ?? null
    const country = r.supplier.country?.toUpperCase() ?? 'AE'
    const tz = r.supplierTimezone ?? tzForCountry(country)
    const slot = nextSendSlot({
      now: earliest,
      kind: 'supplier_rfq',
      audience: 'supplier',
      recipient: {
        country,
        tz,
        outOfOfficeUntil: r.contact?.outOfOfficeUntil?.toISOString().slice(0, 10) ?? null,
      },
      rules: timing,
      holidays,
      weekends: weekends ?? DEFAULT_COUNTRY_WEEKENDS,
    })
    const local = hm(slot.at, tz)
    const dubai = hm(slot.at, INDUS_TZ)
    const soon = slot.at.getTime() - earliest.getTime() < 60_000
    const sendLabel = soon
      ? `Now · ${dubai.time} Dubai`
      : tz === INDUS_TZ
        ? `${local.day} ${local.time} Dubai`
        : `${local.day} ${local.time} ${CITY(tz)} = ${dubai.key === local.key ? '' : `${dubai.day} `}${dubai.time} Dubai`
    const passed = d ? await rowHashPasses(d) : false
    rows.push({
      recipientId: r.id,
      outboundId: d?.id ?? null,
      supplierId: r.supplier.id,
      supplier: r.supplier.name,
      place: CITY(tz),
      from: d ? short(d.mailbox?.address ?? '') : 'purchase@',
      cc: d?.ccAddresses.map(short).join(', ') ?? '',
      currency: r.askCurrency,
      sendAt: slot.at.toISOString(),
      sendLabel,
      firstContact: r.firstContact,
      passed,
      reason: d
        ? passed
          ? null
          : 'The identifier check has not passed for this exact email'
        : 'No draft yet',
    })
  }
  const mb = drafts[0]?.mailbox ?? null
  const cap = mb?.dailySendCap ?? 0
  const used = mb ? sentInCapDay(mb.syncState ?? null, now, timing.capReset) : 0
  return {
    rfqId: rfq.id,
    rfqRef: rfq.ref,
    enquiryId: rfq.enquiry.id,
    enquiryRef: rfq.enquiry.ref,
    groupName: rfq.tradeGroup?.name ?? 'RFQ',
    lineCount: rfq._count.lines,
    rows,
    replyBy: rfq.replyBy ? rfq.replyBy.toISOString().slice(0, 10) : null,
    cap,
    capLeft: Math.max(0, cap - used),
    mailbox: mb?.address ?? null,
    undoMinutes: undo.sendWindowMinutes,
    allPassed: rows.length > 0 && rows.every((r) => r.passed),
    firstContacts: rows.filter((r) => r.firstContact).map((r) => r.supplier),
  }
}

export async function scheduleRfqSends(input: {
  rfqId: string
  actionId: string
  basisHash: string | null
  decidedById: string
  now: Date
}): Promise<{ outboundIds: string[]; undoUntil: string }> {
  const plan = await sendPlan(input.rfqId, input.now)
  const rows = plan.rows.filter((r) => r.outboundId)
  if (!rows.length) throw new SafeError(`${plan.rfqRef} has no draft to send.`)
  const failing = rows.filter((r) => !r.passed)
  if (failing.length)
    throw new SafeError(
      `The identifier check has not passed for ${failing.map((r) => r.supplier).join(', ')}. Open the draft, fix it and check again.`
    )
  const undoUntil = new Date(input.now.getTime() + plan.undoMinutes * 60_000)
  const ids = rows.map((r) => r.outboundId!)
  await opsDb.$transaction(async (tx) => {
    await setActor(tx, { kind: 'user', id: input.decidedById })
    const moved = await tx.outboundEmail.updateMany({
      where: { id: { in: ids }, status: 'draft' },
      data: {
        status: 'scheduled',
        undoUntil,
        approvedById: input.decidedById,
        approvedAt: input.now,
        actionId: input.actionId,
        basisHash: input.basisHash,
      },
    })
    if (moved.count !== ids.length)
      throw new SafeError('A draft changed while you approved; open the card again.')
    for (const r of rows)
      await transitionRecipient(tx, r.recipientId, 'scheduled', {
        ctx: { identifierPassed: true },
        actor: { kind: 'user', id: input.decidedById },
        actionId: input.actionId,
        data: { sendAt: new Date(r.sendAt), localSendLabel: r.sendLabel },
      })
    await tx.supplierRfq.updateMany({
      where: { id: input.rfqId, status: { in: ['draft', 'awaiting_approval'] } },
      data: { status: 'scheduled' },
    })
  }, TX_OPTIONS)
  const mailboxes = await opsDb.outboundEmail.findMany({
    where: { id: { in: ids } },
    select: { id: true, mailboxId: true },
  })
  for (const m of mailboxes)
    await emitEventOrThrow({
      name: 'ops/mail.send.requested',
      id: `send:${m.id}`,
      data: { outboundId: m.id, mailboxId: m.mailboxId, undoUntil: undoUntil.toISOString() },
    })
  return { outboundIds: ids, undoUntil: undoUntil.toISOString() }
}

export async function unscheduleRfqSends(actionId: string, now = new Date()): Promise<void> {
  const rows = await opsDb.outboundEmail.findMany({
    where: { actionId, status: { in: ['scheduled', 'held', 'waiting_for_mailbox'] } },
    select: {
      id: true,
      subjectId: true,
      kind: true,
      channel: true,
      mailboxId: true,
      fromAlias: true,
      toAddresses: true,
      ccAddresses: true,
      subject: true,
      bodyText: true,
      bodyHtml: true,
      enquiryId: true,
      companyId: true,
      identifierCheck: true,
      attachments: { select: { fileId: true, filename: true, documentId: true, position: true } },
    },
  })
  for (const r of rows) {
    const res = await undoSend(r.id, { now: () => now })
    if (!res.success) throw new SafeError(res.error)
  }
  await opsDb.$transaction(async (tx) => {
    await setActor(tx, { kind: 'system' })
    let rfqId: string | null = null
    for (const r of rows) {
      const copy = await tx.outboundEmail.create({
        data: {
          channel: r.channel,
          kind: r.kind,
          mailboxId: r.mailboxId,
          fromAlias: r.fromAlias,
          toAddresses: r.toAddresses,
          ccAddresses: r.ccAddresses,
          subject: r.subject,
          bodyText: r.bodyText,
          bodyHtml: r.bodyHtml,
          status: 'draft',
          idempotencyKey: `rfqdraft:undo:${r.id}`,
          enquiryId: r.enquiryId,
          companyId: r.companyId,
          subjectType: 'supplier_rfq_recipient',
          subjectId: r.subjectId,
          ...(r.identifierCheck
            ? { identifierCheck: r.identifierCheck as Prisma.InputJsonValue }
            : {}),
          attachments: {
            create: r.attachments.map((a) => ({
              fileId: a.fileId,
              filename: a.filename,
              documentId: a.documentId,
              position: a.position,
            })),
          },
        },
        select: { id: true },
      })
      await tx.outboundEmail.update({
        where: { id: copy.id },
        data: { proposedRfcMessageId: proposedMessageId(copy.id) },
      })
      if (r.subjectId) {
        // Undo: scheduled → draft, then waiting for approval again (the card comes back).
        await transitionRecipient(tx, r.subjectId, 'draft', {
          actor: { kind: 'system' },
          actionId,
          data: { sendAt: null, localSendLabel: null, outboundId: copy.id },
        })
        await transitionRecipient(tx, r.subjectId, 'awaiting_approval', {
          actor: { kind: 'system' },
          actionId,
        })
        const rec = await tx.supplierRfqRecipient.findUniqueOrThrow({
          where: { id: r.subjectId },
          select: { rfqId: true },
        })
        rfqId = rec.rfqId
      }
    }
    if (rfqId)
      await tx.supplierRfq.updateMany({
        where: { id: rfqId, status: 'scheduled' },
        data: { status: 'awaiting_approval' },
      })
  }, TX_OPTIONS)
}
