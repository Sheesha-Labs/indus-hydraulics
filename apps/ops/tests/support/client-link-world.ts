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
  }
}
