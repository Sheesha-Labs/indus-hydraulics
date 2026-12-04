import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { opsDb, Prisma, PrismaClient } from '@indus/ops-db'
import { localDatabaseUrl } from '../mail-send/testing/fixture'

/**
 * #32 prepare step on the local database (S27-T04): nothing is prepared while the S24 gate is shut; once open, the
 * advance and the balance the terms plan are prepared once each; the balance waits for its B/L trigger and the
 * trigger is recorded when the B/L is captured; a second run prepares nothing new; nothing is ever approved.
 */
const DB_URL = localDatabaseUrl()
const SUPER = 'postgresql://postgres:postgres@localhost:54329/ops_s04'
vi.mock('@sentry/nextjs', () => ({ captureException: () => undefined, withScope: () => undefined }))
vi.mock('next/cache', () => ({
  unstable_cache: (fn: () => unknown) => fn,
  revalidateTag: () => undefined,
  revalidatePath: () => undefined,
}))
const gate = { open: false }
vi.mock('../orders/matching', () => ({ paymentGateOpen: async () => gate.open }))

const due = await import('./prepare-due')

describe.skipIf(!DB_URL)('#32 prepare step · local database', () => {
  const su = new PrismaClient({ datasourceUrl: SUPER })
  const stamp = String(Date.now()).slice(-6)
  const ids = { enquiry: '', order: '', po: '', supplier: '', bl: '' }

  beforeAll(async () => {
    const client = await opsDb.company.findFirstOrThrow({
      where: { isClient: true },
      select: { id: true },
    })
    ids.supplier = (
      await su.company.create({
        data: { name: `Example Pump Co ${stamp}`, isSupplier: true },
        select: { id: true },
      })
    ).id
    ids.enquiry = (
      await opsDb.enquiry.create({
        data: {
          ref: `ENQ-2097-1${stamp}`,
          title: 'Prepare fixture',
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
          ref: `SO-1${stamp}`,
          enquiryId: ids.enquiry,
          clientId: client.id,
          clientPoNumber: 'PO-PREP',
          currency: 'USD',
          orderValue: new Prisma.Decimal(9000),
          total: new Prisma.Decimal(9000),
          stage: 'production',
        },
        select: { id: true },
      })
    ).id
    ids.po = (
      await opsDb.supplierPo.create({
        data: {
          orderId: ids.order,
          supplierId: ids.supplier,
          number: `INDUS/PO6${stamp}`,
          status: 'acknowledged',
          currency: 'EUR',
          total: new Prisma.Decimal('10000'),
          advancePct: new Prisma.Decimal('30'),
          paymentTerms: '30% advance, balance against copy of B/L',
          holdUntilClientAdvance: false,
          sentAt: new Date(),
          acknowledgedAt: new Date(),
        },
        select: { id: true },
      })
    ).id
  })

  afterAll(async () => {
    await su.$transaction(async (t) => {
      await t.$executeRawUnsafe(`SET LOCAL session_replication_role = replica`)
      await t.$executeRawUnsafe(
        `DELETE FROM ops.supplier_payment WHERE "supplierPoId" = $1::uuid`,
        ids.po
      )
      if (ids.bl) await t.$executeRawUnsafe(`DELETE FROM ops.document WHERE id = $1::uuid`, ids.bl)
      await t.$executeRawUnsafe(`DELETE FROM ops.supplier_po WHERE id = $1::uuid`, ids.po)
      await t.$executeRawUnsafe(`DELETE FROM ops."order" WHERE id = $1::uuid`, ids.order)
      await t.$executeRawUnsafe(
        `DELETE FROM ops.activity_event WHERE "enquiryId" = $1::uuid OR "subjectType" = 'supplier_payment'::ops."RecordType"`,
        ids.enquiry
      )
      await t.$executeRawUnsafe(`DELETE FROM ops.enquiry WHERE id = $1::uuid`, ids.enquiry)
      await t.$executeRawUnsafe(`DELETE FROM ops.company WHERE id = $1::uuid`, ids.supplier)
    })
    await su.$disconnect()
    await opsDb.$disconnect()
  })

  const rows = () =>
    opsDb.supplierPayment.findMany({
      where: { supplierPoId: ids.po },
      orderBy: { createdAt: 'asc' },
      select: {
        kind: true,
        amount: true,
        trigger: true,
        triggerMetAt: true,
        status: true,
        requestedByKind: true,
      },
    })

  it('prepares nothing while the gate is shut', async () => {
    const r = await due.prepareDuePayments(ids.po)
    expect(r).toMatchObject({ gateOpen: false, prepared: [] })
    expect(await rows()).toHaveLength(0)
  })

  it('prepares the advance and the balance once the gate opens; the balance waits for the B/L', async () => {
    gate.open = true
    const r = await due.prepareDuePayments(ids.po)
    expect(r.prepared).toHaveLength(2)
    const [adv, bal] = await rows()
    expect(adv).toMatchObject({ kind: 'advance', trigger: 'with_po', requestedByKind: 'assistant' })
    expect(adv!.amount.toFixed(2)).toBe('3000.00')
    expect(bal).toMatchObject({ kind: 'balance', trigger: 'on_bill_of_lading', triggerMetAt: null })
    expect(bal!.amount.toFixed(2)).toBe('7000.00')
    for (const p of await rows()) expect(['approved', 'paid']).not.toContain(p.status)
  })

  it('records the B/L trigger when the B/L is captured, and never prepares twice', async () => {
    ids.bl = (
      await opsDb.document.create({
        data: {
          kind: 'bill_of_lading',
          direction: 'received',
          status: 'received',
          subjectType: 'order',
          subjectId: ids.order,
          orderId: ids.order,
          currentVersion: 0,
        },
        select: { id: true },
      })
    ).id
    const r = await due.prepareDuePayments(ids.po)
    expect(r.prepared).toHaveLength(0)
    expect(r.triggersMet).toBe(1)
    const bal = (await rows()).find((p) => p.kind === 'balance')!
    expect(bal.triggerMetAt).not.toBeNull()
    expect(await rows()).toHaveLength(2)
    expect(await due.activePoIdsForPayments()).toContain(ids.po)
  })
})
