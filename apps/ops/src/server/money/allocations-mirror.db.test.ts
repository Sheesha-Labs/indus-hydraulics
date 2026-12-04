import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { opsDb, Prisma, PrismaClient } from '@indus/ops-db'
import { localDatabaseUrl } from '../mail-send/testing/fixture'

/**
 * S27-T03/T06 on the local database: what a Zoho customer payment was applied to becomes allocations on our tax
 * invoice, which moves part-paid then paid; a payment naming another legal entity is held (the invoice is not paid,
 * KB gets "Confirm with the bank"); the Owner's release makes it count.
 */
const DB_URL = localDatabaseUrl()
const SUPER = 'postgresql://postgres:postgres@localhost:54329/ops_s04'
vi.mock('@sentry/nextjs', () => ({ captureException: () => undefined, withScope: () => undefined }))
vi.mock('next/cache', () => ({
  unstable_cache: (fn: () => unknown) => fn,
  revalidateTag: () => undefined,
  revalidatePath: () => undefined,
}))
vi.mock('../settings/get', () => ({
  getSettings: async (keys: string[]) =>
    keys.map((k) => (k === 'money' ? { shortPaidPct: 95 } : {})),
  getSetting: async () => ({}),
  getCompanyLegalName: async () => 'Example Hydraulic Trading LLC',
}))

const mirror = await import('./allocations-mirror')

describe.skipIf(!DB_URL)('Zoho payment allocations · local database', () => {
  const su = new PrismaClient({ datasourceUrl: SUPER })
  const stamp = String(Date.now()).slice(-6)
  const ids = { enquiry: '', order: '', invoice: '', p1: '', p2: '', client: '' }
  const owner = { id: '', role: 'owner' as const }
  const applied: Record<string, Array<{ invoice_id: string; amount_applied: number }>> = {}
  const client = {
    getCustomerPayment: async (id: string) => ({ invoices: applied[id] ?? [], exchange_rate: 1 }),
  } as never

  beforeAll(async () => {
    owner.id = (
      await opsDb.user.findFirstOrThrow({ where: { role: 'owner', status: 'active' } })
    ).id
    ids.client = (
      await opsDb.company.findFirstOrThrow({ where: { isClient: true }, select: { id: true } })
    ).id
    ids.enquiry = (
      await opsDb.enquiry.create({
        data: {
          ref: `ENQ-2094-1${stamp}`,
          title: 'Allocation fixture',
          clientId: ids.client,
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
          ref: `SO-5${stamp}`,
          enquiryId: ids.enquiry,
          clientId: ids.client,
          clientPoNumber: 'PO-AL',
          currency: 'AED',
          orderValue: new Prisma.Decimal(1000),
          total: new Prisma.Decimal(1000),
          stage: 'invoiced',
        },
        select: { id: true },
      })
    ).id
    ids.invoice = (
      await su.clientInvoice.create({
        data: {
          kind: 'tax_invoice',
          number: `INDUS/INV7${stamp}`,
          orderId: ids.order,
          clientId: ids.client,
          currency: 'AED',
          subtotal: 1000,
          total: 1000,
          amountDue: 1000,
          status: 'sent',
          zohoInvoiceId: `zi-${stamp}`,
          issuedAt: new Date(),
        },
        select: { id: true },
      })
    ).id
    for (const [k, amount, payee] of [
      ['p1', 400, null],
      ['p2', 600, 'Another Company FZE'],
    ] as const) {
      ids[k] = (
        await su.paymentReceived.create({
          data: {
            zohoPaymentId: `zp-${k}-${stamp}`,
            clientId: ids.client,
            amount,
            currency: 'AED',
            receivedAt: new Date(),
            payeeEntity: payee,
          },
          select: { id: true },
        })
      ).id
      applied[`zp-${k}-${stamp}`] = [{ invoice_id: `zi-${stamp}`, amount_applied: amount }]
    }
  })

  afterAll(async () => {
    await su.$transaction(async (t) => {
      await t.$executeRawUnsafe(`SET LOCAL session_replication_role = replica`)
      await t.$executeRawUnsafe(
        `DELETE FROM ops.task WHERE "sourceKey" LIKE 'money:wrong-entity:%' AND "subjectId" = $1::uuid`,
        ids.invoice
      )
      await t.$executeRawUnsafe(
        `DELETE FROM ops.payment_allocation WHERE "invoiceId" = $1::uuid`,
        ids.invoice
      )
      await t.$executeRawUnsafe(
        `DELETE FROM ops.payment_received WHERE id IN ($1::uuid, $2::uuid)`,
        ids.p1,
        ids.p2
      )
      await t.$executeRawUnsafe(
        `DELETE FROM ops.client_invoice WHERE "orderId" = $1::uuid`,
        ids.order
      )
      await t.$executeRawUnsafe(`DELETE FROM ops."order" WHERE id = $1::uuid`, ids.order)
      await t.$executeRawUnsafe(
        `DELETE FROM ops.activity_event WHERE "enquiryId" = $1::uuid OR "subjectId" = $2::uuid`,
        ids.enquiry,
        ids.invoice
      )
      await t.$executeRawUnsafe(`DELETE FROM ops.enquiry WHERE id = $1::uuid`, ids.enquiry)
    })
    await su.$disconnect()
    await opsDb.$disconnect()
  })

  const status = async () =>
    (
      await opsDb.clientInvoice.findUniqueOrThrow({
        where: { id: ids.invoice },
        select: { status: true },
      })
    ).status

  it('a part payment allocates and the invoice is part-paid', async () => {
    const r = await mirror.mirrorInvoiceAllocations(`zp-p1-${stamp}`, client)
    expect(r.allocated).toBe(1)
    expect(await status()).toBe('part_paid')
    expect(
      (
        await opsDb.paymentReceived.findUniqueOrThrow({
          where: { id: ids.p1 },
          select: { status: true },
        })
      ).status
    ).toBe('allocated')
  })

  it('a payment to another entity is held: not paid, KB asked to confirm with the bank', async () => {
    await mirror.mirrorInvoiceAllocations(`zp-p2-${stamp}`, client)
    const p = await opsDb.paymentReceived.findUniqueOrThrow({ where: { id: ids.p2 } })
    expect(p.status).toBe('held_wrong_entity')
    expect(p.heldReason).toContain('Another Company FZE')
    expect(p.taskId).not.toBeNull()
    expect(await status()).toBe('part_paid')
  })

  it("the Owner's release makes it count: paid", async () => {
    await expect(
      mirror.releaseWrongEntityHold({ id: owner.id, role: 'helper' }, ids.p2)
    ).rejects.toThrow(/Only Krishan/)
    await mirror.releaseWrongEntityHold(owner, ids.p2)
    expect(await status()).toBe('paid')
    expect(
      mirror.sameEntity('EXAMPLE HYDRAULIC TRADING L.L.C.', 'Example Hydraulic Trading LLC')
    ).toBe(true)
  })
})
