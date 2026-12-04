import 'server-only'
import * as Sentry from '@sentry/nextjs'
import {
  addWorkingDays,
  applyTemplate,
  buildPo,
  fillTemplate,
  proposedMessageId,
  replyReferences,
  type DocumentData,
  type Letterhead,
} from '@indus/ops-core'
import { opsDb, Prisma } from '@indus/ops-db'
import { emitEventOrThrow } from '../../inngest/emit'
import { SafeError } from '../../lib/safe-message'
import { TX_OPTIONS } from '../../lib/tx-options'
import { requestAction } from '../assistant/request'
import { setActor } from '../assistant/write-tracked'
import { loadLetterhead } from '../documents/assets'
import { issueVersion } from '../documents/issue'
import { toSupplierSafePo } from '../documents/mappers'
import { getActiveTemplate } from '../documents/templates'
import { checkSupplierBound } from '../identity/supplier-bound'
import { replySubject } from '../mail/reply'
import { holidaysFor } from '../mail-send/slot'
import { undoSend } from '../mail-send/undo'
import { allocate, peek, release } from '../numbering/allocate'
import { textToHtml } from '../quotation/send'
import { getSetting, getSettings } from '../settings/get'
import { changeSupplierPoStatus } from './supplier-pos'
import { changeDocumentStatus } from '../documents/status'

/**
 * #28 supplier purchase orders (S24-T04, board 70; locked Draft and ask: only the Owner approves, also enforced by the
 * database trigger on approvedById).
 *
 *   draftSupplierPos   after the order is created: one draft PO per selected supplier quote, its lines at the
 *                      offer's prices with the description the supplier saw on the RFQ; one #28 card each
 *   poInputs           the PO document, the cover from purchase@ in the supplier's RFQ thread (supplier_po_cover),
 *                      and the checks: identifiers in the email and every printed field, the offer still valid,
 *                      held until the client's advance
 *   schedulePoSend     approval: the PO number, approved by the Owner, its document; the email scheduled with the
 *                      undo window, or held (no clock) until the client's advance; the PDF issued and attached
 *   undoPoSend         nothing left: the number released, the PO back to draft
 *   onPoSettled        sent: the PO Sent, the acknowledgement due in N working days on the supplier's calendar
 *   releaseHeldPos     the client's advance is in: every held PO email of the order is scheduled
 */
const today = (d = new Date()) => d.toISOString().slice(0, 10)

export async function draftSupplierPos(orderId: string): Promise<string[]> {
  const o = await opsDb.order.findUniqueOrThrow({
    where: { id: orderId },
    select: {
      enquiryId: true,
      holdSupplierPosUntilAdvance: true,
      requiredDeliveryDate: true,
      supplierPos: { select: { id: true } },
      lines: {
        orderBy: { lineNo: 'asc' },
        select: {
          id: true,
          qty: true,
          enquiryLineId: true,
          enquiryLine: {
            select: {
              description: true,
              selectedQuoteLine: {
                select: {
                  unitPrice: true,
                  offeredPartNo: true,
                  supplierItemNo: true,
                  offeredDescription: true,
                  quote: {
                    select: {
                      id: true,
                      supplierId: true,
                      currency: true,
                      incoterm: true,
                      incotermPlace: true,
                      paymentTerms: true,
                      rfqId: true,
                      recipient: { select: { contactId: true } },
                    },
                  },
                },
              },
              rfqLines: { select: { rfqId: true, sentDescription: true } },
            },
          },
        },
      },
    },
  })
  if (o.supplierPos.length) return o.supplierPos.map((p) => p.id)
  const groups = new Map<string, typeof o.lines>()
  for (const l of o.lines) {
    const q = l.enquiryLine?.selectedQuoteLine?.quote
    if (!q || l.enquiryLine?.selectedQuoteLine?.unitPrice == null) continue
    groups.set(q.id, [...(groups.get(q.id) ?? []), l])
  }
  const ids: string[] = []
  await opsDb.$transaction(async (tx) => {
    await setActor(tx, { kind: 'system' })
    for (const lines of groups.values()) {
      const q = lines[0]!.enquiryLine!.selectedQuoteLine!.quote
      const rows = lines.map((l, k) => {
        const sq = l.enquiryLine!.selectedQuoteLine!
        const sent = l.enquiryLine!.rfqLines.find((r) => r.rfqId === q.rfqId)?.sentDescription
        const amount = sq.unitPrice!.mul(l.qty)
        return {
          orderLineId: l.id,
          position: k + 1,
          // What the supplier saw: the RFQ's cleaned description, else their own offer text. Never the client's.
          description: sent ?? sq.offeredDescription ?? 'As per your offer',
          partNo: sq.offeredPartNo ?? sq.supplierItemNo ?? null,
          qty: l.qty,
          unitPrice: sq.unitPrice!,
          amount,
        }
      })
      const total = rows.reduce((n, r) => n.add(r.amount), new Prisma.Decimal(0))
      const po = await tx.supplierPo.create({
        data: {
          orderId,
          supplierId: q.supplierId,
          contactId: q.recipient?.contactId ?? null,
          supplierQuoteId: q.id,
          currency: q.currency ?? 'USD',
          incoterm: q.incoterm,
          incotermPlace: q.incotermPlace,
          paymentTerms: q.paymentTerms,
          total,
          holdUntilClientAdvance: o.holdSupplierPosUntilAdvance,
          readyDateRequested: o.requiredDeliveryDate,
          lines: { create: rows },
        },
        select: { id: true },
      })
      ids.push(po.id)
    }
  }, TX_OPTIONS)
  for (const id of ids)
    await requestAction({
      actionKey: 'supplier_pos',
      subjectType: 'supplier_po',
      subjectId: id,
      enquiryId: o.enquiryId,
      trigger: 'order.created',
      origin: 'live',
      sourceVersion: 'po:v0',
    })
  return ids
}

export interface PoDoc {
  data: DocumentData
  letterhead: Letterhead
  numberShown: string | null
}

export async function poDocument(
  poId: string,
  opts: { number?: string | null; date?: string } = {}
): Promise<PoDoc> {
  const po = await opsDb.supplierPo.findUniqueOrThrow({
    where: { id: poId },
    select: {
      currency: true,
      paymentTerms: true,
      inspectionRequired: true,
      markingInstructions: true,
    },
  })
  const [mailbox, next, active, signer, ackDays] = await Promise.all([
    opsDb.mailbox.findFirst({ where: { role: 'supplier' }, select: { address: true } }),
    opts.number ? Promise.resolve(null) : peek(opsDb, 'supplier_po').catch(() => null),
    getActiveTemplate('po'),
    opsDb.user.findFirst({
      where: { status: 'active', role: 'helper' },
      orderBy: { createdAt: 'asc' },
      select: { id: true, name: true },
    }),
    getSetting('orders')
      .then((s) => s.supplierAckWorkingDays)
      .catch(() => 3),
  ])
  const { letterhead } = await loadLetterhead({
    role: 'supplier',
    currency: po.currency,
    signerId: signer?.id ?? null,
  })
  const safe = await toSupplierSafePo(poId, {
    number: opts.number ?? null,
    ...(next ? { previewNumber: `${next} · next free` } : {}),
    date: opts.date ?? today(),
    fromName: letterhead.legalName,
    fromAddress: mailbox?.address ?? 'purchase@',
  })
  const terms = [
    ...(po.paymentTerms ? [{ label: 'Payment', text: po.paymentTerms }] : []),
    ...(po.inspectionRequired
      ? [{ label: 'Inspection', text: 'Third-party inspection at works, 5 days’ notice.' }]
      : []),
    {
      label: 'Marking',
      text:
        po.markingInstructions ??
        'Mark cases with our IH reference only, so they can be forwarded unopened.',
    },
    { label: 'Acknowledgement', text: `Please acknowledge within ${ackDays} working days.` },
  ]
  const built = buildPo(safe, {
    terms,
    signer: { name: signer?.name ?? 'Purchasing', role: 'Purchasing' },
    previewLabel: 'INDUS/PO · not numbered yet',
  })
  return {
    data: applyTemplate(built, active.definition),
    letterhead,
    numberShown: opts.number ?? (next ? `${next} · next free` : null),
  }
}

export interface PoInputs {
  poId: string
  orderId: string
  orderRef: string
  enquiryId: string
  status: string
  supplierName: string
  supplierRef: string | null
  currency: string
  total: string
  lines: number
  next: string | null
  held: boolean
  mailbox: { id: string; address: string } | null
  to: string | null
  contactId: string | null
  threadId: string | null
  rfcMessageId: string | null
  subject: string
  body: string
  checks: Array<{ label: string; status: 'pass' | 'warn' | 'fail'; detail?: string }>
  blocks: string[]
}

export async function poInputs(poId: string, now = new Date()): Promise<PoInputs> {
  const po = await opsDb.supplierPo.findUniqueOrThrow({
    where: { id: poId },
    select: {
      id: true,
      status: true,
      number: true,
      currency: true,
      total: true,
      holdUntilClientAdvance: true,
      supplier: { select: { name: true } },
      contact: { select: { id: true, email: true, name: true } },
      supplierQuote: {
        select: {
          supplierRef: true,
          validUntil: true,
          recipient: {
            select: { threadId: true, outboundId: true, rfq: { select: { ref: true } } },
          },
        },
      },
      order: {
        select: {
          id: true,
          ref: true,
          enquiryId: true,
          advanceReceivedAt: true,
          advanceAmount: true,
        },
      },
      _count: { select: { lines: true } },
    },
  })
  const r = po.supplierQuote?.recipient
  const [mailbox, sent, tpl, next, ackDays, doc] = await Promise.all([
    opsDb.mailbox.findFirst({
      where: { role: 'supplier', status: { in: ['live', 'behind'] } },
      select: { id: true, address: true },
    }),
    r?.outboundId
      ? opsDb.outboundEmail.findUnique({
          where: { id: r.outboundId },
          select: { subject: true, rfcMessageId: true },
        })
      : null,
    opsDb.emailTemplate.findUnique({
      where: { key: 'supplier_po_cover' },
      select: { subjectTemplate: true, bodyTemplate: true },
    }),
    po.number ? Promise.resolve(null) : peek(opsDb, 'supplier_po').catch(() => null),
    getSetting('orders')
      .then((s) => s.supplierAckWorkingDays)
      .catch(() => 3),
    poDocument(poId),
  ])
  const shown = po.number ?? next ?? 'INDUS/PO'
  const helper = await opsDb.user.findFirst({
    where: { status: 'active', role: 'helper' },
    orderBy: { createdAt: 'asc' },
    select: { name: true },
  })
  const values = {
    contact_first_name: po.contact?.name?.split(/\s+/)[0] ?? 'Sir or Madam',
    original_subject: sent?.subject ?? r?.rfq.ref ?? 'Purchase order',
    supplier_quote_ref: po.supplierQuote?.supplierRef ?? 'your offer',
    po_number: shown,
    ack_days: String(ackDays),
    owner_name: helper?.name ?? 'Purchasing',
  }
  const subject = tpl
    ? fillTemplate(tpl.subjectTemplate, values)
    : { text: values.original_subject, missing: [] }
  const body = tpl
    ? fillTemplate(tpl.bodyTemplate, values)
    : { text: '', missing: ['the supplier_po_cover template'] }
  const text = body.text.replace(/\n{3,}/g, '\n\n').trim()
  const exempt = [po.supplier.name.toLowerCase()]
  const [mail, printed] = await Promise.all([
    checkSupplierBound(`${subject.text}\n${text}`, { exempt }),
    // Every printed field of the PO, as the supplier will read it.
    checkSupplierBound(JSON.stringify(doc.data), { exempt }),
  ])
  const held = po.holdUntilClientAdvance && !po.order.advanceReceivedAt && !!po.order.advanceAmount
  const validOk =
    !po.supplierQuote?.validUntil ||
    po.supplierQuote.validUntil.getTime() >= new Date(today(now)).getTime()
  const checks: PoInputs['checks'] = [
    mail.passed && printed.passed
      ? { label: 'Client identifiers: none on the PO or the email', status: 'pass' }
      : {
          label: 'Client identifiers: none on the PO or the email',
          status: 'fail',
          detail: [...mail.hits, ...printed.hits].map((h) => h.term).join(', '),
        },
    validOk
      ? { label: 'The offer is still valid', status: 'pass' }
      : {
          label: 'The offer is still valid',
          status: 'warn',
          detail: `It lapsed on ${today(po.supplierQuote!.validUntil!)}; confirm the price before sending`,
        },
    held
      ? {
          label: 'Held until the client’s advance is received',
          status: 'warn',
          detail: 'Approving holds it; it leaves when the advance is matched',
        }
      : { label: 'Ready to send', status: 'pass' },
  ]
  const blocks = [
    ...(!mail.passed || !printed.passed
      ? ['The PO or its email carries a client identifier.']
      : []),
    ...(!mailbox ? ['Waiting for purchase@: connect the mailbox first.'] : []),
    ...(!po.contact?.email ? ['No supplier contact to send to.'] : []),
    ...(!po.number && !next ? ['Seed the supplier PO numbers in Settings › Numbering first.'] : []),
    ...([...subject.missing, ...body.missing].length ? ['The cover template is incomplete.'] : []),
  ]
  return {
    poId: po.id,
    orderId: po.order.id,
    orderRef: po.order.ref,
    enquiryId: po.order.enquiryId,
    status: po.status,
    supplierName: po.supplier.name,
    supplierRef: po.supplierQuote?.supplierRef ?? null,
    currency: po.currency,
    total: po.total.toDecimalPlaces(2).toString(),
    lines: po._count.lines,
    next: shown,
    held,
    mailbox,
    to: po.contact?.email ?? null,
    contactId: po.contact?.id ?? null,
    threadId: r?.threadId ?? null,
    rfcMessageId: sent?.rfcMessageId ?? null,
    subject: replySubject(subject.text),
    body: text,
    checks,
    blocks,
  }
}

/** Approval of a #28 card (the Owner's). */
export async function schedulePoSend(i: {
  actionId: string
  version: number
  basisHash: string | null
  decidedById: string
  now: Date
  poId: string
}): Promise<{ outboundIds: string[]; undoUntil: string }> {
  const action = await opsDb.assistantAction.findUniqueOrThrow({
    where: { id: i.actionId },
    select: { preview: true, effectivePayload: true },
  })
  const preview = (action.preview ?? {}) as { to?: string[]; subject?: string; text?: string }
  const edit = (action.effectivePayload ?? {}) as { to?: string[]; subject?: string; body?: string }
  const inputs = await poInputs(i.poId, i.now)
  if (inputs.blocks.length) throw new SafeError(inputs.blocks[0]!)
  const { sendWindowMinutes } = await getSetting('undo')
  const undoUntil = new Date(i.now.getTime() + sendWindowMinutes * 60_000)
  const tx1 = await opsDb.$transaction(async (tx) => {
    await setActor(tx, { kind: 'user', id: i.decidedById })
    const n = await allocate(tx, 'supplier_po', '', { type: 'supplier_po', id: i.poId })
    const swap = (s: string) =>
      inputs.next && inputs.next !== n.formatted ? s.split(inputs.next).join(n.formatted) : s
    const po = await tx.supplierPo.findUniqueOrThrow({
      where: { id: i.poId },
      select: { status: true },
    })
    if (po.status === 'draft')
      await changeSupplierPoStatus(tx, {
        poId: i.poId,
        to: 'awaiting_approval',
        actor: { kind: 'system' },
        actionId: i.actionId,
      })
    const documentId = (
      await tx.document.create({
        data: {
          kind: 'supplier_po',
          direction: 'produced',
          number: n.formatted,
          revision: 1,
          status: 'draft',
          subjectType: 'supplier_po',
          subjectId: i.poId,
          orderId: inputs.orderId,
          enquiryId: inputs.enquiryId,
          currentVersion: 0,
        },
        select: { id: true },
      })
    ).id
    await changeSupplierPoStatus(tx, {
      poId: i.poId,
      to: 'approved',
      actor: { kind: 'user', id: i.decidedById, role: 'owner' },
      actionId: i.actionId,
      ctx: { numberAllocated: true },
      note: `Approved ${n.formatted}`,
      data: {
        number: n.formatted,
        approvedById: i.decidedById,
        approvedAt: i.now,
        approvalActionId: i.actionId,
        documentId,
      },
    })
    const ob = await tx.outboundEmail.create({
      data: {
        channel: 'gmail',
        kind: 'supplier_po',
        mailboxId: inputs.mailbox!.id,
        threadId: inputs.threadId,
        inReplyToRfcId: inputs.rfcMessageId,
        referencesRfcIds: inputs.rfcMessageId ? replyReferences([], inputs.rfcMessageId) : [],
        toAddresses: edit.to ?? preview.to ?? (inputs.to ? [inputs.to] : []),
        ccAddresses: [],
        bccAddresses: [],
        subject: swap(edit.subject ?? preview.subject ?? inputs.subject),
        bodyHtml: textToHtml(swap(edit.body ?? preview.text ?? inputs.body)),
        bodyText: swap(edit.body ?? preview.text ?? inputs.body),
        // Held until the client's advance: no undo clock until it is released.
        status: inputs.held ? 'held' : 'scheduled',
        undoUntil: inputs.held ? null : undoUntil,
        idempotencyKey: `${i.actionId}:${i.version}`,
        approvedById: i.decidedById,
        approvedAt: i.now,
        basisHash: i.basisHash,
        actionId: i.actionId,
        enquiryId: inputs.enquiryId,
        contactId: inputs.contactId,
        subjectType: 'supplier_po',
        subjectId: i.poId,
        createdById: i.decidedById,
        ...(inputs.held ? { failureReason: 'held_until_advance' } : {}),
      },
      select: { id: true },
    })
    await tx.outboundEmail.update({
      where: { id: ob.id },
      data: { proposedRfcMessageId: proposedMessageId(ob.id) },
    })
    return { outboundId: ob.id, number: n.formatted, documentId }
  }, TX_OPTIONS)
  try {
    const doc = await poDocument(i.poId, { number: tx1.number, date: today(i.now) })
    await issueVersion(
      tx1.documentId,
      {
        kind: 'po',
        data: doc.data,
        number: tx1.number,
        enquiryId: inputs.enquiryId,
        orderId: inputs.orderId,
        currency: inputs.currency,
        actor: { kind: 'user', id: i.decidedById },
        now: i.now,
      },
      {
        inTransaction: async (tx, documentId) => {
          const v = await tx.documentVersion.findFirstOrThrow({
            where: { documentId, fileId: { not: null } },
            orderBy: { version: 'desc' },
            select: { id: true, fileId: true },
          })
          await tx.outboundAttachment.create({
            data: {
              outboundId: tx1.outboundId,
              fileId: v.fileId!,
              filename: `${tx1.number.replace(/\//g, '-')}.pdf`,
              documentId,
              position: 0,
            },
          })
        },
      }
    )
  } catch (error) {
    Sentry.withScope((scope) => {
      scope.setTag('step', 'supplier-po-render')
      Sentry.captureException(error)
    })
    await opsDb.outboundEmail.updateMany({
      where: { id: tx1.outboundId, status: { in: ['scheduled', 'held'] } },
      data: { status: 'held', failureReason: 'render_failed' },
    })
    return { outboundIds: [tx1.outboundId], undoUntil: undoUntil.toISOString() }
  }
  if (!inputs.held)
    await emitEventOrThrow({
      name: 'ops/mail.send.requested',
      id: `send:${tx1.outboundId}`,
      data: {
        outboundId: tx1.outboundId,
        mailboxId: inputs.mailbox!.id,
        undoUntil: undoUntil.toISOString(),
      },
    })
  return { outboundIds: [tx1.outboundId], undoUntil: undoUntil.toISOString() }
}

/** Undo (inside the window, or any time while held): nothing left, so the number goes back and the PO is a draft. */
export async function undoPoSend(actionId: string, now = new Date()): Promise<void> {
  const rows = await opsDb.outboundEmail.findMany({
    where: { actionId, kind: 'supplier_po' },
    select: { id: true, status: true, subjectId: true },
  })
  for (const r of rows.filter((x) =>
    ['scheduled', 'held', 'waiting_for_mailbox'].includes(x.status)
  )) {
    const res = await undoSend(r.id, { now: () => now })
    if (!res.success) throw new SafeError(res.error)
  }
  const poId = rows[0]?.subjectId
  if (!poId) return
  await opsDb.$transaction(async (tx) => {
    await setActor(tx, { kind: 'system' })
    const po = await tx.supplierPo.findUniqueOrThrow({
      where: { id: poId },
      select: { status: true, number: true, documentId: true },
    })
    if (po.status !== 'approved' || !po.number) return
    await release(tx, 'supplier_po', po.number, { outboundStatus: 'cancelled' })
    if (po.documentId)
      await changeDocumentStatus(tx, {
        documentId: po.documentId,
        to: 'void',
        ctx: { withinUndo: true },
      })
    await changeSupplierPoStatus(tx, {
      poId,
      to: 'draft',
      actor: { kind: 'system' },
      actionId,
      ctx: { withinUndo: true },
      note: `Undone · ${po.number} released`,
      data: {
        number: null,
        approvedById: null,
        approvedAt: null,
        approvalActionId: null,
        documentId: null,
      },
    })
  }, TX_OPTIONS)
}

/** The PO has left: Sent, and the supplier's acknowledgement due in N working days on their calendar. */
export async function onPoSettled(
  tx: Prisma.TransactionClient,
  row: { outboundId: string; status: string; subjectId: string | null; sentAt: Date | null },
  actionId: string,
  ack: {
    workingDays: number
    country: string
    holidays: Parameters<typeof addWorkingDays>[3]
    weekends: Parameters<typeof addWorkingDays>[4]
  } | null
): Promise<void> {
  if (row.status !== 'sent' || !row.subjectId) return
  const po = await tx.supplierPo.findUniqueOrThrow({
    where: { id: row.subjectId },
    select: { status: true, documentId: true },
  })
  if (po.status !== 'approved') return
  const sentAt = row.sentAt ?? new Date()
  const due = ack
    ? addWorkingDays(
        {
          year: sentAt.getUTCFullYear(),
          month: sentAt.getUTCMonth() + 1,
          day: sentAt.getUTCDate(),
        },
        ack.workingDays,
        ack.country,
        ack.holidays,
        ack.weekends
      )
    : null
  await changeSupplierPoStatus(tx, {
    poId: row.subjectId,
    to: 'sent',
    actor: { kind: 'system' },
    actionId,
    data: {
      sentAt,
      sentOutboundId: row.outboundId,
      ...(due ? { ackRequestedBy: new Date(Date.UTC(due.year, due.month - 1, due.day)) } : {}),
    },
  })
  if (po.documentId) await changeDocumentStatus(tx, { documentId: po.documentId, to: 'sent' })
}

/** The supplier's calendar, read before the settling transaction (never a pool read inside it). */
export async function ackCalendarFor(poId: string) {
  const po = await opsDb.supplierPo.findUnique({
    where: { id: poId },
    select: { supplier: { select: { country: true } } },
  })
  const country = po?.supplier.country?.toUpperCase() ?? 'AE'
  const [[orders, weekends], holidays] = await Promise.all([
    getSettings(['orders', 'calendar.country_weekends'] as const),
    holidaysFor([country], new Date()),
  ])
  return { workingDays: orders.supplierAckWorkingDays, country, holidays, weekends }
}

/** The client's advance is in: the order's held PO emails get their undo window and go. */
export async function releaseHeldPos(orderId: string, now = new Date()): Promise<number> {
  const { sendWindowMinutes } = await getSetting('undo')
  const undoUntil = new Date(now.getTime() + sendWindowMinutes * 60_000)
  const held = await opsDb.outboundEmail.findMany({
    where: {
      kind: 'supplier_po',
      status: 'held',
      failureReason: 'held_until_advance',
      subjectType: 'supplier_po',
      subjectId: {
        in: (await opsDb.supplierPo.findMany({ where: { orderId }, select: { id: true } })).map(
          (p) => p.id
        ),
      },
    },
    select: { id: true, mailboxId: true },
  })
  for (const h of held) {
    const moved = await opsDb.outboundEmail.updateMany({
      where: { id: h.id, status: 'held' },
      data: { status: 'scheduled', undoUntil, failureReason: null },
    })
    if (!moved.count) continue
    await emitEventOrThrow({
      name: 'ops/mail.send.requested',
      id: `send:${h.id}:released`,
      data: { outboundId: h.id, mailboxId: h.mailboxId, undoUntil: undoUntil.toISOString() },
    })
  }
  return held.length
}
