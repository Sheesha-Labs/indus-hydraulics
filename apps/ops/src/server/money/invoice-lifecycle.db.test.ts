import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { opsDb, Prisma, PrismaClient } from '@indus/ops-db'
import { localDatabaseUrl } from '../mail-send/testing/fixture'

/**
 * Board 203 on the local database (S27-T03): overdue and the credit hold (set at 30 days, cleared when paid); a
 * dispute freezes the reminders and resolving it re-plans them; due steps ask #31; Zoho payments apply through the
 * machine (95% counts as short paid); absorb waits for Zoho.
 */
const DB_URL = localDatabaseUrl()
const SUPER = 'postgresql://postgres:postgres@localhost:54329/ops_s04'
const requests: Array<{ actionKey: string; sourceVersion: string | number }> = []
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
vi.mock('../assistant/request', () => ({
  requestAction: async (r: { actionKey: string; sourceVersion: string | number }) => {
    requests.push(r)
    return 'id'
  },
}))

const life = await import('./invoice-lifecycle')

describe.skipIf(!DB_URL)('client invoice lifecycle · local database', () => {
  const su = new PrismaClient({ datasourceUrl: SUPER })
  const stamp = String(Date.now()).slice(-6)
  const ids = { client: '', enquiry: '', order: '', inv: '', payment: '', ref: `SO-9${stamp}` }
  const owner = { id: '', role: 'owner' as const }

  beforeAll(async () => {
    owner.id = (
      await opsDb.user.findFirstOrThrow({ where: { role: 'owner', status: 'active' } })
    ).id
    ids.client = (
      await su.company.create({
        data: { name: `Sample Client LLC ${stamp}`, isClient: true, clientProfile: { create: {} } },
        select: { id: true },
      })
    ).id
    ids.enquiry = (
      await opsDb.enquiry.create({
        data: {
          ref: `ENQ-2098-0${stamp}`,
          title: 'Lifecycle fixture',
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
          ref: ids.ref,
          enquiryId: ids.enquiry,
          clientId: ids.client,
          clientPoNumber: 'PO-LC',
          currency: 'AED',
          orderValue: new Prisma.Decimal(1000),
          total: new Prisma.Decimal(1000),
          stage: 'invoiced',
        },
        select: { id: true },
      })
    ).id
    ids.inv = (
      await su.clientInvoice.create({
        data: {
          kind: 'tax_invoice',
          number: `INDUS/INV9${stamp}`,
          orderId: ids.order,
          clientId: ids.client,
          currency: 'AED',
          subtotal: 1000,
          total: 1000,
          amountDue: 1000,
          status: 'sent',
          dueAt: new Date('2026-10-01T00:00:00Z'),
        },
        select: { id: true },
      })
    ).id
  })

  afterAll(async () => {
    await su.$transaction(async (t) => {
      await t.$executeRawUnsafe(`SET LOCAL session_replication_role = replica`)
      await t.$executeRawUnsafe(
        `DELETE FROM ops.task WHERE "subjectId" IN ($1::uuid, $2::uuid)`,
        ids.inv,
        ids.client
      )
      await t.$executeRawUnsafe(
        `DELETE FROM ops.reminder_step WHERE "subjectId" = $1::uuid`,
        ids.inv
      )
      await t.$executeRawUnsafe(
        `DELETE FROM ops.payment_allocation WHERE "invoiceId" = $1::uuid`,
        ids.inv
      )
      if (ids.payment)
        await t.$executeRawUnsafe(
          `DELETE FROM ops.payment_received WHERE id = $1::uuid`,
          ids.payment
        )
      await t.$executeRawUnsafe(
        `DELETE FROM ops.client_invoice WHERE "orderId" = $1::uuid`,
        ids.order
      )
      await t.$executeRawUnsafe(`DELETE FROM ops."order" WHERE id = $1::uuid`, ids.order)
      await t.$executeRawUnsafe(
        `DELETE FROM ops.activity_event WHERE "enquiryId" = $1::uuid OR "subjectId" IN ($2::uuid, $3::uuid)`,
        ids.enquiry,
        ids.inv,
        ids.client
      )
      await t.$executeRawUnsafe(`DELETE FROM ops.enquiry WHERE id = $1::uuid`, ids.enquiry)
      await t.$executeRawUnsafe(
        `DELETE FROM ops.client_profile WHERE "companyId" = $1::uuid`,
        ids.client
      )
      await t.$executeRawUnsafe(`DELETE FROM ops.company WHERE id = $1::uuid`, ids.client)
    })
    await su.$disconnect()
    await opsDb.$disconnect()
  })

  it('overdue, then the credit hold at 30 days with a task for the Owner', async () => {
    await life.markOverdue('2026-10-15')
    expect((await opsDb.clientInvoice.findUniqueOrThrow({ where: { id: ids.inv } })).status).toBe(
      'overdue'
    )
    expect(
      (await opsDb.clientProfile.findUniqueOrThrow({ where: { companyId: ids.client } })).creditHold
    ).toBe(false)
    expect(await life.evaluateCreditHold(ids.client, '2026-11-05')).toBe(true)
    const p = await opsDb.clientProfile.findUniqueOrThrow({ where: { companyId: ids.client } })
    expect(p.creditHoldReason).toMatch(/35 days overdue/)
    expect(
      await opsDb.task.count({
        where: { subjectId: ids.client, title: { startsWith: 'Client on credit hold' } },
      })
    ).toBe(1)
  })

  it('reminders: planned, asked when due, frozen by a dispute and re-planned when resolved', async () => {
    expect(await life.planInvoiceReminders(ids.inv)).toBe(5)
    requests.length = 0
    expect(await life.requestDuePaymentReminders('2026-10-20')).toBe(4)
    expect(requests.map((r) => r.sourceVersion)).toEqual(['minus7', 'due', 'plus7', 'plus14'])
    await life.markDisputed(owner, { invoiceId: ids.inv, reason: 'Wrong quantity on line 1' })
    expect(
      await opsDb.reminderStep.count({ where: { subjectId: ids.inv, status: 'planned' } })
    ).toBe(0)
    await life.resolveDispute(owner, ids.inv)
    const c = await opsDb.clientInvoice.findUniqueOrThrow({ where: { id: ids.inv } })
    expect([c.status, c.remindersPaused]).toEqual(['overdue', false])
    expect(
      await opsDb.reminderStep.count({ where: { subjectId: ids.inv, status: 'planned' } })
    ).toBeGreaterThan(0)
  })

  it('a 97% payment from Zoho is short paid; absorb waits for Zoho; paid clears the hold', async () => {
    ids.payment = (
      await su.paymentReceived.create({
        data: { clientId: ids.client, amount: 970, currency: 'AED', receivedAt: new Date() },
        select: { id: true },
      })
    ).id
    await su.paymentAllocation.create({
      data: { paymentId: ids.payment, invoiceId: ids.inv, amount: 970 },
    })
    expect(await life.applyAllocations(ids.inv)).toBe('short_paid')
    await expect(
      life.absorbOrWriteOff(owner, { invoiceId: ids.inv, what: 'absorb' })
    ).rejects.toThrow(/recorded in Zoho first/)
    // (the Zoho gate is closed locally: not connected; S27-T01 queues it through the outbox once it is open)
    await su.paymentAllocation.update({
      where: { paymentId_invoiceId: { paymentId: ids.payment, invoiceId: ids.inv } },
      data: { amount: 1000 },
    })
    expect(await life.applyAllocations(ids.inv)).toBe('paid')
    expect(await life.evaluateCreditHold(ids.client, '2026-11-05')).toBe(false)
  })
})
