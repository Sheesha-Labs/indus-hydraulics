import 'server-only'
import * as Sentry from '@sentry/nextjs'
import { fillTemplate, percentOf, proposedMessageId, replyReferences } from '@indus/ops-core'
import { opsDb, Prisma } from '@indus/ops-db'
import { emitEventOrThrow } from '../../inngest/emit'
import { SafeError } from '../../lib/safe-message'
import { TX_OPTIONS } from '../../lib/tx-options'
import { setActor, writeTracked } from '../assistant/write-tracked'
import { issueVersion } from '../documents/issue'
import { clientThread } from '../enquiry/client-thread'
import { enquiryDenyList, scanClientBound } from '../identity/client-bound'
import { replySubject } from '../mail/reply'
import { undoSend } from '../mail-send/undo'
import { allocate, peek, release } from '../numbering/allocate'
import { textToHtml } from '../quotation/send'
import { getSetting } from '../settings/get'
import { orderDocument, orderTerms } from './documents'
import { changeOrderStage } from './stage'
import { changeDocumentStatus, changeDocumentStatuses } from '../documents/status'

/**
 * #26 order acknowledgement and proforma (S24-T02, board 38; max Draft and ask: it carries client prices, and only
 * the Owner approves). The cover email is the `order_ack_cover` template filled by code from sales@ in the client's
 * thread; the OA and, with an advance, the PI are attached.
 *
 *   ackInputs         the email, the numbers it will take, and what blocks it (an Owner decision still open on the PO
 *                     check, no mailbox, numbering not seeded, a supplier name, cost or margin in the text)
 *   scheduleOrderAck  on approval, one transaction: the OA (and PI) numbers, their document rows, the proforma as an
 *                     Ops-only client invoice (never pushed to Zoho), the terms snapshot and the scheduled email with
 *                     approvedById; then the PDFs rendered and attached outside it; then the send request
 *   undoOrderAck      inside the window: the email cancelled, both numbers released, the files voided, the proforma
 *                     voided
 *   onOrderAckSettled once it has left: documents sent; the order moves to Advance (or Production with no advance);
 *                     ops/order.advance.requested plans the reminders
 *
 * (decision) No model: the cover says what the board needs, deterministically; a drafting prompt can replace it.
 */
const DAY = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric',
  month: 'long',
  year: 'numeric',
  timeZone: 'UTC',
})

export interface AckInputs {
  orderId: string
  orderRef: string
  enquiryId: string
  clientId: string
  contactId: string | null
  clientPo: string
  currency: string
  total: string
  advancePct: number
  advance: string | null
  oaNext: string | null
  piNext: string | null
  mailbox: { id: string; address: string } | null
  to: string | null
  threadId: string | null
  rfcMessageId: string | null
  referencesRfcIds: string[]
  subject: string
  body: string
  missing: string[]
  blocks: string[]
  stage: string
}

export async function ackInputs(orderId: string): Promise<AckInputs> {
  const o = await opsDb.order.findUniqueOrThrow({
    where: { id: orderId },
    select: {
      id: true,
      ref: true,
      stage: true,
      enquiryId: true,
      clientId: true,
      contactId: true,
      clientPoNumber: true,
      currency: true,
      total: true,
      advancePct: true,
      requiredDeliveryDate: true,
      incoterm: true,
      deliveryPoint: true,
      poCheckRecords: {
        select: { items: { where: { decision: 'owner_decision' }, select: { field: true } } },
      },
      enquiry: { select: { owner: { select: { name: true } } } },
    },
  })
  const advancePct = o.advancePct ? Number(o.advancePct) : 0
  const [thread, tpl, oaNext, piNext, deny] = await Promise.all([
    clientThread(o.enquiryId),
    opsDb.emailTemplate.findUnique({
      where: { key: 'order_ack_cover' },
      select: { subjectTemplate: true, bodyTemplate: true },
    }),
    peek(opsDb, 'order_ack').catch(() => null),
    advancePct > 0 ? peek(opsDb, 'proforma').catch(() => null) : Promise.resolve(null),
    enquiryDenyList(o.enquiryId),
  ])
  const total = o.total.toDecimalPlaces(2).toString()
  const advance = advancePct > 0 ? percentOf(total, String(advancePct)) : null
  const values = {
    contact_first_name: thread.contact?.firstName ?? 'Sir or Madam',
    original_subject: (thread.source?.subject ?? `Your order ${o.clientPoNumber}`).replace(
      /^(\s*re:\s*)+/i,
      ''
    ),
    client_po: o.clientPoNumber,
    oa_number: oaNext ?? 'INDUS/OA',
    pi_sentence:
      advancePct > 0
        ? ` and our proforma invoice ${piNext ?? 'INDUS/PI'} for the ${advancePct}% advance, ${o.currency} ${advance}`
        : '',
    delivery_sentence: o.requiredDeliveryDate
      ? `We confirm delivery ${[o.incoterm, o.deliveryPoint].filter(Boolean).join(' ')} by ${DAY.format(o.requiredDeliveryDate)}.`.replace(
          '  ',
          ' '
        )
      : 'We will confirm the delivery date with the supplier’s acknowledgement.',
    owner_name: o.enquiry.owner?.name ?? 'Indus Hydraulics',
  }
  const subject = tpl
    ? fillTemplate(tpl.subjectTemplate, values)
    : { text: `RE: ${values.original_subject}`, missing: [] }
  const body = tpl
    ? fillTemplate(tpl.bodyTemplate, values)
    : { text: '', missing: ['the order_ack_cover template'] }
  const text = body.text.replace(/\n{3,}/g, '\n\n').trim()
  const scan = scanClientBound(`${subject.text}\n${text}`, deny)
  const hits = [...scan.identity, ...scan.money.filter((m) => m.kind === 'margin')]
  const ownerOpen = o.poCheckRecords.flatMap((c) => c.items).map((i) => i.field)
  const blocks = [
    ...(ownerOpen.length
      ? [`Waiting on your decision about ${ownerOpen[0]!.replace(/_/g, ' ')} on the PO check.`]
      : []),
    ...(o.stage !== 'confirmed'
      ? ['The order has moved on; the acknowledgement has been sent.']
      : []),
    ...(!thread.mailbox ? ['Waiting for sales@: connect the mailbox first.'] : []),
    ...(!thread.contact?.email ? ['No client contact to send to.'] : []),
    ...(!oaNext || (advancePct > 0 && !piNext)
      ? ['Seed the order acknowledgement and proforma numbers in Settings › Numbering first.']
      : []),
    ...(hits.length ? [`The email names a supplier, a cost or a margin: “${hits[0]!.term}”.`] : []),
  ]
  return {
    orderId: o.id,
    orderRef: o.ref,
    enquiryId: o.enquiryId,
    clientId: o.clientId,
    contactId: o.contactId ?? thread.contact?.id ?? null,
    clientPo: o.clientPoNumber,
    currency: o.currency,
    total,
    advancePct,
    advance,
    oaNext,
    piNext,
    mailbox: thread.mailbox,
    to: thread.contact?.email ?? null,
    threadId: thread.source?.threadId ?? null,
    rfcMessageId: thread.source?.rfcMessageId ?? null,
    referencesRfcIds: thread.source?.referencesRfcIds ?? [],
    subject: thread.source ? replySubject(thread.source.subject) : subject.text,
    body: text,
    missing: [...new Set([...subject.missing, ...body.missing])],
    blocks,
    stage: o.stage,
  }
}

/** Approval of the #26 card. */
export async function scheduleOrderAck(i: {
  actionId: string
  version: number
  basisHash: string | null
  decidedById: string
  now: Date
  orderId: string
}): Promise<{ outboundIds: string[]; undoUntil: string }> {
  const action = await opsDb.assistantAction.findUniqueOrThrow({
    where: { id: i.actionId },
    select: { preview: true, effectivePayload: true },
  })
  const preview = (action.preview ?? {}) as {
    to?: string[]
    cc?: string[]
    subject?: string
    text?: string
  }
  const edit = (action.effectivePayload ?? {}) as {
    to?: string[]
    cc?: string[]
    subject?: string
    body?: string
  }
  const inputs = await ackInputs(i.orderId)
  if (inputs.blocks.length) throw new SafeError(inputs.blocks[0]!)
  const { sendWindowMinutes } = await getSetting('undo')
  const undoUntil = new Date(i.now.getTime() + sendWindowMinutes * 60_000)
  const terms = await orderTerms(i.orderId)
  const today = i.now.toISOString().slice(0, 10)
  const by = { kind: 'user' as const, id: i.decidedById }
  const tx1 = await opsDb.$transaction(async (tx) => {
    await setActor(tx, by)
    const o = await tx.order.findUniqueOrThrow({
      where: { id: i.orderId },
      select: { stage: true, version: true },
    })
    if (o.stage !== 'confirmed') throw new SafeError('The acknowledgement has already been sent.')
    const oa = await allocate(tx, 'order_ack', '', { type: 'order', id: i.orderId })
    const pi =
      inputs.advancePct > 0
        ? await allocate(tx, 'proforma', '', { type: 'order', id: i.orderId })
        : null
    const swap = (s: string) =>
      [
        [inputs.oaNext, oa.formatted],
        [inputs.piNext, pi?.formatted ?? null],
      ].reduce<string>((t, [from, to]) => (from && to ? t.split(from).join(to) : t), s)
    const subject = swap(edit.subject ?? preview.subject ?? inputs.subject)
    const body = swap(edit.body ?? preview.text ?? inputs.body)
    const doc = async (kind: 'order_acknowledgement' | 'proforma_invoice', number: string) =>
      (
        await tx.document.create({
          data: {
            kind,
            direction: 'produced',
            number,
            revision: 1,
            status: 'draft',
            subjectType: 'order',
            subjectId: i.orderId,
            orderId: i.orderId,
            enquiryId: inputs.enquiryId,
            companyId: inputs.clientId,
            currentVersion: 0,
          },
          select: { id: true },
        })
      ).id
    const oaDoc = await doc('order_acknowledgement', oa.formatted)
    const piDoc = pi ? await doc('proforma_invoice', pi.formatted) : null
    await writeTracked(
      tx,
      {
        actor: by,
        actionId: i.actionId,
        enquiryId: inputs.enquiryId,
        subjectType: 'order',
        subjectId: i.orderId,
        changes: [
          { field: 'orderAck', before: null, after: oa.formatted, kind: 'documents' },
          ...(pi
            ? [{ field: 'proforma', before: null, after: pi.formatted, kind: 'documents' as const }]
            : []),
        ],
        note: `Approved ${oa.formatted}${pi ? ` and ${pi.formatted}` : ''}`,
      },
      async (t) => {
        await t.order.update({
          where: { id: i.orderId },
          data: {
            termsSnapshot: terms as unknown as Prisma.InputJsonValue,
            advanceAmount: inputs.advance ? new Prisma.Decimal(inputs.advance) : null,
          },
        })
        if (pi)
          // Ops-only (ADR-17): never pushed to Zoho; the advance is recorded against it when paid.
          await t.clientInvoice.create({
            data: {
              kind: 'proforma_advance',
              number: pi.formatted,
              orderId: i.orderId,
              clientId: inputs.clientId,
              currency: inputs.currency,
              subtotal: new Prisma.Decimal(inputs.advance!),
              total: new Prisma.Decimal(inputs.advance!),
              amountDue: new Prisma.Decimal(inputs.advance!),
              issuedAt: new Date(`${today}T00:00:00Z`),
              status: 'draft',
              documentId: piDoc,
            },
          })
      }
    )
    const ob = await tx.outboundEmail.create({
      data: {
        channel: 'gmail',
        kind: 'order_acknowledgement',
        mailboxId: inputs.mailbox!.id,
        threadId: inputs.threadId,
        inReplyToRfcId: inputs.rfcMessageId,
        referencesRfcIds: inputs.rfcMessageId
          ? replyReferences(inputs.referencesRfcIds, inputs.rfcMessageId)
          : [],
        toAddresses: edit.to ?? preview.to ?? (inputs.to ? [inputs.to] : []),
        ccAddresses: edit.cc ?? preview.cc ?? [],
        bccAddresses: [],
        subject,
        bodyHtml: textToHtml(body),
        bodyText: body,
        status: 'scheduled',
        undoUntil,
        idempotencyKey: `${i.actionId}:${i.version}`,
        approvedById: i.decidedById,
        approvedAt: i.now,
        basisHash: i.basisHash,
        actionId: i.actionId,
        enquiryId: inputs.enquiryId,
        companyId: inputs.clientId,
        contactId: inputs.contactId,
        subjectType: 'order',
        subjectId: i.orderId,
        createdById: i.decidedById,
      },
      select: { id: true },
    })
    await tx.outboundEmail.update({
      where: { id: ob.id },
      data: { proposedRfcMessageId: proposedMessageId(ob.id) },
    })
    return {
      outboundId: ob.id,
      oa: { number: oa.formatted, doc: oaDoc },
      pi: pi ? { number: pi.formatted, doc: piDoc! } : null,
    }
  }, TX_OPTIONS)

  // Outside any transaction: each PDF with its real number, stored with its SHA-256 and attached.
  const signerId =
    (
      await opsDb.user.findFirst({
        where: { role: 'owner', status: 'active' },
        select: { id: true },
      })
    )?.id ?? null
  try {
    let position = 0
    for (const [kind, d] of [
      ['oa', tx1.oa],
      ['pi', tx1.pi],
    ] as const) {
      if (!d) continue
      const built = await orderDocument(i.orderId, kind, { number: d.number, date: today })
      const at = position++
      await issueVersion(
        d.doc,
        {
          kind,
          data: built.data,
          number: d.number,
          enquiryId: inputs.enquiryId,
          orderId: i.orderId,
          companyId: inputs.clientId,
          currency: inputs.currency,
          signerId,
          actor: by,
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
                filename: `${d.number.replace(/\//g, '-')}.pdf`,
                documentId,
                position: at,
              },
            })
            await tx.documentVersion.update({
              where: { id: v.id },
              data: { sentOutboundId: tx1.outboundId },
            })
          },
        }
      )
    }
  } catch (error) {
    Sentry.withScope((scope) => {
      scope.setTag('step', 'order-ack-render')
      Sentry.captureException(error)
    })
    await opsDb.outboundEmail.updateMany({
      where: { id: tx1.outboundId, status: 'scheduled' },
      data: { status: 'held', failureReason: 'render_failed' },
    })
    return { outboundIds: [tx1.outboundId], undoUntil: undoUntil.toISOString() }
  }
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

/** Undo inside the window: nothing left, so both numbers go back and the files and the proforma are voided. */
export async function undoOrderAck(actionId: string, now = new Date()): Promise<void> {
  const rows = await opsDb.outboundEmail.findMany({
    where: { actionId, kind: 'order_acknowledgement' },
    select: { id: true, status: true, subjectId: true },
  })
  for (const r of rows.filter((x) =>
    ['scheduled', 'held', 'waiting_for_mailbox'].includes(x.status)
  )) {
    const res = await undoSend(r.id, { now: () => now })
    if (!res.success) throw new SafeError(res.error)
  }
  const orderId = rows[0]?.subjectId
  if (!orderId) return
  await opsDb.$transaction(async (tx) => {
    await setActor(tx, { kind: 'system' })
    const out = await tx.outboundEmail.findFirst({
      where: { actionId, kind: 'order_acknowledgement' },
      orderBy: { createdAt: 'desc' },
      select: { status: true },
    })
    const docs = await tx.document.findMany({
      where: {
        orderId,
        kind: { in: ['order_acknowledgement', 'proforma_invoice'] },
        status: { in: ['draft', 'approved'] },
      },
      select: { id: true, kind: true, number: true },
    })
    for (const d of docs) {
      if (d.number)
        await release(tx, d.kind === 'order_acknowledgement' ? 'order_ack' : 'proforma', d.number, {
          outboundStatus: out?.status ?? null,
        })
      await changeDocumentStatus(tx, { documentId: d.id, to: 'void', ctx: { withinUndo: true } })
    }
    await writeTracked(
      tx,
      {
        actor: { kind: 'system' },
        actionId,
        subjectType: 'order',
        subjectId: orderId,
        changes: [
          {
            field: 'orderAck',
            before: docs.map((d) => d.number).join(', '),
            after: null,
            kind: 'documents',
          },
        ],
        note: 'Undone · numbers released',
      },
      (t) =>
        t.clientInvoice.updateMany({
          where: { orderId, kind: 'proforma_advance', status: 'draft' },
          data: { status: 'void', number: null },
        })
    )
  }, TX_OPTIONS)
}

/** The acknowledgement has left: documents sent; the order to Advance (or Production); reminders planned. */
export async function onOrderAckSettled(
  tx: Prisma.TransactionClient,
  row: { outboundId: string; status: string; subjectId: string | null; sentAt: Date | null },
  actionId: string
): Promise<
  { name: `ops/${string}`; id?: string; data: Record<string, string | number | boolean | null> }[]
> {
  if (row.status !== 'sent' || !row.subjectId) return []
  const orderId = row.subjectId
  const o = await tx.order.findUniqueOrThrow({
    where: { id: orderId },
    select: { stage: true, advanceAmount: true },
  })
  const ackDocs = {
    orderId,
    kind: {
      in: ['order_acknowledgement', 'proforma_invoice'] as Array<
        'order_acknowledgement' | 'proforma_invoice'
      >,
    },
  }
  await changeDocumentStatuses(tx, { ...ackDocs, status: 'draft' }, 'approved')
  await changeDocumentStatuses(tx, { ...ackDocs, status: 'approved' }, 'sent')
  await tx.clientInvoice.updateMany({
    where: { orderId, kind: 'proforma_advance', status: 'draft' },
    data: { status: 'sent' },
  })
  const hasAdvance = !!o.advanceAmount && Number(o.advanceAmount) > 0
  if (o.stage === 'confirmed')
    await changeOrderStage(tx, {
      orderId,
      to: hasAdvance ? 'advance' : 'production',
      ctx: { hasAdvance },
      actor: { kind: 'system' },
      actionId,
      note: hasAdvance ? 'Acknowledged · advance requested' : 'Acknowledged · no advance',
    })
  return hasAdvance
    ? [
        {
          name: 'ops/order.advance.requested',
          id: `advance:${orderId}`,
          data: { orderId, sentAt: (row.sentAt ?? new Date()).toISOString() },
        },
      ]
    : []
}
