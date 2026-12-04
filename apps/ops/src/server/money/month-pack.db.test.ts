import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { unzipSync, strFromU8 } from 'fflate'
import { opsDb, Prisma, PrismaClient } from '@indus/ops-db'
import { localDatabaseUrl, memoryStorage } from '../mail-send/testing/fixture'

/**
 * Board 206 on the local database (S27-T05): export evidence is checked per zero-rated invoice; the month pack needs
 * the accountant's address, refuses gaps unless allowed, zips the CSVs (the invoice listed), records its hash and
 * attaches it to the system email; then the Owner closes the month and it is read-only.
 */
const DB_URL = localDatabaseUrl()
const SUPER = 'postgresql://postgres:postgres@localhost:54329/ops_s04'
vi.mock('@sentry/nextjs', () => ({ captureException: () => undefined, withScope: () => undefined }))
vi.mock('next/cache', () => ({
  unstable_cache: (fn: () => unknown) => fn,
  revalidateTag: () => undefined,
  revalidatePath: () => undefined,
}))
const money = {
  accountantEmail: null as string | null,
  monthPackAllowIncomplete: false,
  shortPaidPct: 95,
}
vi.mock('../settings/get', () => ({
  getSettings: async (keys: string[]) => keys.map((k) => (k === 'money' ? money : {})),
  getSetting: async (k: string) => (k === 'money' ? money : {}),
  getCompanyLegalName: async () => 'Example Trading LLC',
}))

const storage = await import('../storage/storage')
const pack = await import('./month-pack')
const close = await import('./month-close')

describe.skipIf(!DB_URL)('month pack and close · local database', () => {
  const su = new PrismaClient({ datasourceUrl: SUPER })
  const objects = new Map<string, Uint8Array>()
  const stamp = String(Date.now()).slice(-6)
  const period = `20${40 + (Number(stamp) % 50)}-0${1 + (Number(stamp) % 9)}`
  const ids = { enquiry: '', order: '', invoice: '', number: `INDUS/INV8${stamp}` }
  const owner = { id: '', role: 'owner' as const }
  const sent: Array<{
    to: string
    subject: string
    text: string
    files: string[]
    invoices: string
  }> = []
  const send = (async (m: {
    to: string
    subject: string
    text: string
    attachments?: Array<{ filename: string; content: Uint8Array }>
  }) => {
    const zip = unzipSync(m.attachments![0]!.content)
    sent.push({
      to: m.to,
      subject: m.subject,
      text: m.text,
      files: Object.keys(zip),
      invoices: strFromU8(zip['invoices.csv']!),
    })
    return { id: 'x', status: 'sent' as const }
  }) as never

  beforeAll(async () => {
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
          ref: `ENQ-2095-1${stamp}`,
          title: 'Month pack fixture',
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
          ref: `SO-6${stamp}`,
          enquiryId: ids.enquiry,
          clientId: client.id,
          clientPoNumber: 'PO-MP',
          currency: 'AED',
          orderValue: new Prisma.Decimal(500),
          total: new Prisma.Decimal(500),
          stage: 'invoiced',
        },
        select: { id: true },
      })
    ).id
    ids.invoice = (
      await su.clientInvoice.create({
        data: {
          kind: 'tax_invoice',
          number: ids.number,
          orderId: ids.order,
          clientId: client.id,
          currency: 'AED',
          subtotal: 500,
          total: 500,
          amountDue: 500,
          status: 'sent',
          vatTreatment: 'zero_rated',
          issuedAt: new Date(`${period}-15T00:00:00Z`),
          exportEvidence: { create: [{ kind: 'bill_of_lading' }, { kind: 'exit_certificate' }] },
        },
        select: { id: true },
      })
    ).id
  })

  afterAll(async () => {
    storage.setStorageForTests(null)
    await su.$transaction(async (t) => {
      await t.$executeRawUnsafe(`SET LOCAL session_replication_role = replica`)
      await t.$executeRawUnsafe(`DELETE FROM ops.month_close WHERE period = $1`, period)
      await t.$executeRawUnsafe(
        `DELETE FROM ops.stored_file WHERE path LIKE $1`,
        `month-packs/${period}/%`
      )
      await t.$executeRawUnsafe(
        `DELETE FROM ops.client_invoice WHERE "orderId" = $1::uuid`,
        ids.order
      )
      await t.$executeRawUnsafe(`DELETE FROM ops."order" WHERE id = $1::uuid`, ids.order)
      await t.$executeRawUnsafe(
        `DELETE FROM ops.activity_event WHERE "enquiryId" = $1::uuid OR "subjectType" = 'settings'::ops."RecordType" AND "subjectId" = $2::uuid`,
        ids.enquiry,
        owner.id
      )
      await t.$executeRawUnsafe(`DELETE FROM ops.enquiry WHERE id = $1::uuid`, ids.enquiry)
    })
    await su.$disconnect()
    await opsDb.$disconnect()
  })

  it('export evidence missing is an open check', async () => {
    const v = await close.computeMonthClose(period)
    const ev = v.checks.find((c) => c.key === 'export_evidence')!
    expect(ev.ok).toBe(false)
    expect(ev.detail).toContain('SO-6')
  })

  it('needs the accountant, refuses gaps unless allowed, then sends the zip and records it', async () => {
    await expect(pack.sendMonthPack(owner, period, { send })).rejects.toThrow(/accountant/)
    money.accountantEmail = 'accounts@example.test'
    await expect(pack.sendMonthPack(owner, period, { send })).rejects.toThrow(
      /Finish the checklist/
    )
    money.monthPackAllowIncomplete = true
    await expect(
      pack.sendMonthPack({ id: owner.id, role: 'helper' }, period, { send })
    ).rejects.toThrow(/Only Krishan/)
    const out = await pack.sendMonthPack(owner, period, { send })
    expect(out.sha256).toMatch(/^[0-9a-f]{64}$/)
    expect(sent[0]!.to).toBe('accounts@example.test')
    expect(sent[0]!.invoices).toContain(ids.number)
    expect(sent[0]!.subject).toContain('Example Trading LLC')
    expect(sent[0]!.text).toContain('Still open')
    expect(sent[0]!.files).toEqual(
      expect.arrayContaining([
        'invoices.csv',
        'credit-notes.csv',
        'payments-received.csv',
        'checklist.csv',
      ])
    )
    expect(
      await opsDb.storedFile.count({
        where: { path: { startsWith: `month-packs/${period}/` }, sha256: out.sha256 },
      })
    ).toBe(1)
    expect(
      (await opsDb.monthClose.findUniqueOrThrow({ where: { period } })).packSentAt
    ).not.toBeNull()
  })

  it('the Owner closes it; a closed month is read-only', async () => {
    await close.closePeriod(owner, period)
    expect((await close.computeMonthClose(period)).status).toBe('closed')
    await expect(pack.sendMonthPack(owner, period, { send })).rejects.toThrow(/closed/)
  })
})
