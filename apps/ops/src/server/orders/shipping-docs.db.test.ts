import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { opsDb, Prisma, PrismaClient } from '@indus/ops-db'
import { PDFDocument } from 'pdf-lib'
import { localDatabaseUrl, memoryStorage } from '../mail-send/testing/fixture'

/**
 * Board 44 on the local database (S26-T01): the checklist is synced into requirement rows (a zero-rated export adds
 * the exit certificate; a received supplier certificate is linked); an Indus document is generated, not requested;
 * the client pack is blocked when a file's PDF metadata names the supplier.
 */
const DB_URL = localDatabaseUrl()
const SUPER = 'postgresql://postgres:postgres@localhost:54329/ops_s04'
const objects = new Map<string, Uint8Array>()
vi.mock('@sentry/nextjs', () => ({ captureException: () => undefined, withScope: () => undefined }))
vi.mock('next/cache', () => ({
  unstable_cache: (fn: () => unknown) => fn,
  revalidateTag: () => undefined,
  revalidatePath: () => undefined,
}))
vi.mock('../../inngest/emit', () => ({
  emitEventOrThrow: async () => undefined,
  emitEvent: async () => true,
}))
vi.mock('../assistant/request', () => ({ requestAction: async () => 'id' }))

const storage = await import('../storage/storage')
const docs = await import('./shipping-docs')

describe.skipIf(!DB_URL)('shipping documents · local database', () => {
  const su = new PrismaClient({ datasourceUrl: SUPER })
  const stamp = String(Date.now()).slice(-6)
  const ids = {
    enquiry: '',
    order: '',
    po: '',
    cert: '',
    file: '',
    ref: `SO-2${stamp}`,
    supplierName: '',
  }
  let owner = { id: '', role: 'owner' as const }

  beforeAll(async () => {
    storage.setStorageForTests(memoryStorage(objects))
    const o = await opsDb.user.findFirstOrThrow({ where: { role: 'owner', status: 'active' } })
    owner = { id: o.id, role: 'owner' }
    const client = await opsDb.company.findFirstOrThrow({
      where: { isClient: true },
      select: { id: true },
    })
    const supplier = await opsDb.company.findFirstOrThrow({
      where: { isClient: false, isForwarder: false, name: { not: '' } },
      select: { id: true, name: true },
    })
    ids.supplierName = supplier.name
    ids.enquiry = (
      await opsDb.enquiry.create({
        data: {
          ref: `ENQ-2098-5${stamp}`,
          title: 'Documents fixture',
          clientId: client.id,
          receivedVia: 'email',
          receivedAt: new Date(),
          stage: 'won',
        },
        select: { id: true },
      })
    ).id
    ids.order = (
      await opsDb.order.create({
        data: {
          ref: ids.ref,
          enquiryId: ids.enquiry,
          clientId: client.id,
          clientPoNumber: 'PO-DOCS',
          currency: 'USD',
          orderValue: new Prisma.Decimal(5000),
          total: new Prisma.Decimal(5000),
          stage: 'freight',
          incoterm: 'DAP',
        },
        select: { id: true },
      })
    ).id
    ids.po = (
      await opsDb.supplierPo.create({
        data: {
          orderId: ids.order,
          supplierId: supplier.id,
          number: `INDUS/PO6${stamp}`,
          status: 'inspected',
          currency: 'EUR',
          total: new Prisma.Decimal(3000),
          holdUntilClientAdvance: false,
        },
        select: { id: true },
      })
    ).id
    await opsDb.shipment.create({
      data: { orderId: ids.order, label: 'A', seq: 1, mode: 'air_consolidation', status: 'booked' },
    })
    // A received certificate whose PDF metadata names the supplier.
    const pdf = await PDFDocument.create()
    pdf.addPage([200, 200])
    pdf.setAuthor(supplier.name)
    const bytes = await pdf.save()
    const key = `test/${stamp}/mtc.pdf`
    objects.set(`ops-documents/${key}`, bytes)
    await storage.getStorage().upload('ops-documents' as never, key, bytes, 'application/pdf')
    ids.file = (
      await su.storedFile.create({
        data: {
          bucket: 'ops-documents',
          path: key,
          filename: 'mtc.pdf',
          mimeType: 'application/pdf',
          sizeBytes: bytes.length,
          sha256: 'a'.repeat(64),
          source: 'upload',
        },
        select: { id: true },
      })
    ).id
    ids.cert = (
      await su.document.create({
        data: {
          kind: 'mill_test_certificate',
          direction: 'received',
          status: 'received',
          orderId: ids.order,
          subjectType: 'supplier_po',
          subjectId: ids.po,
        },
        select: { id: true },
      })
    ).id
    await su.documentVersion.create({
      data: {
        documentId: ids.cert,
        version: 1,
        fileId: ids.file,
        sha256: 'a'.repeat(64),
        renderedAt: new Date(),
        createdByKind: 'system',
      },
    })
  })

  afterAll(async () => {
    storage.setStorageForTests(null)
    await su.$transaction(async (t) => {
      await t.$executeRawUnsafe(`SET LOCAL session_replication_role = replica`)
      await t.$executeRawUnsafe(
        `DELETE FROM ops.shipping_doc_requirement WHERE "orderId" = $1::uuid`,
        ids.order
      )
      await t.$executeRawUnsafe(
        `DELETE FROM ops.document_version WHERE "documentId" IN (SELECT id FROM ops.document WHERE "orderId" = $1::uuid)`,
        ids.order
      )
      await t.$executeRawUnsafe(`DELETE FROM ops.document WHERE "orderId" = $1::uuid`, ids.order)
      await t.$executeRawUnsafe(`DELETE FROM ops.stored_file WHERE id = $1::uuid`, ids.file)
      await t.$executeRawUnsafe(`DELETE FROM ops.shipment WHERE "orderId" = $1::uuid`, ids.order)
      await t.$executeRawUnsafe(`DELETE FROM ops.supplier_po WHERE id = $1::uuid`, ids.po)
      await t.$executeRawUnsafe(`DELETE FROM ops."order" WHERE id = $1::uuid`, ids.order)
      await t.$executeRawUnsafe(
        `DELETE FROM ops.activity_event WHERE "enquiryId" = $1::uuid`,
        ids.enquiry
      )
      await t.$executeRawUnsafe(`DELETE FROM ops.enquiry WHERE id = $1::uuid`, ids.enquiry)
    })
    await su.$disconnect()
    await opsDb.$disconnect()
  })

  it('syncs the checklist (zero-rated adds the exit certificate) and links the received certificate', async () => {
    await docs.syncChecklist(ids.order)
    await su.shippingDocRequirement.create({
      data: {
        orderId: ids.order,
        documentKind: 'mill_test_certificate',
        issuer: 'supplier',
        supplierPoId: ids.po,
        status: 'awaited',
      },
    })
    await docs.syncChecklist(ids.order)
    const v = (await docs.documentsView(ids.ref))!
    const kinds = v.rows.map((r) => `${r.issuer}:${r.kind}`)
    expect(kinds).toEqual(
      expect.arrayContaining([
        'supplier:supplier_invoice',
        'freight:air_waybill',
        'freight:insurance_certificate',
        'freight:exit_certificate',
        'indus:packing_list',
        'indus:client_document_pack',
      ])
    )
    expect(v.rows.find((r) => r.kind === 'mill_test_certificate')).toMatchObject({
      status: 'received',
      documentIds: [ids.cert],
    })
    expect(v.progress.total).toBe(v.rows.length)
    const indus = v.rows.find((r) => r.kind === 'packing_list')!
    await expect(docs.requestMissingDocument(owner, indus.id)).rejects.toThrow(
      /Indus issues this one/
    )
    const before = v.rows.length
    await docs.syncChecklist(ids.order)
    expect((await docs.documentsView(ids.ref))!.rows).toHaveLength(before)
  })

  it('the client pack is blocked when a file’s metadata names the supplier', async () => {
    const r = await docs.buildClientPack(owner, { orderRef: ids.ref, overrideReason: null })
    expect('blocked' in r && r.blocked.length).toBeTruthy()
    if ('blocked' in r) expect(r.blocked[0]!.file).toBe('mtc.pdf')
  })
})
