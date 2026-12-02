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
  const { issueVersion } = await import('../../src/server/documents/issue')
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
  // As the approval does (S18-T07): a number released by an Undo elsewhere comes back with its voided row.
  const voided = await opsDb.document.findFirst({
    where: { kind: 'quotation', number, status: 'void' },
    select: { id: true },
  })
  const documentId = voided
    ? (
        await opsDb.document.update({
          where: { id: voided.id },
          data: {
            status: 'draft',
            subjectType: 'quotation',
            subjectId: quotationId,
            enquiryId: q.enquiryId,
            companyId: q.clientId,
          },
          select: { id: true },
        })
      ).id
    : (
        await opsDb.document.create({
          data: {
            kind: 'quotation',
            direction: 'produced',
            number,
            revision: q.revision,
            status: 'draft',
            subjectType: 'quotation',
            subjectId: quotationId,
            enquiryId: q.enquiryId,
            companyId: q.clientId,
            currentVersion: 0,
          },
          select: { id: true },
        })
      ).id
  const issued = await issueVersion(
    documentId,
    {
      kind: 'quotation',
      data: doc.data,
      number,
      revision: q.revision,
      enquiryId: q.enquiryId,
      companyId: q.clientId,
      currency: q.currency,
      signerId: ownerId,
      actor: { kind: 'user', id: ownerId },
    },
    {
      inTransaction: async (tx, id) => {
        await tx.quotation.update({
          where: { id: quotationId },
          data: { documentId: id, status: 'sent' },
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

export type LinkStatePaths = Record<
  'expired' | 'regenerated' | 'withdrawn' | 'replaced' | 'generating',
  { path: string; linkId: string }
> & { replacedByNumber: string }

/**
 * S18-T05: one link in every state a client can meet (board 231), on copies of the world's issued quotation so the
 * world's own link stays active: expired (its expiry in the past), regenerated (a newer link exists), withdrawn,
 * replaced (an R1 whose revision is the world's document, which has an active link) and generating (a document
 * whose version has no stored file yet).
 */
export async function buildLinkStates(input: {
  documentId: string
  ownerId: string
  tag: string
}): Promise<LinkStatePaths> {
  const links = await import('../../src/server/documents/links')
  const by = { kind: 'user' as const, id: input.ownerId }
  const main = await opsDb.document.findUniqueOrThrow({
    where: { id: input.documentId },
    select: {
      number: true,
      subjectType: true,
      subjectId: true,
      enquiryId: true,
      companyId: true,
      versions: {
        orderBy: { version: 'desc' },
        take: 1,
        select: { dataSnapshot: true, fileId: true },
      },
    },
  })
  const v = main.versions[0]!
  async function copy(suffix: string, withFile: boolean): Promise<string> {
    const d = await opsDb.document.create({
      data: {
        kind: 'quotation',
        direction: 'produced',
        number: `${main.number}-${suffix}`,
        status: 'sent',
        subjectType: main.subjectType,
        subjectId: main.subjectId,
        enquiryId: main.enquiryId,
        companyId: main.companyId,
        currentVersion: 1,
        versions: {
          create: {
            version: 1,
            fileId: withFile ? v.fileId : null,
            dataSnapshot: v.dataSnapshot ?? {},
            createdByKind: 'system',
          },
        },
      },
      select: { id: true },
    })
    return d.id
  }
  const path = (url: string) => new URL(url).pathname
  const a = await copy(`X${input.tag}`, true)
  const expired = await links.createShareLink({
    kind: 'quotation',
    documentId: a,
    by,
    now: new Date(Date.now() - 400 * 86_400_000),
  })
  const regenerated = await links.createShareLink({ kind: 'quotation', documentId: a, by })
  await links.regenerateLink(regenerated.id, by)
  const withdrawn = await links.createShareLink({ kind: 'quotation', documentId: a, by })
  await links.withdrawLink(withdrawn.id, 'quotation undone', by)
  const r1 = await copy(`R1${input.tag}`, true)
  const replaced = await links.createShareLink({ kind: 'quotation', documentId: r1, by })
  await opsDb.$transaction((tx) => links.markReplaced(tx, r1, input.documentId, by))
  const g = await copy(`G${input.tag}`, false)
  const generating = await links.createShareLink({ kind: 'quotation', documentId: g, by })
  return {
    expired: { path: path(expired.url), linkId: expired.id },
    regenerated: { path: path(regenerated.url), linkId: regenerated.id },
    withdrawn: { path: path(withdrawn.url), linkId: withdrawn.id },
    replaced: { path: path(replaced.url), linkId: replaced.id },
    generating: { path: path(generating.url), linkId: generating.id },
    replacedByNumber: main.number!,
  }
}
