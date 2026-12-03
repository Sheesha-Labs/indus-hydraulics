import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { opsDb, Prisma, PrismaClient } from '@indus/ops-db'
import { localDatabaseUrl } from '../server/mail-send/testing/fixture'

/**
 * Board 160 on the local database (S23-T04): an Operations quotation counts in Awaiting and the pipeline, an
 * imported one only in its decided view and under Imported; the probability says where it comes from; Export has
 * the same rows; /quotations/<slug> finds the enquiry.
 */
const DB_URL = localDatabaseUrl()
const SUPER = 'postgresql://postgres:postgres@localhost:54329/ops_s04'
vi.mock('@sentry/nextjs', () => ({ captureException: () => undefined, withScope: () => undefined }))
vi.mock('next/cache', () => ({ unstable_cache: (fn: () => unknown) => fn, revalidateTag: () => undefined }))

const { listQuotations, exportQuotationsCsv, quotationHref } = await import('./quotations')

describe.skipIf(!DB_URL)('quotations list · local database', () => {
  const su = new PrismaClient({ datasourceUrl: SUPER })
  const stamp = String(Date.now()).slice(-6)
  const ids = { enquiry: '', ref: `ENQ-2099-4${stamp}` }

  beforeAll(async () => {
    const client = await opsDb.company.findFirstOrThrow({ select: { id: true } })
    ids.enquiry = (
      await opsDb.enquiry.create({
        data: { ref: ids.ref, title: 'Quotations list fixture', clientId: client.id, receivedVia: 'email', receivedAt: new Date(), stage: 'quoted' },
        select: { id: true },
      })
    ).id
    const base = { enquiryId: ids.enquiry, clientId: client.id, currency: 'USD', vatTreatment: 'export_zero_rated' as const }
    await opsDb.quotation.create({
      data: { ...base, number: `INDUS/Q5${stamp}`, status: 'sent', sentAt: new Date(), total: new Prisma.Decimal(1000), clientStatus: 'shortlisted', probabilityPct: 70 },
    })
    await opsDb.quotation.create({
      data: { ...base, number: `INDUS/Q6${stamp}`, status: 'won', sentAt: new Date(), total: new Prisma.Decimal(5000), origin: 'history_import' },
    })
  })

  afterAll(async () => {
    await su.$transaction(async (t) => {
      await t.$executeRawUnsafe(`SET LOCAL session_replication_role = replica`)
      await t.$executeRawUnsafe(`DELETE FROM ops.quotation WHERE "enquiryId" = $1::uuid`, ids.enquiry)
      await t.$executeRawUnsafe(`DELETE FROM ops.enquiry WHERE id = $1::uuid`, ids.enquiry)
    })
    await su.$disconnect()
    await opsDb.$disconnect()
  })

  it('awaiting holds the Operations quotation with its logged probability; imported only under its decision', async () => {
    const a = await listQuotations({ view: 'awaiting' })
    const mine = a.rows.find((r) => r.number === `INDUS/Q5${stamp}`)
    expect(mine).toMatchObject({ probability: 70, probabilitySource: 'logged', enquiryRef: ids.ref })
    expect(a.rows.some((r) => r.number === `INDUS/Q6${stamp}`)).toBe(false)
    expect(a.summary.totalUsd).toBeGreaterThanOrEqual(1000)
    const won = await listQuotations({ view: 'won', imported: '1' })
    expect(won.rows.find((r) => r.number === `INDUS/Q6${stamp}`)).toMatchObject({ imported: true, probability: null })
    expect(won.counts.awaiting).toBe(0)
  })

  it('exports the same rows and finds a quotation by number', async () => {
    const csv = await exportQuotationsCsv({ view: 'awaiting' })
    expect(csv.split('\n')[0]).toBe('Quotation,Client,Enquiry,Value,Sent,Client status,Next touch,Probability %,Probability from')
    expect(csv).toContain(`INDUS/Q5${stamp}`)
    expect(await quotationHref(`INDUS/Q5${stamp}`)).toBe(`/enquiries/${ids.ref}/quotation`)
    expect(await quotationHref('INDUS/Q1')).toBeNull()
  })
})
