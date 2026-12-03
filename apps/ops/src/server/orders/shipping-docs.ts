import 'server-only'
import {
  buildDocumentChecklist,
  buildSupplierDenyList,
  buildDn,
  buildPl,
  certificatePolicy,
  checklistProgress,
  type ChecklistKind,
  type ClientSafeOrderDoc,
  type ShippingDocInput,
} from '@indus/ops-core'
import { opsDb, type $Enums, type Prisma } from '@indus/ops-db'
import { PDFDocument } from 'pdf-lib'
import { SafeError } from '../../lib/safe-message'
import { TX_OPTIONS } from '../../lib/tx-options'
import { requestAction } from '../assistant/request'
import { setActor, writeTracked } from '../assistant/write-tracked'
import { issueVersion } from '../documents/issue'
import { pdfPageCount, sha256OfBytes } from '../documents/hash'
import { documentKey } from '../documents/keys'
import { toClientSafeShippingDoc } from '../documents/mappers'
import { changeDocumentStatus } from '../documents/status'
import { attachmentContentOfStored } from '../identity/extract-file-meta'
import { enquiryDenyList, scanClientBound } from '../identity/client-bound'
import { allocate, peek } from '../numbering/allocate'
import { getSettings } from '../settings/get'
import { OPS_BUCKETS } from '../storage/buckets'
import { getStorage } from '../storage/storage'
import { orderTerms } from './documents'

/**
 * Board 44 · shipping documents (S26-T01). The checklist (ops-core buildDocumentChecklist) is synced into
 * shipping_doc_requirement rows, one per (order, shipment, kind, issuer, PO); received documents are linked as they
 * arrive. A missing supplier or freight document is requested by `request_shipping_document` (Draft and ask). The
 * packing list is generated per shipment (one base number per order, -01/-02 on a split). The client pack merges the
 * Indus documents and the required certificates into one PDF after the reverse identifier check on every file's
 * text, name and metadata and the certificate policy; any finding blocks it.
 *
 * (decision) "Download all" (a zip of every checklist document) is not built: the zip library is not a runtime
 * dependency of the app yet, and adding one is a deliberate change of its own.
 */
type Actor = { id: string; role: 'owner' | 'helper' }
const SENT_OR_ISSUED: $Enums.DocumentStatus[] = ['approved', 'sent']
const CERT_KINDS = [
  'mill_test_certificate',
  'certificate_of_origin',
  'test_report',
  'certificate_of_conformity',
] as const

/** Bring the order's requirement rows in line with the checklist and link the documents that have arrived. */
export async function syncChecklist(orderId: string): Promise<number> {
  const o = await opsDb.order.findUniqueOrThrow({
    where: { id: orderId },
    select: {
      incoterm: true,
      vatAmount: true,
      shipments: {
        where: { status: { not: 'cancelled' } },
        orderBy: { seq: 'asc' },
        select: { id: true, label: true, mode: true },
      },
      supplierPos: {
        where: { status: { notIn: ['draft', 'awaiting_approval', 'cancelled'] } },
        select: {
          id: true,
          lines: {
            select: {
              orderLine: {
                select: { shipmentLines: { select: { shipment: { select: { label: true } } } } },
              },
            },
          },
        },
      },
      clientInvoices: { where: { kind: 'tax_invoice' }, select: { vatTreatment: true } },
    },
  })
  const terms = await orderTerms(orderId)
  const reqs = buildDocumentChecklist({
    clientPoDocumentClause:
      terms.find((t) => /document/i.test(t.category) && t.source === 'order')?.text ?? null,
    presetDocumentsClauses: terms
      .filter((t) => /document|certif/i.test(`${t.category} ${t.label}`))
      .map((t) => t.text),
    shipments: o.shipments.map((s) => ({ label: s.label, mode: s.mode })),
    supplierPos: o.supplierPos.map((p) => ({
      id: p.id,
      shipmentLabels: [
        ...new Set(p.lines.flatMap((l) => l.orderLine.shipmentLines.map((x) => x.shipment.label))),
      ],
    })),
    incoterm: o.incoterm,
    vatTreatment:
      (o.clientInvoices[0]?.vatTreatment as 'standard' | 'zero_rated' | 'mixed' | null) ??
      (o.vatAmount.isZero() ? 'zero_rated' : 'standard'),
  })
  const shipmentId = (label: string | null) =>
    label ? (o.shipments.find((s) => s.label === label)?.id ?? null) : (o.shipments[0]?.id ?? null)
  const received = await opsDb.document.findMany({
    where: {
      direction: 'received',
      status: 'received',
      OR: [
        { orderId },
        { subjectType: 'supplier_po', subjectId: { in: o.supplierPos.map((p) => p.id) } },
      ],
    },
    select: { id: true, kind: true, subjectType: true, subjectId: true },
  })
  await opsDb.$transaction(async (tx) => {
    const existing = await tx.shippingDocRequirement.findMany({ where: { orderId } })
    for (const r of reqs) {
      const sid = shipmentId(r.shipmentLabel)
      const row = existing.find(
        (e) =>
          e.documentKind === r.documentKind &&
          e.issuer === r.issuer &&
          (e.shipmentId ?? null) === sid &&
          (e.supplierPoId ?? null) === r.supplierPoId
      )
      if (row) {
        if (row.status !== 'not_applicable')
          await tx.shippingDocRequirement.update({
            where: { id: row.id },
            data: { clientRequired: r.clientRequired, sourceClause: r.sourceClause },
          })
      } else
        await tx.shippingDocRequirement.create({
          data: {
            orderId,
            shipmentId: sid,
            supplierPoId: r.supplierPoId,
            documentKind: r.documentKind,
            issuer: r.issuer,
            requiredCount: r.requiredCount,
            clientRequired: r.clientRequired,
            sourceClause: r.sourceClause,
          },
        })
    }
    // Link what has arrived, on every row (a person may have added one the checklist did not plan).
    for (const row of await tx.shippingDocRequirement.findMany({
      where: {
        orderId,
        issuer: { in: ['supplier', 'freight'] },
        status: { in: ['awaited', 'requested', 'received'] },
      },
    })) {
      const linked = received
        .filter(
          (d) =>
            d.kind === row.documentKind &&
            (!row.supplierPoId ||
              (d.subjectType === 'supplier_po' && d.subjectId === row.supplierPoId))
        )
        .map((d) => d.id)
      if (linked.length && linked.join() !== row.documentIds.join())
        await tx.shippingDocRequirement.update({
          where: { id: row.id },
          data: { documentIds: linked, receivedCount: linked.length, status: 'received' },
        })
    }
  }, TX_OPTIONS)
  return reqs.length
}

export interface DocRow {
  id: string
  kind: ChecklistKind
  issuer: 'supplier' | 'freight' | 'indus' | 'client'
  from: string
  against: string
  status: string
  documentIds: string[]
  requestedAt: string | null
}
export interface DocumentsView {
  ref: string
  orderId: string
  progress: { ready: number; total: number }
  rows: DocRow[]
  shipments: Array<{ id: string; label: string }>
  packingLists: Array<{ id: string; number: string | null; shipmentId: string | null }>
  pack: { id: string; number: string | null } | null
  policy: string
}

export async function documentsView(ref: string): Promise<DocumentsView | null> {
  const o = await opsDb.order.findUnique({ where: { ref }, select: { id: true, ref: true } })
  if (!o) return null
  await syncChecklist(o.id)
  const [reqs, ships, pos, docs, [pack]] = await Promise.all([
    opsDb.shippingDocRequirement.findMany({
      where: { orderId: o.id },
      orderBy: [{ issuer: 'asc' }, { documentKind: 'asc' }],
    }),
    opsDb.shipment.findMany({
      where: { orderId: o.id, status: { not: 'cancelled' } },
      orderBy: { seq: 'asc' },
      select: { id: true, label: true },
    }),
    opsDb.supplierPo.findMany({
      where: { orderId: o.id },
      select: { id: true, number: true, supplier: { select: { name: true } } },
    }),
    opsDb.document.findMany({
      where: { orderId: o.id, kind: 'packing_list', status: { in: SENT_OR_ISSUED } },
      orderBy: { createdAt: 'asc' },
      select: { id: true, number: true, subjectId: true },
    }),
    getSettings(['documents.client_pack'] as const),
  ])
  const packDoc = await opsDb.document.findFirst({
    where: { orderId: o.id, kind: 'client_document_pack', status: { in: SENT_OR_ISSUED } },
    orderBy: { createdAt: 'desc' },
    select: { id: true, number: true },
  })
  const ship = (id: string | null) => ships.find((s) => s.id === id)?.label ?? null
  return {
    ref: o.ref,
    orderId: o.id,
    progress: checklistProgress(reqs),
    rows: reqs.map((r) => {
      const po = pos.find((p) => p.id === r.supplierPoId)
      return {
        id: r.id,
        kind: r.documentKind as ChecklistKind,
        issuer: r.issuer,
        from:
          r.issuer === 'supplier'
            ? (po?.supplier.name.split(/\s+/)[0] ?? 'Supplier')
            : r.issuer === 'freight'
              ? 'Forwarder'
              : 'Indus',
        against:
          [
            po?.number,
            ship(r.shipmentId) && ships.length > 1 ? `Shipment ${ship(r.shipmentId)}` : null,
          ]
            .filter(Boolean)
            .join(' · ') || 'Order',
        status: r.status,
        documentIds: r.documentIds,
        requestedAt: r.requestedAt?.toISOString() ?? null,
      }
    }),
    shipments: ships,
    packingLists: docs.map((d) => ({ id: d.id, number: d.number, shipmentId: d.subjectId })),
    pack: packDoc,
    policy:
      pack.certificateMakerNames === 'allow_maker'
        ? 'A maker’s own certificate may carry the maker’s name; a distributor’s letterhead blocks the pack.'
        : 'Any third-party letterhead on a certificate blocks the pack.',
  }
}

/** A missing supplier or forwarder document: request_shipping_document drafts the request (Draft and ask). */
export async function requestMissingDocument(by: Actor, requirementId: string): Promise<void> {
  const r = await opsDb.shippingDocRequirement.findUnique({
    where: { id: requirementId },
    select: { orderId: true, issuer: true, status: true, order: { select: { enquiryId: true } } },
  })
  if (!r) throw new SafeError('That document was not found.')
  if (r.issuer === 'indus') throw new SafeError('Indus issues this one: generate it.')
  if (!['awaited', 'requested'].includes(r.status))
    throw new SafeError('This document is not missing.')
  await requestAction({
    actionKey: 'request_shipping_document',
    subjectType: 'order',
    subjectId: r.orderId,
    enquiryId: r.order.enquiryId,
    trigger: 'person',
    origin: 'live',
    sourceVersion: `doc:${requirementId}:${Date.now()}`,
    requestedById: by.id,
  })
}

/** Mark a requirement not applicable (a person's call), or bring it back. */
export async function setRequirementNotApplicable(
  by: Actor,
  requirementId: string,
  on: boolean
): Promise<void> {
  await opsDb.$transaction(async (tx) => {
    await setActor(tx, { kind: 'user', id: by.id })
    const r = await tx.shippingDocRequirement.findUnique({
      where: { id: requirementId },
      select: { status: true, orderId: true, order: { select: { enquiryId: true } } },
    })
    if (!r) throw new SafeError('That document was not found.')
    const to: $Enums.ShippingDocStatus = on ? 'not_applicable' : 'awaited'
    await writeTracked(
      tx,
      {
        actor: { kind: 'user', id: by.id },
        enquiryId: r.order.enquiryId,
        subjectType: 'order',
        subjectId: r.orderId,
        changes: [{ field: 'document_requirement', before: r.status, after: to, kind: 'other' }],
      },
      (t) => t.shippingDocRequirement.update({ where: { id: requirementId }, data: { status: to } })
    )
  }, TX_OPTIONS)
}

/** The packing list of one shipment: one base number per order (allocated once), -01/-02 on a split. */
export async function generatePackingList(
  by: Actor,
  orderRef: string,
  shipmentId: string
): Promise<string> {
  return generateShippingDoc(by, orderRef, shipmentId, 'pl')
}

/** A packing list or delivery note of one shipment (S26-T01, T02), numbered from the order's one base per kind. */
export async function generateShippingDoc(
  by: Actor,
  orderRef: string,
  shipmentId: string,
  kind: 'pl' | 'dn'
): Promise<string> {
  const recordKind = kind === 'pl' ? ('packing_list' as const) : ('delivery_note' as const)
  const o = await opsDb.order.findUnique({
    where: { ref: orderRef },
    select: { id: true, enquiryId: true, clientId: true, currency: true },
  })
  if (!o) throw new SafeError('That order was not found.')
  const s = await opsDb.shipment.findFirst({
    where: { id: shipmentId, orderId: o.id },
    select: { id: true, label: true },
  })
  if (!s) throw new SafeError('That shipment is not on this order.')
  const already = await opsDb.document.findFirst({
    where: {
      orderId: o.id,
      kind: recordKind,
      subjectType: 'shipment',
      subjectId: s.id,
      status: { in: SENT_OR_ISSUED },
    },
    select: { id: true },
  })
  if (already)
    throw new SafeError(
      `This shipment already has its ${kind === 'pl' ? 'packing list' : 'delivery note'}.`
    )
  const prior = await opsDb.document.findFirst({
    where: { orderId: o.id, kind: recordKind, number: { not: null } },
    orderBy: { createdAt: 'asc' },
    select: { number: true },
  })
  const base = prior?.number?.replace(/-\d{2}$/, '') ?? null
  const { documentId, number } = await opsDb.$transaction(async (tx) => {
    await setActor(tx, { kind: 'user', id: by.id })
    const n = base ?? (await allocate(tx, recordKind, '', { type: 'order', id: o.id })).formatted
    const doc = await tx.document.create({
      data: {
        kind: recordKind,
        direction: 'produced',
        number: `${n}#${s.label}`,
        status: 'draft',
        subjectType: 'shipment',
        subjectId: s.id,
        orderId: o.id,
        enquiryId: o.enquiryId,
        companyId: o.clientId,
      },
      select: { id: true },
    })
    return { documentId: doc.id, number: n }
  }, TX_OPTIONS)
  const safe = (await toClientSafeShippingDoc(kind, o.id, s.id, {
    number,
  })) as ClientSafeOrderDoc<ShippingDocInput>
  const data = (kind === 'pl' ? buildPl : buildDn)(safe, {
    signer: { name: 'Logistics', role: 'Logistics' },
    terms: [],
    bank: null,
  } as unknown as Parameters<typeof buildPl>[1])
  await issueVersion(
    documentId,
    {
      kind,
      data,
      number: data.no ?? number,
      orderId: o.id,
      enquiryId: o.enquiryId,
      companyId: o.clientId,
      currency: o.currency,
      actor: { kind: 'user', id: by.id },
    },
    {
      inTransaction: async (tx, id) => {
        await tx.document.update({ where: { id }, data: { number: data.no ?? number } })
        await tx.shippingDocRequirement.updateMany({
          where: {
            orderId: o.id,
            documentKind: recordKind,
            issuer: 'indus',
            OR: [{ shipmentId: s.id }, { shipmentId: null }],
          },
          data: { status: 'generated', documentIds: [id], receivedCount: 1 },
        })
      },
    }
  )
  return documentId
}

export interface PackFinding {
  file: string
  finding: string
}

/**
 * The client pack: the Indus documents (packing lists, delivery notes, tax invoices issued) and the required
 * certificates received, each checked — the reverse identifier scan on its text, file name and PDF metadata, and the
 * certificate policy — then merged into one PDF with its metadata set to Indus values and stored as an approved
 * client_document_pack. Any finding blocks; the Owner may override a certificate finding with a reason.
 */
export async function buildClientPack(
  by: Actor,
  i: { orderRef: string; overrideReason: string | null }
): Promise<{ documentId: string } | { blocked: PackFinding[] }> {
  const o = await opsDb.order.findUnique({
    where: { ref: i.orderRef },
    select: {
      id: true,
      enquiryId: true,
      clientId: true,
      supplierPos: {
        select: {
          number: true,
          supplier: { select: { name: true, aliases: true, domains: true } },
        },
      },
    },
  })
  if (!o) throw new SafeError('That order was not found.')
  if (i.overrideReason && by.role !== 'owner')
    throw new SafeError('Only Krishan overrides a certificate finding.')
  const reqs = await opsDb.shippingDocRequirement.findMany({
    where: {
      orderId: o.id,
      status: { in: ['received', 'generated'] },
      documentKind: { in: ['packing_list', 'delivery_note', 'tax_invoice', ...CERT_KINDS] },
    },
    select: { documentIds: true, documentKind: true, issuer: true },
  })
  const ids = [...new Set(reqs.flatMap((r) => r.documentIds))]
  if (!ids.length) throw new SafeError('Nothing to pack yet: generate the packing list first.')
  const docs = await opsDb.document.findMany({
    where: { id: { in: ids } },
    select: {
      id: true,
      kind: true,
      number: true,
      extractedFields: true,
      versions: {
        orderBy: { version: 'desc' },
        take: 1,
        select: {
          file: {
            select: { bucket: true, path: true, filename: true, mimeType: true, sha256: true },
          },
        },
      },
    },
  })
  const [enquiryDeny, [policy]] = await Promise.all([
    enquiryDenyList(o.enquiryId),
    getSettings(['documents.client_pack'] as const),
  ])
  // The order's own suppliers and PO numbers too: a supplier chosen outside the enquiry's RFQs is still a supplier.
  const deny = [
    ...enquiryDeny,
    ...buildSupplierDenyList(
      o.supplierPos.map((p) => ({
        name: p.supplier.name,
        aliases: p.supplier.aliases,
        domains: p.supplier.domains,
        emails: [],
      }))
    ),
    ...o.supplierPos.flatMap((p) =>
      p.number ? [{ term: p.number.toLowerCase(), kind: 'supplier PO number' }] : []
    ),
  ]
  const findings: PackFinding[] = []
  const pdfs: Uint8Array[] = []
  const storage = getStorage()
  for (const d of docs) {
    const f = d.versions[0]?.file
    if (!f || f.mimeType !== 'application/pdf') {
      findings.push({ file: d.number ?? d.kind, finding: 'No PDF on file' })
      continue
    }
    const content = await attachmentContentOfStored(f)
    const text = [content.fileName, content.text, ...Object.values(content.pdfMeta ?? {})].join(
      '\n'
    )
    const scan = scanClientBound(text, deny)
    for (const h of [...scan.identity, ...scan.money.filter((m) => m.kind === 'margin')])
      findings.push({ file: f.filename, finding: `${h.kind}: “${h.term}”` })
    if ((CERT_KINDS as readonly string[]).includes(d.kind)) {
      const facts = (d.extractedFields ?? {}) as { issuer?: string | null; maker?: string | null }
      for (const supplier of o.supplierPos.map((p) => p.supplier.name)) {
        const v = certificatePolicy({
          setting: policy.certificateMakerNames,
          issuerAsWritten: facts.issuer ?? null,
          makerBrand: facts.maker ?? null,
          supplierCompany: supplier,
        })
        if (v !== 'ok' && !i.overrideReason)
          findings.push({
            file: f.filename,
            finding:
              v === 'blocked_supplier_letterhead'
                ? 'On the supplier’s letterhead: ask for the maker’s certificate'
                : 'On a third party’s letterhead',
          })
      }
    }
    const stream = await storage.openRead(
      f.bucket as Parameters<typeof storage.openRead>[0],
      f.path
    )
    if (stream) pdfs.push(new Uint8Array(await new Response(stream).arrayBuffer()))
  }
  const identity = findings.filter((x) => !/letterhead/.test(x.finding))
  if (identity.length || (findings.length && !i.overrideReason)) return { blocked: findings }

  const merged = await PDFDocument.create()
  for (const bytes of pdfs) {
    const src = await PDFDocument.load(bytes, { ignoreEncryption: true })
    for (const p of await merged.copyPages(src, src.getPageIndices())) merged.addPage(p)
  }
  merged.setTitle('Client document pack')
  merged.setAuthor('Indus Hydraulic Power Trading LLC')
  merged.setProducer('Indus Operations')
  merged.setCreator('Indus Operations')
  merged.setSubject('')
  merged.setKeywords([])
  const out = await merged.save()
  const sha256 = sha256OfBytes(out)
  const now = new Date()
  const number = `${i.orderRef}-PACK`
  const key = documentKey({
    kind: 'client_document_pack',
    issuedAt: now,
    number,
    revision: 1,
    sha256,
  })
  const { existed } = await storage.upload(OPS_BUCKETS.documents, key, out, 'application/pdf')
  return opsDb.$transaction(async (tx) => {
    await setActor(tx, { kind: 'user', id: by.id })
    const file = existed
      ? await tx.storedFile.findFirstOrThrow({
          where: { bucket: OPS_BUCKETS.documents, path: key },
          select: { id: true },
        })
      : await tx.storedFile.create({
          data: {
            bucket: OPS_BUCKETS.documents,
            path: key,
            filename: `${number}.pdf`,
            mimeType: 'application/pdf',
            sizeBytes: out.length,
            sha256,
            pageCount: pdfPageCount(out),
            source: 'generated',
            uploadedById: by.id,
          },
          select: { id: true },
        })
    const doc = await tx.document.create({
      data: {
        kind: 'client_document_pack',
        direction: 'produced',
        status: 'draft',
        orderId: o.id,
        enquiryId: o.enquiryId,
        companyId: o.clientId,
        subjectType: 'order',
        subjectId: o.id,
      },
      select: { id: true },
    })
    await tx.documentVersion.create({
      data: {
        documentId: doc.id,
        version: 1,
        fileId: file.id,
        dataSnapshot: { files: docs.map((d) => d.number) } as Prisma.InputJsonValue,
        sha256,
        renderedAt: now,
        createdByKind: 'user',
        createdById: by.id,
      },
    })
    await changeDocumentStatus(tx, { documentId: doc.id, to: 'approved', data: { issuedAt: now } })
    await tx.shippingDocRequirement.updateMany({
      where: { orderId: o.id, documentKind: 'client_document_pack' },
      data: { status: 'generated', documentIds: [doc.id], receivedCount: 1 },
    })
    await writeTracked(
      tx,
      {
        actor: { kind: 'user', id: by.id },
        enquiryId: o.enquiryId,
        subjectType: 'order',
        subjectId: o.id,
        changes: [
          { field: 'client_pack', before: null, after: `${docs.length} files`, kind: 'other' },
        ],
        note: i.overrideReason
          ? `Client pack built; certificate finding overridden: ${i.overrideReason}`
          : 'Client pack built',
      },
      async () => undefined
    )
    return { documentId: doc.id }
  }, TX_OPTIONS)
}

/** #30 (ops.shipping.checklist): requirements still missing on orders in freight or shipped, past their date. */
export async function overdueRequirements(now = new Date(), limit = 200) {
  const rows = await opsDb.shippingDocRequirement.findMany({
    where: {
      status: { in: ['awaited', 'requested'] },
      issuer: { in: ['supplier', 'freight', 'indus'] },
      order: { stage: { in: ['freight', 'shipped'] } },
    },
    take: limit,
    select: {
      id: true,
      documentKind: true,
      issuer: true,
      orderId: true,
      order: { select: { ref: true, enquiryId: true } },
      shipment: { select: { plannedCollectAt: true, eta: true } },
    },
  })
  const today = now.toISOString().slice(0, 10)
  return rows.filter((r) => {
    const due = r.issuer === 'freight' ? r.shipment?.eta : r.shipment?.plannedCollectAt
    return !due || due.toISOString().slice(0, 10) <= today
  })
}

export { peek as peekNumber }

/**
 * #30 document checklist reminders (Do quietly; never emails anyone): one Today task per overdue requirement and day —
 * supplier and freight documents to the Helper, Indus-issued ones to the Owner.
 */
export async function raiseChecklistReminders(now = new Date()): Promise<number> {
  const rows = await overdueRequirements(now)
  if (!rows.length) return 0
  const users = await opsDb.user.findMany({
    where: { status: 'active', role: { in: ['owner', 'helper'] } },
    orderBy: { createdAt: 'asc' },
    select: { id: true, role: true },
  })
  const owner = users.find((u) => u.role === 'owner')?.id ?? null
  const helper = users.find((u) => u.role === 'helper')?.id ?? owner
  const day = now.toISOString().slice(0, 10)
  let n = 0
  for (const r of rows) {
    const title = `${r.documentKind.replace(/_/g, ' ')} missing on ${r.order.ref}`
    const exists = await opsDb.task.count({
      where: {
        subjectType: 'order',
        subjectId: r.orderId,
        title,
        notes: { contains: `[${r.id}:${day}]` },
      },
    })
    if (exists) continue
    await opsDb.task.create({
      data: {
        title,
        kind: 'general',
        source: 'assistant',
        dueAt: now,
        assigneeId: r.issuer === 'indus' ? owner : helper,
        enquiryId: r.order.enquiryId,
        subjectType: 'order',
        subjectId: r.orderId,
        notes: `Documents tab: request it, or mark it not applicable. [${r.id}:${day}]`,
      },
    })
    n++
  }
  return n
}
