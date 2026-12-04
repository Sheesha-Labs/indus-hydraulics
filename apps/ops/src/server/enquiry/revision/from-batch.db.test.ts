import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { opsDb, Prisma, PrismaClient } from '@indus/ops-db'
import { localDatabaseUrl } from '../../mail-send/testing/fixture'

/**
 * A client revision read from an intake (board 17 "Apply as revision", the create-enquiry card's "Open revision
 * impact") on the local database: a line matched by part number takes the new quantity, a new part is added, and a
 * line the email does not mention is kept, never removed. Recording it gives R2 with no removal in the diff.
 */
const DB_URL = localDatabaseUrl()
const SUPER = 'postgresql://postgres:postgres@localhost:54329/ops_s04'
vi.mock('@sentry/nextjs', () => ({ captureException: () => undefined, withScope: () => undefined }))
vi.mock('next/cache', () => ({
  unstable_cache: (fn: () => unknown) => fn,
  revalidateTag: () => undefined,
  revalidatePath: () => undefined,
}))

const { revisedFromBatch, revisionNote } = await import('./from-batch')
const { recordClientRevisionTx, loadRevision } = await import('./service')

describe.skipIf(!DB_URL)('client revision from an intake · local database', () => {
  const su = new PrismaClient({ datasourceUrl: SUPER })
  const stamp = String(Date.now()).slice(-6)
  const ids = { enquiry: '', ref: `ENQ-2098-7${stamp}`, batch: '', lines: [] as string[] }
  let owner = ''

  beforeAll(async () => {
    owner = (await opsDb.user.findFirstOrThrow({ where: { role: 'owner', status: 'active' } })).id
    const client = await opsDb.company.findFirstOrThrow({ select: { id: true } })
    const e = await opsDb.enquiry.create({
      data: {
        ref: ids.ref,
        title: 'Intake revision fixture',
        clientId: client.id,
        receivedVia: 'email',
        receivedAt: new Date(),
        stage: 'quoted',
        lines: {
          create: [
            {
              no: 1,
              description: 'Ball valve 2 inch CL300',
              clientPartNo: 'BV-200-300',
              qty: new Prisma.Decimal(10),
              uom: 'EA',
              status: 'quoted',
            },
            {
              no: 2,
              description: 'Gate valve 4 inch CL600',
              clientPartNo: 'GV-400-600',
              qty: new Prisma.Decimal(4),
              uom: 'EA',
              status: 'quoted',
            },
          ],
        },
      },
      select: { id: true, lines: { orderBy: { no: 'asc' }, select: { id: true } } },
    })
    ids.enquiry = e.id
    ids.lines = e.lines.map((l) => l.id)
    await opsDb.quotation.create({
      data: {
        enquiryId: e.id,
        clientId: client.id,
        baseNumber: Number(`8${stamp}`),
        number: `INDUS/Q8${stamp}`,
        currency: 'USD',
        vatTreatment: 'export_zero_rated',
        status: 'sent',
        sentAt: new Date(),
      },
    })
    ids.batch = (
      await opsDb.intakeBatch.create({
        data: {
          source: 'paste',
          candidates: {
            create: [
              {
                ord: 1,
                description: 'Ball valve 2 inch CL300',
                partNo: 'BV-200-300',
                qty: new Prisma.Decimal(16),
                uom: 'EA',
              },
              {
                ord: 2,
                description: 'Blind flange 6 inch CL300',
                partNo: 'BF-600-300',
                qty: new Prisma.Decimal(3),
                uom: 'EA',
              },
              { ord: 3, description: 'Gasket set', partNo: 'GS-1', uom: 'EA' },
            ],
          },
        },
        select: { id: true },
      })
    ).id
  })

  afterAll(async () => {
    await su.$transaction(async (t) => {
      await t.$executeRawUnsafe(`SET LOCAL session_replication_role = replica`)
      await t.$executeRawUnsafe(`DELETE FROM ops.intake_batch WHERE id = $1::uuid`, ids.batch)
      for (const sql of [
        `DELETE FROM ops.quotation WHERE "enquiryId" = $1::uuid`,
        `DELETE FROM ops.enquiry_revision WHERE "enquiryId" = $1::uuid`,
        `DELETE FROM ops.enquiry_line WHERE "enquiryId" = $1::uuid`,
        `DELETE FROM ops.activity_event WHERE "enquiryId" = $1::uuid`,
        `DELETE FROM ops.enquiry WHERE id = $1::uuid`,
      ])
        await t.$executeRawUnsafe(sql, ids.enquiry)
    })
    await su.$disconnect()
    await opsDb.$disconnect()
  })

  it('matches by part number, adds the new part, keeps the unmentioned line', async () => {
    const r = await revisedFromBatch(opsDb, ids.batch, ids.enquiry)
    expect(r.kept).toBe(1)
    expect(r.noQty).toBe(1)
    expect(r.revised.map((l) => [l.clientPartNo, l.qty, l.lineId ?? null])).toEqual([
      ['BV-200-300', 16, null],
      ['BF-600-300', 3, null],
      ['GV-400-600', 4, ids.lines[1]],
    ])
    expect(revisionNote("the client's email", r.kept, r.noQty)).toBe(
      "Read from the client's email. 1 line the client did not mention is kept; record again to remove any. 1 line had no quantity and was left out."
    )
  })

  it('records R2: a quantity up, an addition, nothing removed', async () => {
    const r = await revisedFromBatch(opsDb, ids.batch, ids.enquiry)
    const { label } = await opsDb.$transaction((tx) =>
      recordClientRevisionTx(
        tx,
        { kind: 'user', id: owner },
        { enquiryId: ids.enquiry, revised: r.revised }
      )
    )
    expect(label).toBe('R2')
    const v = (await loadRevision(ids.ref, 'R2'))!
    expect(v.diff.counts.removed).toBe(0)
    expect(v.diff.counts.qty_up).toBe(1)
    expect(v.diff.counts.added).toBe(1)
    expect(v.diff.unsure).toEqual([])
  })
})
