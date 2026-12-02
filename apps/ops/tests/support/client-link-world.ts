import { opsDb } from '@indus/ops-db'
import {
  buildQuotationWorld,
  setQuotationSequence,
  type QuotationWorldOut,
} from './quotation-world'

/**
 * S18 e2e and parity world (run in its own process by run-step): the S17 quotation world priced, then ISSUED the
 * way an approval issues it (INDUS/Q from the fictional local block, the client-safe snapshot, the PDF stored with
 * its SHA-256), marked sent, and shared online with one active link. Returns the link's path and what the DOM scan
 * must never find on a client page: the suppliers' names, their quote references and the unit costs. Neutral
 * names and figures only (CLAUDE.md §12).
 */
export type ClientLinkWorldOut = QuotationWorldOut & {
  documentId: string
  number: string
  path: string
  linkId: string
  forbidden: string[]
  /** With `documents`: the order and one shared link per order document kind, and the order status link. */
  order?: {
    id: string
    ref: string
    docs: Record<
      'oa' | 'pi' | 'invoice' | 'dn',
      { documentId: string; number: string; path: string; linkId: string }
    >
    status: { path: string; linkId: string }
  }
}

/** Order documents from the neutral S11 fixtures, issued under this world's order with their own numbers. */
async function buildOrderDocs(w: QuotationWorldOut & { tag: string }, ownerId: string) {
  const { renderFixtures } = await import('@indus/ops-core/src/document/__fixtures__/kinds')
  const { issueDocument } = await import('../../src/server/documents/issue')
  const { createShareLink } = await import('../../src/server/documents/links')
  const q = await opsDb.quotation.findUniqueOrThrow({
    where: { id: w.quotationId! },
    select: { clientId: true, currency: true },
  })
  const order = await opsDb.order.create({
    data: {
      ref: `SO-${w.tag}`,
      enquiryId: w.enquiryId,
      quotationId: w.quotationId,
      clientId: q.clientId!,
      clientPoNumber: `PO-${w.tag}`,
      currency: q.currency,
      orderValue: 1000,
      total: 1050,
      stage: 'shipped',
      stageChangedAt: new Date(),
      requiredDeliveryDate: new Date(Date.now() + 7 * 86_400_000),
      clientStatusNote:
        'Your order has left the port of origin and is on its way. Expected next week.',
      clientStatusNoteAt: new Date(),
    },
    select: { id: true, ref: true },
  })
  const fx = Object.fromEntries(renderFixtures().map((f) => [f.name, f.data]))
  const kinds = [
    ['oa', 'oa', 'order_acknowledgement', `INDUS/OA-${w.tag}`],
    ['pi', 'pi', 'proforma_invoice', `INDUS/PI-${w.tag}`],
    ['invoice', 'invoice', 'tax_invoice', `INDUS/INV-${w.tag}`],
    ['dn', 'delivery-note', 'delivery_note', `INDUS/DN-${w.tag}`],
  ] as const
  const docs = {} as Record<
    'oa' | 'pi' | 'invoice' | 'dn',
    { documentId: string; number: string; path: string; linkId: string }
  >
  for (const [key, fixture, shareKind, number] of kinds) {
    const docKind = key === 'dn' ? 'dn' : key
    const issued = await issueDocument({
      kind: docKind as 'oa' | 'pi' | 'invoice' | 'dn',
      data: { ...(fx[fixture] as object), no: number } as never,
      number,
      subjectType: 'order',
      subjectId: order.id,
      orderId: order.id,
      enquiryId: w.enquiryId,
      companyId: q.clientId,
      currency: q.currency,
      signerId: ownerId,
      actor: { kind: 'user', id: ownerId },
    })
    await opsDb.document.update({ where: { id: issued.documentId }, data: { orderId: order.id } })
    const link = await createShareLink({
      kind: shareKind,
      documentId: issued.documentId,
      by: { kind: 'user', id: ownerId },
      enquiryId: w.enquiryId,
    })
    docs[key] = {
      documentId: issued.documentId,
      number,
      path: new URL(link.url).pathname,
      linkId: link.id,
    }
  }
  const status = await createShareLink({
    kind: 'order_status',
    orderId: order.id,
    by: { kind: 'user', id: ownerId },
    enquiryId: w.enquiryId,
  })
  return {
    id: order.id,
    ref: order.ref,
    docs,
    status: { path: new URL(status.url).pathname, linkId: status.id },
  }
}

export async function issueForTests(quotationId: string, ownerId: string) {
  const { allocate } = await import('../../src/server/numbering/allocate')
  const { quotationDocument } = await import('../../src/server/quotation/document')
  const { issueDocument } = await import('../../src/server/documents/issue')
  const today = new Date().toISOString().slice(0, 10)
  const q = await opsDb.quotation.findUniqueOrThrow({
    where: { id: quotationId },
    select: { validityDays: true, enquiryId: true, currency: true, revision: true, clientId: true },
  })
  const number = await opsDb.$transaction(async (tx) => {
    const n = await allocate(tx, 'quotation', '', { type: 'quotation', id: quotationId })
    await tx.quotation.update({
      where: { id: quotationId },
      data: {
        status: 'approved',
        number: n.formatted,
        baseNumber: Number(n.value),
        approvedById: ownerId,
        approvedAt: new Date(),
        quotationDate: new Date(`${today}T00:00:00Z`),
        validUntil: new Date(Date.parse(`${today}T00:00:00Z`) + q.validityDays * 86_400_000),
      },
    })
    return n.formatted
  })
  const doc = await quotationDocument(quotationId, { number, date: today })
  const issued = await issueDocument(
    {
      kind: 'quotation',
      data: doc.data,
      number,
      revision: q.revision,
      subjectType: 'quotation',
      subjectId: quotationId,
      enquiryId: q.enquiryId,
      companyId: q.clientId,
      currency: q.currency,
      signerId: ownerId,
      actor: { kind: 'user', id: ownerId },
    },
    {
      inTransaction: async (tx, documentId) => {
        await tx.quotation.update({
          where: { id: quotationId },
          data: { documentId, status: 'sent' },
        })
      },
    }
  )
  return { documentId: issued.documentId, number }
}

export async function buildClientLinkWorld(input: {
  tag: string
  ref: string
}): Promise<ClientLinkWorldOut> {
  const w = await buildQuotationWorld({ ...input, priced: true, noStamp: true })
  await setQuotationSequence(true)
  const { documentId, number } = await issueForTests(w.quotationId!, w.ownerId)
  const { createShareLink } = await import('../../src/server/documents/links')
  const link = await createShareLink({
    kind: 'quotation',
    documentId,
    by: { kind: 'user', id: w.ownerId },
    enquiryId: w.enquiryId,
  })
  const suppliers = await opsDb.company.findMany({
    where: { id: { in: w.supplierIds } },
    select: { name: true },
  })
  const quotes = await opsDb.supplierQuote.findMany({
    where: { id: { in: w.quoteIds } },
    select: { supplierRef: true, lines: { select: { unitPrice: true } } },
  })
  const forbidden = [
    ...suppliers.map((s) => s.name),
    ...quotes.map((q) => q.supplierRef).filter((r): r is string => !!r && r.length > 3),
    // Unit costs as printed anywhere: 1234.50 and 1,234.50 (the scan matches whole numbers only).
    ...quotes.flatMap((q) =>
      q.lines
        .map((l) => l.unitPrice?.toNumber())
        .filter((v): v is number => typeof v === 'number' && v >= 10)
        .flatMap((v) => [
          v.toFixed(2),
          v.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }),
        ])
    ),
  ]
  return {
    ...w,
    documentId,
    number,
    path: new URL(link.url).pathname,
    linkId: link.id,
    forbidden: [...new Set(forbidden)],
    ...(input.documents
      ? { order: await buildOrderDocs({ ...w, tag: input.tag }, w.ownerId) }
      : {}),
  }
}
