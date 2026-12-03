import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { opsDb, Prisma, PrismaClient } from '@indus/ops-db'
import { localDatabaseUrl } from '../../mail-send/testing/fixture'

/**
 * Board 198 on the local database (S28-T04): the client cancels two lines; one PO is not sent yet (no cost), the
 * other must be asked; the supplier names a 15% restocking fee; the charge per terms comes from the preset's
 * clause; only the Owner states a charge; deciding cancels the quantities, books the fee and drafts the OA revision
 * "-R1"; the client reply names no supplier and states the amount; one amendment per supplier PO. A quantity
 * increase is never priced here.
 */
const DB_URL = localDatabaseUrl()
const SUPER = 'postgresql://postgres:postgres@localhost:54329/ops_s04'
const requests: Array<{ actionKey: string; subjectId: string }> = []
vi.mock('@sentry/nextjs', () => ({ captureException: () => undefined, withScope: () => undefined }))
vi.mock('next/cache', () => ({
  unstable_cache: (fn: () => unknown) => fn,
  revalidateTag: () => undefined,
  revalidatePath: () => undefined,
}))
vi.mock('../../../inngest/emit', () => ({
  emitEventOrThrow: async () => undefined,
  emitEvent: async () => true,
}))
vi.mock('../../assistant/request', () => ({
  requestAction: async (r: { actionKey: string; subjectId: string }) => {
    requests.push(r)
    return 'id'
  },
}))
vi.mock('../../enquiry/client-thread', () => ({
  clientThread: async () => ({
    contact: { id: null, email: 'buyer@client.example', firstName: 'Sam' },
    mailbox: null,
    source: null,
  }),
}))

const cc = await import('./client-change')

describe.skipIf(!DB_URL)('client change · local database', () => {
  const su = new PrismaClient({ datasourceUrl: SUPER })
  const stamp = String(Date.now()).slice(-6)
  const ids = {
    enquiry: '',
    order: '',
    clause: '',
    preset: '',
    contact: '',
    poA: '',
    poB: '',
    lineB: '',
    l10: '',
    l11: '',
    l12: '',
    oa: '',
    ref: `SO-5${stamp}`,
    exception: '',
    supplierName: '',
  }
  const owner = { id: '', role: 'owner' as const, canSeeMargins: true }
  const helper = { id: '', role: 'helper' as const, canSeeMargins: false }

  beforeAll(async () => {
    const u = await opsDb.user.findFirstOrThrow({ where: { role: 'owner', status: 'active' } })
    owner.id = u.id
    helper.id = u.id
    const client = await opsDb.company.findFirstOrThrow({
      where: { isClient: true },
      select: { id: true },
    })
    const supplier = await opsDb.company.findFirstOrThrow({
      where: { isClient: false },
      select: { id: true, name: true },
    })
    ids.supplierName = supplier.name
    ids.contact = (
      await opsDb.contact.create({
        data: { companyId: supplier.id, firstName: 'Pat', email: `pat${stamp}@supplier.example` },
        select: { id: true },
      })
    ).id
    ids.clause = (
      await opsDb.termsClause.create({
        data: {
          category: 'cancellation',
          code: `C7-${stamp}`,
          title: 'Cancellation',
          body: 'Cancellation after order confirmation: 25% of the cancelled value.',
        },
        select: { id: true },
      })
    ).id
    ids.preset = (
      await opsDb.termsPreset.create({
        data: {
          name: `Preset ${stamp}`,
          clauses: { create: [{ clauseId: ids.clause, position: 0 }] },
        },
        select: { id: true },
      })
    ).id
    ids.enquiry = (
      await opsDb.enquiry.create({
        data: {
          ref: `ENQ-2094-5${stamp}`,
          title: 'Client change fixture',
          clientId: client.id,
          receivedVia: 'email',
          receivedAt: new Date(),
          stage: 'won',
        },
        select: { id: true },
      })
    ).id
    const line = (lineNo: number, description: string, qty: number, rate: number) => ({
      lineNo,
      description,
      qty: new Prisma.Decimal(qty),
      uom: 'pcs',
      rate: new Prisma.Decimal(rate),
      amount: new Prisma.Decimal(qty * rate),
    })
    const order = await opsDb.order.create({
      data: {
        ref: ids.ref,
        enquiryId: ids.enquiry,
        clientId: client.id,
        clientPoNumber: `PO-CL-${stamp}`,
        currency: 'AED',
        orderValue: new Prisma.Decimal('60000'),
        total: new Prisma.Decimal('60000'),
        stage: 'production',
        termsPresetId: ids.preset,
        lines: {
          create: [
            line(10, 'Seals', 20, 1000),
            line(11, 'Gaskets', 10, 2000),
            line(12, 'Bolts', 10, 2000),
          ],
        },
      },
      select: { id: true, lines: { orderBy: { lineNo: 'asc' }, select: { id: true } } },
    })
    ids.order = order.id
    ;[ids.l10, ids.l11, ids.l12] = order.lines.map((l) => l.id) as [string, string, string]
    const po = async (
      status: 'approved' | 'acknowledged',
      n: string,
      orderLineId: string,
      amount: number
    ) =>
      opsDb.supplierPo.create({
        data: {
          orderId: ids.order,
          supplierId: supplier.id,
          contactId: ids.contact,
          number: `INDUS/PO5${stamp}${n}`,
          status,
          currency: 'AED',
          total: new Prisma.Decimal(amount),
          holdUntilClientAdvance: false,
          lines: {
            create: [
              {
                orderLineId,
                position: 1,
                description: 'Item',
                qty: new Prisma.Decimal(10),
                unitPrice: new Prisma.Decimal(amount / 10),
                amount: new Prisma.Decimal(amount),
              },
            ],
          },
        },
        select: { id: true, lines: { select: { id: true } } },
      })
    // A not sent yet; B acknowledged. Supplier A's line covers 10 of the 20 on line 10.
    ids.poA = (await po('approved', 'A', ids.l10, 7000)).id
    const b = await po('acknowledged', 'B', ids.l11, 6600)
    ids.poB = b.id
    ids.lineB = b.lines[0]!.id
    ids.oa = (
      await opsDb.document.create({
        data: {
          kind: 'order_acknowledgement',
          direction: 'produced',
          number: `INDUS/OA5${stamp}`,
          orderId: ids.order,
          enquiryId: ids.enquiry,
          status: 'sent',
        },
        select: { id: true },
      })
    ).id
  })

  afterAll(async () => {
    await su.$transaction(async (t) => {
      await t.$executeRawUnsafe(`SET LOCAL session_replication_role = replica`)
      for (const table of ['order_exception', 'order_change', 'order_cost', 'document'])
        await t.$executeRawUnsafe(`DELETE FROM ops.${table} WHERE "orderId" = $1::uuid`, ids.order)
      await t.$executeRawUnsafe(
        `DELETE FROM ops.supplier_po_line WHERE "supplierPoId" IN (SELECT id FROM ops.supplier_po WHERE "orderId" = $1::uuid)`,
        ids.order
      )
      await t.$executeRawUnsafe(`DELETE FROM ops.supplier_po WHERE "orderId" = $1::uuid`, ids.order)
      await t.$executeRawUnsafe(`DELETE FROM ops.order_line WHERE "orderId" = $1::uuid`, ids.order)
      await t.$executeRawUnsafe(`DELETE FROM ops."order" WHERE id = $1::uuid`, ids.order)
      await t.$executeRawUnsafe(
        `DELETE FROM ops.terms_preset_clause WHERE "presetId" = $1::uuid`,
        ids.preset
      )
      await t.$executeRawUnsafe(`DELETE FROM ops.terms_preset WHERE id = $1::uuid`, ids.preset)
      await t.$executeRawUnsafe(`DELETE FROM ops.terms_clause WHERE id = $1::uuid`, ids.clause)
      await t.$executeRawUnsafe(`DELETE FROM ops.contact WHERE id = $1::uuid`, ids.contact)
      await t.$executeRawUnsafe(
        `DELETE FROM ops.activity_event WHERE "enquiryId" = $1::uuid`,
        ids.enquiry
      )
      await t.$executeRawUnsafe(`DELETE FROM ops.enquiry WHERE id = $1::uuid`, ids.enquiry)
    })
    await su.$disconnect()
    await opsDb.$disconnect()
  })

  it('reads each supplier line and the clause; an unknown line is asked', async () => {
    ids.exception = await cc.openClientChange(owner, {
      orderRef: ids.ref,
      kind: 'cancellation',
      orderLineIds: [ids.l10, ids.l11],
      quote: 'Due to a change in scope, please cancel lines 10 and 11.',
      newDate: null,
      newQty: {},
    })
    const v = (await cc.clientChangeView(ids.ref, owner))!
    expect(v.rows.map((r) => [r.lineNo, r.impact.canChange, r.impact.costToIndusAed])).toEqual([
      [10, 'yes', '0.0000'],
      [11, 'unknown', null],
    ])
    expect(v.clause).toMatchObject({ code: `C7-${stamp}`, pct: 25 })
    // 20 × 1,000 + 10 × 2,000 = 40,000 cancelled; 25% = 10,000.
    expect(v.cancelledValue).toBe('40000.0000')
    expect(v.charge.perTerms).toBe('10000.0000')
    expect(v.charge.costOnly).toBeNull()
    requests.length = 0
    await cc.askSupplier(owner, { exceptionId: ids.exception, supplierPoId: ids.poB })
    const asked = (await cc.clientChangeView(ids.ref, owner))!
    const q = asked.emails.find((e) => e.purpose === `ask:${ids.poB}`)!
    expect(q).toMatchObject({ mailbox: 'purchase', kind: 'supplier_query' })
    expect(q.body).not.toContain(`PO-CL-${stamp}`)
    expect(asked.rows[1]!.askedAt).toBeTruthy()
    await expect(
      cc.chooseClientCharge(owner, { exceptionId: ids.exception, policy: 'cost_only' })
    ).rejects.toThrow(/not known yet/)
  })

  it('the supplier names a fee; only the Owner states a charge; deciding cancels, books and revises the OA', async () => {
    await cc.recordSupplierAnswer(owner, {
      exceptionId: ids.exception,
      supplierPoLineId: ids.lineB,
      canCancel: true,
      feePct: 15,
    })
    const v = (await cc.clientChangeView(ids.ref, owner))!
    expect(v.rows[1]!.impact).toMatchObject({
      canChange: 'yes_with_fee',
      costToIndusAed: '990.0000',
    })
    expect(v.charge.costOnly).toBe('990.0000')
    const h = (await cc.clientChangeView(ids.ref, helper))!
    expect(h.costToIndusAed).toBeNull()
    expect(h.charge.costOnly).toBeNull()
    await expect(
      cc.chooseClientCharge(helper, { exceptionId: ids.exception, policy: 'cost_only' })
    ).rejects.toThrow(/Only the Owner/)
    await cc.chooseClientCharge(owner, { exceptionId: ids.exception, policy: 'cost_only' })
    const change = await opsDb.orderChange.findFirstOrThrow({ where: { orderId: ids.order } })
    expect(change).toMatchObject({
      status: 'decided',
      chargePolicy: 'cost_only',
      chargeCurrency: 'AED',
    })
    expect(change.chargeAmount!.toFixed(0)).toBe('990')
    const lines = await opsDb.orderLine.findMany({
      where: { orderId: ids.order },
      orderBy: { lineNo: 'asc' },
      select: { cancelledQty: true },
    })
    expect(lines.map((l) => l.cancelledQty.toFixed(0))).toEqual(['20', '10', '0'])
    expect(
      (
        await opsDb.supplierPoLine.findFirstOrThrow({ where: { id: ids.lineB } })
      ).cancelledQty.toFixed(0)
    ).toBe('10')
    const fee = await opsDb.orderCost.findFirstOrThrow({
      where: { orderId: ids.order, kind: 'restocking' },
    })
    expect(fee.estimateAed!.toFixed(0)).toBe('990')
    const oa = await opsDb.document.findFirstOrThrow({ where: { supersedesId: ids.oa } })
    expect(oa).toMatchObject({ number: `INDUS/OA5${stamp}-R1`, status: 'draft', revision: 2 })
  })

  it('drafts the client reply with the amount and no supplier, and one amendment per PO', async () => {
    await cc.draftClientChangeReply(owner, ids.exception)
    expect(await cc.draftPoAmendments(owner, ids.exception)).toBe(2)
    const v = (await cc.clientChangeView(ids.ref, owner))!
    const reply = v.emails.find((e) => e.purpose === 'client_reply')!
    expect(reply).toMatchObject({
      mailbox: 'sales',
      kind: 'client_order_change',
      statesClientAmount: true,
    })
    expect(reply.body).toContain('We have cancelled lines 10 and 11 as requested.')
    expect(reply.body).toContain('AED 990')
    expect(reply.body).toContain(`INDUS/OA5${stamp}-R1`)
    expect(reply.body).not.toContain(ids.supplierName)
    const amend = v.emails.filter((e) => e.purpose.startsWith('amend:'))
    expect(amend.map((e) => e.kind)).toEqual(['supplier_po_amendment', 'supplier_po_amendment'])
    for (const a of amend) expect(a.body).not.toContain(`PO-CL-${stamp}`)
    await cc.resolveClientChange(owner, ids.exception)
    expect(
      (await opsDb.orderChange.findFirstOrThrow({ where: { orderId: ids.order } })).status
    ).toBe('applied')
  })

  it('never prices a quantity increase here', async () => {
    const id = await cc.openClientChange(owner, {
      orderRef: ids.ref,
      kind: 'quantity_change',
      orderLineIds: [ids.l12],
      quote: null,
      newDate: null,
      newQty: { [ids.l12]: 15 },
    })
    await expect(
      cc.chooseClientCharge(owner, { exceptionId: id, policy: 'waive' })
    ).rejects.toThrow(/addition from the enquiry/)
  })
})
