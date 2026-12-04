import { createHash, randomBytes } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { opsDb, Prisma, PrismaClient } from '@indus/ops-db'
import { QUOTATION_HOUSE } from '@indus/ops-ui/fixtures/documents'
import { localDatabaseUrl, memoryStorage } from '../mail-send/testing/fixture'

/**
 * Board 201 on the local database (S28-T07): reissuing a sent OA writes a CANCELLED version on the old document
 * (its issued file untouched), supersedes it with the reason, drafts "<OA>-R1" pointing at it, moves its online link
 * to "replaced" and opens the reissue exception; the correction email goes from sales@; undo inside the window
 * restores everything; a tax invoice is refused in the service and by the database trigger.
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
vi.mock('../enquiry/client-thread', () => ({
  clientThread: async () => ({
    contact: { id: null, email: 'buyer@client.example', firstName: 'Sam' },
    mailbox: null,
    source: null,
  }),
}))

const storage = await import('../storage/storage')
const ri = await import('./cancel-reissue')

describe.skipIf(!DB_URL)('cancel and reissue · local database', () => {
  const su = new PrismaClient({ datasourceUrl: SUPER })
  const stamp = String(Date.now()).slice(-6)
  const ids = { enquiry: '', order: '', oa: '', tax: '', link: '', ref: `SO-2${stamp}` }
  const owner = { id: '', role: 'owner' as const }

  beforeAll(async () => {
    process.env.OPS_TOKEN_KEYS ??= JSON.stringify({ t1: Buffer.alloc(32, 7).toString('base64') })
    process.env.OPS_TOKEN_KEY_ACTIVE ??= 't1'
    storage.setStorageForTests(memoryStorage(objects))
    owner.id = (
      await opsDb.user.findFirstOrThrow({ where: { role: 'owner', status: 'active' } })
    ).id
    const client = await opsDb.company.findFirstOrThrow({
      where: { isClient: true },
      select: { id: true },
    })
    ids.enquiry = (
      await opsDb.enquiry.create({
        data: {
          ref: `ENQ-2091-2${stamp}`,
          title: 'Reissue fixture',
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
          clientPoNumber: `PO-CL-${stamp}`,
          currency: 'USD',
          orderValue: new Prisma.Decimal('68909.40'),
          total: new Prisma.Decimal('68909.40'),
          stage: 'production',
        },
        select: { id: true },
      })
    ).id
    const doc = (kind: 'order_acknowledgement' | 'tax_invoice', number: string) =>
      opsDb.document.create({
        data: {
          kind,
          direction: 'produced',
          number,
          orderId: ids.order,
          enquiryId: ids.enquiry,
          status: 'sent',
          sentAt: new Date(),
          versions: {
            create: [
              {
                version: 1,
                dataSnapshot: QUOTATION_HOUSE as unknown as Prisma.InputJsonValue,
                createdByKind: 'system',
              },
            ],
          },
        },
        select: { id: true },
      })
    ids.oa = (await doc('order_acknowledgement', `INDUS/OA2${stamp}`)).id
    ids.tax = (await doc('tax_invoice', `INDUS/INV2${stamp}`)).id
    const lid = randomBytes(16).toString('base64url')
    ids.link = (
      await opsDb.shareLink.create({
        data: {
          documentId: ids.oa,
          tokenHash: createHash('sha256').update(lid).digest('hex'),
          lid,
          pathPrefix: '/d',
          expiresAt: new Date(Date.now() + 30 * 86_400_000),
        },
        select: { id: true },
      })
    ).id
  })

  afterAll(async () => {
    storage.setStorageForTests(null)
    await su.$transaction(async (t) => {
      await t.$executeRawUnsafe(`SET LOCAL session_replication_role = replica`)
      await t.$executeRawUnsafe(`DELETE FROM ops.share_link WHERE id = $1::uuid`, ids.link)
      await t.$executeRawUnsafe(
        `DELETE FROM ops.order_exception WHERE "orderId" = $1::uuid`,
        ids.order
      )
      await t.$executeRawUnsafe(
        `UPDATE ops.document SET "supersedesId" = NULL WHERE "orderId" = $1::uuid`,
        ids.order
      )
      await t.$executeRawUnsafe(
        `DELETE FROM ops.stored_file WHERE id IN (SELECT "fileId" FROM ops.document_version v JOIN ops.document d ON d.id = v."documentId" WHERE d."orderId" = $1::uuid)`,
        ids.order
      )
      await t.$executeRawUnsafe(
        `DELETE FROM ops.document_version WHERE "documentId" IN (SELECT id FROM ops.document WHERE "orderId" = $1::uuid)`,
        ids.order
      )
      await t.$executeRawUnsafe(`DELETE FROM ops.document WHERE "orderId" = $1::uuid`, ids.order)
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

  it('refuses a tax invoice in the service and in the database', async () => {
    await expect(
      ri.cancelAndReissueDocument(owner, { documentId: ids.tax, reason: 'typo', note: null })
    ).rejects.toThrow('Tax invoices are corrected by a credit note and a new invoice')
    await expect(
      su.$executeRawUnsafe(
        `UPDATE ops.document SET status = 'cancelled' WHERE id = $1::uuid`,
        ids.tax
      )
    ).rejects.toThrow()
  })

  it('cancels with a watermarked version, drafts -R1, replaces the link; the email goes from sales@', async () => {
    const r = await ri.cancelAndReissueDocument(owner, {
      documentId: ids.oa,
      reason: 'wrong_address',
      note: 'Bill to the site office',
    })
    expect(r.number).toBe(`INDUS/OA2${stamp}-R1`)
    const old = await opsDb.document.findUniqueOrThrow({
      where: { id: ids.oa },
      select: {
        status: true,
        currentVersion: true,
        reissueReason: true,
        versions: { orderBy: { version: 'asc' }, select: { watermark: true, fileId: true } },
      },
    })
    expect(old).toMatchObject({
      status: 'superseded',
      currentVersion: 2,
      reissueReason: 'wrong_address',
    })
    expect(old.versions.map((x) => x.watermark)).toEqual([null, 'Cancelled'])
    expect(old.versions[1]!.fileId).toBeTruthy()
    const next = await opsDb.document.findUniqueOrThrow({
      where: { id: r.newDocumentId },
      select: { status: true, supersedesId: true, revision: true },
    })
    expect(next).toMatchObject({ status: 'draft', supersedesId: ids.oa, revision: 2 })
    expect(
      await opsDb.shareLink.findUniqueOrThrow({
        where: { id: ids.link },
        select: { status: true, replacedByDocumentId: true },
      })
    ).toEqual({ status: 'replaced', replacedByDocumentId: r.newDocumentId })
    await ri.draftCorrectionEmail(owner, r.exceptionId)
    const v = (await ri.reissueView(ids.ref))!
    expect(v.old).toMatchObject({ status: 'superseded', reason: 'Wrong address' })
    expect(v.undoUntil).toBeTruthy()
    const mail = v.emails[0]!
    expect(mail).toMatchObject({ mailbox: 'sales', purpose: 'correction' })
    expect(mail.body).toContain(`INDUS/OA2${stamp}-R1`)
    expect(mail.body).toContain('wrong address')
  })

  it('undo inside the window restores the original, voids the draft and brings the link back', async () => {
    const v = (await ri.reissueView(ids.ref))!
    await ri.undoReissue(owner, v.exceptionId!)
    const old = await opsDb.document.findUniqueOrThrow({
      where: { id: ids.oa },
      select: { status: true, currentVersion: true, reissueReason: true },
    })
    expect(old).toEqual({ status: 'sent', currentVersion: 1, reissueReason: null })
    expect(
      (
        await opsDb.document.findUniqueOrThrow({
          where: { id: v.next!.id },
          select: { status: true },
        })
      ).status
    ).toBe('void')
    expect(
      (
        await opsDb.shareLink.findUniqueOrThrow({
          where: { id: ids.link },
          select: { status: true },
        })
      ).status
    ).toBe('active')
    expect((await ri.reissueView(ids.ref))!.exceptionId).toBeNull()
  })
})
