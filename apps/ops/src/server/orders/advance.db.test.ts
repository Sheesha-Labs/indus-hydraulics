import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { opsDb, Prisma, PrismaClient } from '@indus/ops-db'
import { localDatabaseUrl } from '../mail-send/testing/fixture'

/**
 * The advance on the local database (S24-T03, board 40): the reminder steps are planned when the PI leaves and a due
 * one asks #27; a Zoho payment below the release percentage pays part and keeps the hold; one that reaches it pays
 * the proforma, moves the order to Production and asks for the held POs to be released; an unreferenced payment
 * with nothing to match asks a person (match_payment).
 */
const DB_URL = localDatabaseUrl()
const SUPER = 'postgresql://postgres:postgres@localhost:54329/ops_s04'
const events: Array<{ name: string; data: Record<string, unknown> }> = []
const requests: Array<{ actionKey: string; sourceVersion: string | number }> = []
vi.mock('@sentry/nextjs', () => ({ captureException: () => undefined, withScope: () => undefined }))
vi.mock('next/cache', () => ({
  unstable_cache: (fn: () => unknown) => fn,
  revalidateTag: () => undefined,
  revalidatePath: () => undefined,
}))
vi.mock('../../inngest/emit', () => ({
  emitEventOrThrow: async (e: { name: string; data: Record<string, unknown> }) => {
    events.push(e)
  },
  emitEvent: async () => true,
}))
vi.mock('../assistant/request', () => ({
  requestAction: async (r: { actionKey: string; sourceVersion: string | number }) => {
    requests.push(r)
    return 'id'
  },
}))

const adv = await import('./advance')

describe.skipIf(!DB_URL)('advance · local database', () => {
  const su = new PrismaClient({ datasourceUrl: SUPER })
  const stamp = String(Date.now()).slice(-6)
  const ids = { enquiry: '', order: '', pi: '', client: '' }

  beforeAll(async () => {
    const client = await opsDb.company.findFirstOrThrow({
      where: { isClient: true },
      select: { id: true },
    })
    ids.client = client.id
    ids.enquiry = (
      await opsDb.enquiry.create({
        data: {
          ref: `ENQ-2099-0${stamp}`,
          title: 'Advance fixture',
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
          clientPoNumber: `PO-ADV-${stamp}`,
          currency: 'USD',
          orderValue: new Prisma.Decimal('10000'),
          total: new Prisma.Decimal('10000'),
          advancePct: new Prisma.Decimal('30'),
          advanceAmount: new Prisma.Decimal('3000'),
          stage: 'advance',
        },
        select: { id: true },
      })
    ).id
    ids.pi = (
      await opsDb.clientInvoice.create({
        data: {
          kind: 'proforma_advance',
          number: `INDUS/PI9${stamp}`,
          orderId: ids.order,
          clientId: client.id,
          currency: 'USD',
          subtotal: new Prisma.Decimal('3000'),
          total: new Prisma.Decimal('3000'),
          amountDue: new Prisma.Decimal('3000'),
          issuedAt: new Date('2026-11-26T00:00:00Z'),
          status: 'sent',
        },
        select: { id: true },
      })
    ).id
  })

  afterAll(async () => {
    await su.$transaction(async (t) => {
      await t.$executeRawUnsafe(`SET LOCAL session_replication_role = replica`)
      await t.$executeRawUnsafe(
        `DELETE FROM ops.payment_allocation WHERE "invoiceId" = $1::uuid`,
        ids.pi
      )
      await t.$executeRawUnsafe(
        `DELETE FROM ops.payment_received WHERE reference LIKE $1`,
        `%${stamp}%`
      )
      await t.$executeRawUnsafe(
        `DELETE FROM ops.reminder_step WHERE "subjectId" = $1::uuid`,
        ids.pi
      )
      await t.$executeRawUnsafe(`DELETE FROM ops.client_invoice WHERE id = $1::uuid`, ids.pi)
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

  it('plans the request and two reminders; a due reminder asks #27', async () => {
    expect(await adv.planAdvanceSteps(ids.order, new Date('2026-11-26T08:00:00Z'))).toBe(3)
    const steps = await opsDb.reminderStep.findMany({
      where: { subjectId: ids.pi },
      orderBy: { dueOn: 'asc' },
    })
    expect(steps.map((s) => [s.step, s.status])).toEqual([
      ['request', 'sent'],
      ['reminder_1', 'planned'],
      ['reminder_2', 'planned'],
    ])
    requests.length = 0
    const out = await adv.dueAdvanceReminders(new Date(steps[1]!.dueOn.getTime() + 3_600_000))
    expect(out).toEqual({ requested: 1, skipped: 0 })
    expect(requests).toEqual([
      expect.objectContaining({ actionKey: 'advance_reminders', sourceVersion: 'reminder_1' }),
    ])
  })

  it('94% pays part and keeps the hold; reaching 95% releases', async () => {
    const [p1] = await adv.mirrorZohoPayments([
      {
        id: `zp-a-${stamp}`,
        amount: 2820,
        currency: 'USD',
        date: '2026-12-01',
        reference: `INDUS/PI9${stamp} part ${stamp}`,
        customerId: null,
      },
    ])
    await opsDb.paymentReceived.update({ where: { id: p1! }, data: { clientId: ids.client } })
    events.length = 0
    expect((await adv.matchPayment(p1!)).kind).toBe('partial')
    let pi = await opsDb.clientInvoice.findUniqueOrThrow({
      where: { id: ids.pi },
      select: { status: true, amountPaid: true },
    })
    expect(pi.status).toBe('part_paid')
    expect(events).toEqual([])
    const r = await adv.markReceivedManually(
      {
        id: (await opsDb.user.findFirstOrThrow({ where: { role: 'owner' }, select: { id: true } }))
          .id,
      },
      {
        orderId: ids.order,
        amount: 60,
        receivedOn: '2026-12-02',
        reference: `TT ${stamp}`,
        reason: 'Remittance advice from the buyer',
      }
    )
    expect(r).toEqual({ released: true, pct: 96 })
    pi = await opsDb.clientInvoice.findUniqueOrThrow({
      where: { id: ids.pi },
      select: { status: true, amountPaid: true },
    })
    expect(pi.status).toBe('paid')
    const o = await opsDb.order.findUniqueOrThrow({
      where: { id: ids.order },
      select: { stage: true, advanceReceivedAt: true },
    })
    expect(o.stage).toBe('production')
    expect(o.advanceReceivedAt).not.toBeNull()
    expect(events.map((e) => e.name)).toEqual(['ops/order.advance.received'])
    const left = await opsDb.reminderStep.count({ where: { subjectId: ids.pi, status: 'planned' } })
    expect(left).toBe(0)
  })

  it('a payment with nothing open to match asks a person', async () => {
    const [p] = await adv.mirrorZohoPayments([
      {
        id: `zp-b-${stamp}`,
        amount: 500,
        currency: 'USD',
        date: '2026-12-02',
        reference: `misc ${stamp}`,
        customerId: null,
      },
    ])
    requests.length = 0
    expect((await adv.matchPayment(p!)).kind).toBe('none')
    expect(requests.map((r) => r.actionKey)).toEqual(['match_payment'])
  })
})
