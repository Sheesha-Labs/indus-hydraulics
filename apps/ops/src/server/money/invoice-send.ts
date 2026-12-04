import 'server-only'
import * as Sentry from '@sentry/nextjs'
import {
  applyTemplate,
  buildCreditNote,
  buildInvoice,
  createClientSafeOrderDoc,
  fillTemplate,
  proposedMessageId,
  replyReferences,
  type ClientSafeOrderDoc,
  type CreditNoteInput,
  type DocumentData,
  type InvoiceInput,
} from '@indus/ops-core'
import { opsDb, Prisma } from '@indus/ops-db'
import { emitEventOrThrow } from '../../inngest/emit'
import { SafeError } from '../../lib/safe-message'
import { TX_OPTIONS } from '../../lib/tx-options'
import { setActor, writeTracked } from '../assistant/write-tracked'
import { loadLetterhead } from '../documents/assets'
import { issueVersion } from '../documents/issue'
import { changeDocumentStatus } from '../documents/status'
import { getActiveTemplate } from '../documents/templates'
import { clientThread } from '../enquiry/client-thread'
import { enquiryDenyList, scanClientBound } from '../identity/client-bound'
import { replySubject } from '../mail/reply'
import { allocate, peek, release } from '../numbering/allocate'
import { textToHtml } from '../quotation/send'
import { getSetting } from '../settings/get'
import { zohoClient } from '../zoho/client'
import { documentNumberContinuity } from '../zoho/continuity'
import { releaseWaiting, skipWaiting, enqueueZohoPush } from '../zoho/outbox'
import { zohoInvoiceGate } from './invoices'

/**
 * Board 46 "Send invoice" / "Send credit note" (S26-T03, S27-T01; ADR-15, ADR-17). The Owner's alone.
 *
 *   sendInputs        the cover email (invoice_cover / credit_note_cover filled by code), the client's thread on
 *                     sales@, the next number, and what blocks it (Zoho gate, numbering, mailbox, contact, a supplier
 *                     name, cost or margin in the text)
 *   approveAndSend…   continuity with Zoho first (the number must equal Zoho's next; out of step allocates nothing);
 *                     then one transaction: the number, the document row, the scheduled email with approvedById;
 *                     then the PDF rendered once and attached; then the send request; the Zoho push waits for the
 *                     email to leave (waiting_undo)
 *   onClientDocSettled  sent: the invoice sent, the document sent, reminders planned (tax invoice), the Zoho push
 *                     released; cancelled inside the window: the number released, the document voided, the invoice
 *                     back to draft and nothing reaches Zoho
 *
 * Zoho receives a draft with our number (ignore_auto_number_generation) and it is marked sent there; Zoho never
 * emails the client.
 */
type Actor = { id: string; role: 'owner' | 'helper' }
const today = (now: Date) => now.toISOString().slice(0, 10)
const day = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null)
const DAY = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric',
  month: 'long',
  year: 'numeric',
  timeZone: 'UTC',
})
const fmt = (d: Prisma.Decimal) =>
  Number(d.toFixed(2)).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })

const SEQ = { tax_invoice: 'tax_invoice', credit_note: 'credit_note' } as const
const DOC_KIND = { tax_invoice: 'tax_invoice', credit_note: 'credit_note' } as const

export interface ClientDocSendInputs {
  invoiceId: string
  kind: 'tax_invoice' | 'credit_note'
  orderId: string
  orderRef: string
  enquiryId: string
  clientId: string
  contactId: string | null
  currency: string
  next: string | null
  mailbox: { id: string; address: string } | null
  to: string | null
  threadId: string | null
  rfcMessageId: string | null
  referencesRfcIds: string[]
  subject: string
  body: string
  blocks: string[]
}

async function load(invoiceId: string) {
  return opsDb.clientInvoice.findUniqueOrThrow({
    where: { id: invoiceId },
    select: {
      id: true,
      kind: true,
      status: true,
      number: true,
      currency: true,
      subtotal: true,
      vatAmount: true,
      total: true,
      advanceDeducted: true,
      amountDue: true,
      dueAt: true,
      vatTreatment: true,
      fxRateToAed: true,
      fxRateDate: true,
      clientId: true,
      shipmentId: true,
      disputeReason: true,
      creditNoteFor: { select: { number: true } },
      order: {
        select: {
          id: true,
          ref: true,
          enquiryId: true,
          contactId: true,
          clientPoNumber: true,
          clientPoDate: true,
          enquiry: { select: { owner: { select: { name: true } } } },
        },
      },
    },
  })
}

export async function clientDocSendInputs(
  invoiceId: string,
  deps: { gate?: Awaited<ReturnType<typeof zohoInvoiceGate>> } = {}
): Promise<ClientDocSendInputs> {
  const c = await load(invoiceId)
  if (c.kind === 'proforma_advance')
    throw new SafeError('A proforma is sent with the acknowledgement.')
  const kind = c.kind
  const [thread, tpl, next, deny, gate, dn, pi] = await Promise.all([
    clientThread(c.order.enquiryId),
    opsDb.emailTemplate.findUnique({
      where: { key: kind === 'tax_invoice' ? 'invoice_cover' : 'credit_note_cover' },
      select: { subjectTemplate: true, bodyTemplate: true },
    }),
    peek(opsDb, SEQ[kind]).catch(() => null),
    enquiryDenyList(c.order.enquiryId),
    deps.gate ?? zohoInvoiceGate(),
    c.shipmentId
      ? opsDb.document.findFirst({
          where: {
            kind: 'delivery_note',
            subjectType: 'shipment',
            subjectId: c.shipmentId,
            status: { in: ['approved', 'sent'] },
          },
          select: { number: true },
        })
      : null,
    opsDb.clientInvoice.findFirst({
      where: { orderId: c.order.id, kind: 'proforma_advance', status: { not: 'void' } },
      select: { number: true },
    }),
  ])
  const values: Record<string, string> = {
    contact_first_name: thread.contact?.firstName ?? 'Sir or Madam',
    original_subject: (thread.source?.subject ?? `Your order ${c.order.clientPoNumber}`).replace(
      /^(\s*re:\s*)+/i,
      ''
    ),
    client_po: c.order.clientPoNumber,
    invoice_number:
      kind === 'tax_invoice' ? (next ?? 'INDUS/INV') : (c.creditNoteFor?.number ?? ''),
    credit_note_number: next ?? 'INDUS/CN',
    dn_sentence: dn?.number ? `, for the goods delivered under ${dn.number}` : '',
    currency: c.currency,
    amount_due: fmt(c.amountDue),
    amount: fmt(c.total),
    due_date: c.dueAt ? DAY.format(c.dueAt) : 'on receipt',
    advance_sentence:
      !c.advanceDeducted.isZero() && pi?.number
        ? ` The advance received against ${pi.number} (${c.currency} ${fmt(c.advanceDeducted)}) is deducted.`
        : '',
    reason: c.disputeReason ?? '',
    owner_name: c.order.enquiry.owner?.name ?? 'Indus Hydraulics',
  }
  const subject = tpl
    ? fillTemplate(tpl.subjectTemplate, values)
    : { text: '', missing: ['template'] }
  const body = tpl ? fillTemplate(tpl.bodyTemplate, values) : { text: '', missing: ['template'] }
  const text = body.text.replace(/\n{3,}/g, '\n\n').trim()
  const scan = scanClientBound(`${subject.text}\n${text}`, deny)
  const hits = [...scan.identity, ...scan.money.filter((m) => m.kind === 'margin')]
  const blocks = [
    ...(c.status !== 'draft' ? ['This has already been sent.'] : []),
    ...(!gate.ok ? [`${gate.reason}.`] : []),
    ...(!next
      ? [
          `Seed the ${kind === 'tax_invoice' ? 'tax invoice' : 'credit note'} numbers in Settings › Numbering first.`,
        ]
      : []),
    ...(!thread.mailbox ? ['Waiting for sales@: connect the mailbox first.'] : []),
    ...(!thread.contact?.email ? ['No client contact to send to.'] : []),
    ...(!tpl ? ['The cover email template is missing (Settings › Templates).'] : []),
    ...(hits.length ? [`The email names a supplier, a cost or a margin: “${hits[0]!.term}”.`] : []),
  ]
  return {
    invoiceId,
    kind,
    orderId: c.order.id,
    orderRef: c.order.ref,
    enquiryId: c.order.enquiryId,
    clientId: c.clientId,
    contactId: c.order.contactId || thread.contact?.id || null,
    currency: c.currency,
    next,
    mailbox: thread.mailbox,
    to: thread.contact?.email ?? null,
    threadId: thread.source?.threadId ?? null,
    rfcMessageId: thread.source?.rfcMessageId ?? null,
    referencesRfcIds: thread.source?.referencesRfcIds ?? [],
    subject: thread.source ? replySubject(thread.source.subject) : subject.text,
    body: text,
    blocks,
  }
}

/** The invoice or credit note as the client reads it (house layout), from client-side figures only. */
export async function clientDocData(
  invoiceId: string,
  opts: { number: string | null; date: string }
): Promise<{ data: DocumentData; kind: 'invoice' | 'cn' }> {
  const c = await opsDb.clientInvoice.findUniqueOrThrow({
    where: { id: invoiceId },
    select: {
      kind: true,
      currency: true,
      subtotal: true,
      advanceDeducted: true,
      dueAt: true,
      vatTreatment: true,
      fxRateToAed: true,
      disputeReason: true,
      creditNoteFor: { select: { number: true } },
      shipment: {
        select: {
          lines: {
            select: {
              qty: true,
              orderLine: {
                select: {
                  lineNo: true,
                  description: true,
                  clientPartNo: true,
                  uom: true,
                  rate: true,
                },
              },
            },
          },
        },
      },
      order: {
        select: {
          id: true,
          currency: true,
          clientPoNumber: true,
          paymentTermsText: true,
          client: { select: { name: true, legalName: true, city: true, country: true } },
          contact: { select: { name: true } },
          lines: {
            where: { cancelledQty: { equals: 0 } },
            orderBy: { lineNo: 'asc' },
            select: {
              lineNo: true,
              description: true,
              clientPartNo: true,
              qty: true,
              uom: true,
              rate: true,
            },
          },
        },
      },
    },
  })
  const vat = c.vatTreatment === 'zero_rated' ? ('zero_rated' as const) : ('standard' as const)
  const src = c.shipment
    ? c.shipment.lines.map((l) => ({ ...l.orderLine, qty: l.qty }))
    : c.order.lines
  const billTo = {
    label: 'Bill to',
    name: c.order.client.legalName || c.order.client.name,
    lines: [
      ...(c.order.contact?.name ? [`Attn: ${c.order.contact.name}`] : []),
      [c.order.client.city, c.order.client.country].filter(Boolean).join(', '),
    ].filter(Boolean),
  }
  const [pi, dn, terms, owner, active] = await Promise.all([
    opsDb.clientInvoice.findFirst({
      where: { orderId: c.order.id, kind: 'proforma_advance', status: { not: 'void' } },
      select: { number: true },
    }),
    Promise.resolve(null),
    import('../orders/documents').then((m) => m.orderTerms(c.order.id)),
    opsDb.user.findFirst({
      where: { role: 'owner', status: 'active' },
      orderBy: { createdAt: 'asc' },
      select: { id: true, name: true },
    }),
    getActiveTemplate(c.kind === 'credit_note' ? 'cn' : 'invoice'),
  ])
  void dn
  const { letterhead } = await loadLetterhead({
    role: 'client',
    currency: c.currency,
    signerId: owner?.id ?? null,
  })
  const ctx = {
    terms: terms.map((t) => ({ label: t.label, text: t.text })),
    bank: letterhead.bank.lines.length ? { lines: letterhead.bank.lines } : null,
    signer: { name: owner?.name ?? 'Sales', role: 'Sales' },
    previewLabel:
      c.kind === 'credit_note' ? 'INDUS/CN · not numbered yet' : 'INDUS/INV · not numbered yet',
  }
  const base = {
    number: opts.number,
    date: opts.date,
    currency: c.currency,
    billTo,
    ...(c.currency !== 'AED' && vat === 'standard' && c.fxRateToAed
      ? { aedRate: c.fxRateToAed.toDecimalPlaces(4).toString() }
      : {}),
  }
  if (c.kind === 'credit_note') {
    const doc = createClientSafeOrderDoc({
      ...base,
      kind: 'cn',
      invoiceRef: c.creditNoteFor?.number ?? '',
      reason: c.disputeReason ?? 'Credit note',
      lines: [
        {
          lineNo: 1,
          description: `Credit against ${c.creditNoteFor?.number ?? 'the invoice'}`,
          qty: '1',
          uom: 'lot',
          rate: c.subtotal.toDecimalPlaces(4).toString(),
          vat,
          state: 'priced',
        },
      ],
    }) as ClientSafeOrderDoc<CreditNoteInput>
    return { kind: 'cn', data: applyTemplate(buildCreditNote(doc, ctx), active.definition) }
  }
  const doc = createClientSafeOrderDoc({
    ...base,
    kind: 'invoice',
    clientPo: c.order.clientPoNumber,
    lines: src.map((l) => ({
      lineNo: l.lineNo,
      description: l.description,
      ...(l.clientPartNo ? { clientPartNumber: l.clientPartNo } : {}),
      qty: l.qty.toDecimalPlaces(4).toString(),
      uom: l.uom,
      rate: l.rate.toDecimalPlaces(4).toString(),
      vat,
      state: 'priced' as const,
    })),
    ...(!c.advanceDeducted.isZero()
      ? {
          advancePaid: c.advanceDeducted.toDecimalPlaces(2).toString(),
          ...(pi?.number ? { advanceRef: pi.number } : {}),
        }
      : {}),
    ...(c.dueAt ? { paymentDue: DAY.format(c.dueAt) } : {}),
  }) as ClientSafeOrderDoc<InvoiceInput>
  return { kind: 'invoice', data: applyTemplate(buildInvoice(doc, ctx), active.definition) }
}

/** The CBUAE rate on the invoice date (UAE VAT): the draft's rate is refreshed when the date has moved. */
async function refreshRate(invoiceId: string, date: string): Promise<void> {
  const c = await opsDb.clientInvoice.findUniqueOrThrow({
    where: { id: invoiceId },
    select: { currency: true, vatAmount: true, fxRateDate: true },
  })
  if (c.currency === 'AED') return
  const r = await opsDb.fxRate.findFirst({
    where: { currency: c.currency, rateDate: { lte: new Date(`${date}T00:00:00Z`) } },
    orderBy: [{ rateDate: 'desc' }, { fetchedAt: 'desc' }],
    select: { rateToAed: true, rateDate: true },
  })
  if (!r)
    throw new SafeError(
      `No CBUAE rate for ${c.currency} on or before ${date}; enter today's rate first.`
    )
  if (day(c.fxRateDate) === day(r.rateDate)) return
  await opsDb.clientInvoice.update({
    where: { id: invoiceId },
    data: {
      fxRateToAed: r.rateToAed,
      fxRateDate: r.rateDate,
      vatAmountAed: c.vatAmount.mul(r.rateToAed).toDecimalPlaces(2),
    },
  })
}

/** "Send invoice" / "Send credit note": the Owner, Zoho in step, then numbered, rendered and scheduled. */
export async function approveAndSendClientDoc(
  by: Actor,
  invoiceId: string,
  now = new Date(),
  deps: {
    client?: Awaited<ReturnType<typeof zohoClient>>
    gate?: Awaited<ReturnType<typeof zohoInvoiceGate>>
  } = {}
): Promise<{ outboundId: string; number: string; undoUntil: string }> {
  if (by.role !== 'owner') throw new SafeError('Only Krishan sends a tax invoice or a credit note.')
  const inputs = await clientDocSendInputs(invoiceId, deps.gate ? { gate: deps.gate } : {})
  if (inputs.blocks.length) throw new SafeError(inputs.blocks[0]!)
  const client = deps.client ?? (await zohoClient())
  const cont = await documentNumberContinuity(SEQ[inputs.kind], client, now)
  if (!cont.ok) throw new SafeError(cont.reason ?? 'Out of step with Zoho.')
  const date = today(now)
  await refreshRate(invoiceId, date)
  const { sendWindowMinutes } = await getSetting('undo')
  const undoUntil = new Date(now.getTime() + sendWindowMinutes * 60_000)
  const actor = { kind: 'user' as const, id: by.id }
  const tx1 = await opsDb.$transaction(async (tx) => {
    await setActor(tx, actor)
    const cur = await tx.clientInvoice.findUniqueOrThrow({
      where: { id: invoiceId },
      select: { status: true, number: true },
    })
    if (cur.status !== 'draft' || cur.number) throw new SafeError('This has already been sent.')
    const n = await allocate(tx, SEQ[inputs.kind], '', { type: 'client_invoice', id: invoiceId })
    const swap = (s: string) => (inputs.next ? s.split(inputs.next).join(n.formatted) : s)
    // A number given back by Undo is reused with its voided document row (S17 rule: the row is kept for audit).
    const voided = await tx.document.findFirst({
      where: { kind: DOC_KIND[inputs.kind], number: n.formatted, status: 'void' },
      orderBy: { createdAt: 'desc' },
      select: { id: true },
    })
    if (voided)
      await changeDocumentStatus(tx, {
        documentId: voided.id,
        to: 'draft',
        ctx: { reuseReleasedNumber: true },
        data: {
          subjectType: 'client_invoice',
          subjectId: invoiceId,
          orderId: inputs.orderId,
          enquiryId: inputs.enquiryId,
          companyId: inputs.clientId,
        },
      })
    const doc = voided
      ? { id: voided.id }
      : await tx.document.create({
          data: {
            kind: DOC_KIND[inputs.kind],
            direction: 'produced',
            number: n.formatted,
            revision: 1,
            status: 'draft',
            subjectType: 'client_invoice',
            subjectId: invoiceId,
            orderId: inputs.orderId,
            enquiryId: inputs.enquiryId,
            companyId: inputs.clientId,
            currentVersion: 0,
          },
          select: { id: true },
        })
    await writeTracked(
      tx,
      {
        actor,
        enquiryId: inputs.enquiryId,
        subjectType: 'client_invoice',
        subjectId: invoiceId,
        changes: [{ field: 'number', before: null, after: n.formatted, kind: 'documents' }],
        note: `Approved ${n.formatted}`,
      },
      (t) =>
        t.clientInvoice.update({
          where: { id: invoiceId },
          data: {
            number: n.formatted,
            issuedAt: new Date(`${date}T00:00:00Z`),
            documentId: doc.id,
          },
        })
    )
    const body = swap(inputs.body)
    const ob = await tx.outboundEmail.create({
      data: {
        channel: 'gmail',
        kind: 'invoice',
        mailboxId: inputs.mailbox!.id,
        threadId: inputs.threadId,
        inReplyToRfcId: inputs.rfcMessageId,
        referencesRfcIds: inputs.rfcMessageId
          ? replyReferences(inputs.referencesRfcIds, inputs.rfcMessageId)
          : [],
        toAddresses: inputs.to ? [inputs.to] : [],
        ccAddresses: [],
        bccAddresses: [],
        subject: swap(inputs.subject),
        bodyHtml: textToHtml(body),
        bodyText: body,
        status: 'scheduled',
        undoUntil,
        idempotencyKey: `client-doc:${invoiceId}:send`,
        approvedById: by.id,
        approvedAt: now,
        enquiryId: inputs.enquiryId,
        companyId: inputs.clientId,
        contactId: inputs.contactId,
        subjectType: 'client_invoice',
        subjectId: invoiceId,
        createdById: by.id,
      },
      select: { id: true },
    })
    await tx.outboundEmail.update({
      where: { id: ob.id },
      data: { proposedRfcMessageId: proposedMessageId(ob.id) },
    })
    return { outboundId: ob.id, number: n.formatted, documentId: doc.id }
  }, TX_OPTIONS)

  // The Zoho push waits for the email to leave; Undo inside the window means nothing reaches Zoho.
  await enqueueZohoPush({
    kind: inputs.kind === 'tax_invoice' ? 'invoice' : 'credit_note',
    localId: invoiceId,
    version: 1,
    waitForSend: true,
  })

  try {
    const built = await clientDocData(invoiceId, { number: tx1.number, date })
    await issueVersion(
      tx1.documentId,
      {
        kind: built.kind,
        data: built.data,
        number: tx1.number,
        enquiryId: inputs.enquiryId,
        orderId: inputs.orderId,
        companyId: inputs.clientId,
        currency: inputs.currency,
        signerId: by.id,
        actor,
        now,
        templateId: null,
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
          await tx.documentVersion.update({
            where: { id: v.id },
            data: { sentOutboundId: tx1.outboundId },
          })
        },
      }
    )
  } catch (error) {
    Sentry.withScope((scope) => {
      scope.setTag('step', 'client-doc-render')
      Sentry.captureException(error)
    })
    await opsDb.outboundEmail.updateMany({
      where: { id: tx1.outboundId, status: 'scheduled' },
      data: { status: 'held', failureReason: 'render_failed' },
    })
    return { outboundId: tx1.outboundId, number: tx1.number, undoUntil: undoUntil.toISOString() }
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
  return { outboundId: tx1.outboundId, number: tx1.number, undoUntil: undoUntil.toISOString() }
}

/**
 * The email of a tax invoice or credit note settled (called from settleActionForOutbound for a send with no card).
 * Sent: the record and its document sent, reminders planned, the Zoho push released. Cancelled inside the window:
 * the number goes back, the document is voided, the record returns to draft and nothing reaches Zoho.
 */
export async function onClientDocSettled(outboundId: string): Promise<void> {
  const o = await opsDb.outboundEmail.findUnique({
    where: { id: outboundId },
    select: { status: true, kind: true, subjectType: true, subjectId: true, sentAt: true },
  })
  if (!o || o.kind !== 'invoice' || o.subjectType !== 'client_invoice' || !o.subjectId) return
  const invoiceId = o.subjectId
  const c = await opsDb.clientInvoice.findUniqueOrThrow({
    where: { id: invoiceId },
    select: {
      kind: true,
      status: true,
      number: true,
      documentId: true,
      order: { select: { enquiryId: true } },
    },
  })
  const pushKind = c.kind === 'credit_note' ? ('credit_note' as const) : ('invoice' as const)
  if (o.status === 'sent') {
    if (c.status === 'draft')
      await opsDb.$transaction(async (tx) => {
        await setActor(tx, { kind: 'system' })
        if (c.documentId) {
          const d = await tx.document.findUniqueOrThrow({
            where: { id: c.documentId },
            select: { status: true },
          })
          if (d.status === 'draft')
            await changeDocumentStatus(tx, { documentId: c.documentId, to: 'approved', ctx: {} })
          if (d.status === 'draft' || d.status === 'approved')
            await changeDocumentStatus(tx, { documentId: c.documentId, to: 'sent', ctx: {} })
        }
        await writeTracked(
          tx,
          {
            actor: { kind: 'system' },
            enquiryId: c.order.enquiryId,
            subjectType: 'client_invoice',
            subjectId: invoiceId,
            changes: [{ field: 'status', before: 'draft', after: 'sent', kind: 'status' }],
            note: `${c.number} sent`,
          },
          (t) =>
            t.clientInvoice.updateMany({
              where: { id: invoiceId, status: 'draft' },
              data: { status: 'sent' },
            })
        )
      }, TX_OPTIONS)
    if (c.kind === 'tax_invoice') {
      const { planInvoiceReminders } = await import('./invoice-lifecycle')
      await planInvoiceReminders(invoiceId)
    }
    await releaseWaiting(pushKind, invoiceId)
    return
  }
  if (o.status !== 'cancelled' || c.status !== 'draft' || !c.number) return
  await skipWaiting(pushKind, invoiceId)
  await opsDb.$transaction(async (tx) => {
    await setActor(tx, { kind: 'system' })
    await release(tx, c.kind === 'credit_note' ? 'credit_note' : 'tax_invoice', c.number!, {
      outboundStatus: 'cancelled',
    })
    if (c.documentId)
      await changeDocumentStatus(tx, {
        documentId: c.documentId,
        to: 'void',
        ctx: { withinUndo: true },
      })
    await writeTracked(
      tx,
      {
        actor: { kind: 'system' },
        enquiryId: c.order.enquiryId,
        subjectType: 'client_invoice',
        subjectId: invoiceId,
        changes: [{ field: 'number', before: c.number, after: null, kind: 'documents' }],
        note: 'Undone · number released',
      },
      (t) =>
        t.clientInvoice.update({
          where: { id: invoiceId },
          data: { number: null, issuedAt: null, documentId: null },
        })
    )
  }, TX_OPTIONS)
}

/** A credit note against a sent tax invoice (board 46), drafted for the Owner to send. Amount before VAT. */
export async function draftCreditNote(
  by: Actor,
  i: { invoiceId: string; amount: string; reason: string }
): Promise<string> {
  if (by.role !== 'owner') throw new SafeError('Only Krishan raises a credit note.')
  if (!/^\d+(?:\.\d{1,2})?$/.test(i.amount) || Number(i.amount) <= 0)
    throw new SafeError('Enter the amount to credit, before VAT.')
  const reason = i.reason.trim()
  if (reason.length < 3) throw new SafeError('Say why the credit note is raised.')
  const inv = await opsDb.clientInvoice.findUniqueOrThrow({
    where: { id: i.invoiceId },
    select: {
      kind: true,
      status: true,
      number: true,
      orderId: true,
      clientId: true,
      currency: true,
      subtotal: true,
      vatTreatment: true,
      fxRateToAed: true,
      fxRateDate: true,
      order: { select: { enquiryId: true } },
    },
  })
  if (inv.kind !== 'tax_invoice' || !inv.number || inv.status === 'draft' || inv.status === 'void')
    throw new SafeError('A credit note corrects a sent tax invoice.')
  const amount = new Prisma.Decimal(i.amount)
  if (amount.gt(inv.subtotal)) throw new SafeError('The credit is larger than the invoice.')
  const vat =
    inv.vatTreatment === 'zero_rated'
      ? new Prisma.Decimal(0)
      : amount.mul('0.05').toDecimalPlaces(2)
  const total = amount.add(vat)
  return opsDb.$transaction(async (tx) => {
    await setActor(tx, { kind: 'user', id: by.id })
    const cn = await tx.clientInvoice.create({
      data: {
        kind: 'credit_note',
        orderId: inv.orderId,
        clientId: inv.clientId,
        currency: inv.currency,
        subtotal: amount,
        vatAmount: vat,
        vatAmountAed: inv.fxRateToAed ? vat.mul(inv.fxRateToAed).toDecimalPlaces(2) : vat,
        fxRateToAed: inv.fxRateToAed,
        fxRateDate: inv.fxRateDate,
        total,
        amountDue: total,
        vatTreatment: inv.vatTreatment,
        creditNoteForId: i.invoiceId,
        disputeReason: reason,
        status: 'draft',
      },
      select: { id: true },
    })
    await writeTracked(
      tx,
      {
        actor: { kind: 'user', id: by.id },
        enquiryId: inv.order.enquiryId,
        subjectType: 'client_invoice',
        subjectId: cn.id,
        changes: [{ field: 'status', before: null, after: 'draft', kind: 'status' }],
        note: `Credit note drafted against ${inv.number}: ${inv.currency} ${total.toFixed(2)}`,
      },
      async () => undefined
    )
    return cn.id
  }, TX_OPTIONS)
}
