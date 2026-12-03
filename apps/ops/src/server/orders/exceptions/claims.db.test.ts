import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { opsDb, Prisma, PrismaClient } from '@indus/ops-db'
import { localDatabaseUrl } from '../../mail-send/testing/fixture'

/**
 * Board 199 on the local database (S28-T05): a delivery remark becomes claim CL-<order>-01 (once); claim_draft
 * refuses a remark already claimed; accepting and replacing drafts the replacement PO (#28); the insurer is refused
 * when the excess is at least the loss; the forwarder claim is drafted from purchase@ without the client's PO (and
 * order_exception_email finds a purpose with a colon); the client letter names no forwarder; closing with the
 * forwarder paying in full writes a net cost of 0 to the order's costs.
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

const cl = await import('./claims')
const draft = (await import('../../assistant/actions/claim-draft')).default
const email = (await import('../../assistant/actions/order-exception-email')).default

describe.skipIf(!DB_URL)('claims · local database', () => {
  const su = new PrismaClient({ datasourceUrl: SUPER })
  const stamp = String(Date.now()).slice(-6)
  const ids = {
    enquiry: '',
    order: '',
    po: '',
    line: '',
    shipment: '',
    forwarder: '',
    fwdContact: '',
    exception: '',
    ref: `SO-4${stamp}`,
    settings: '',
  }
  const owner = { id: '', role: 'owner' as const }
  const note = 'Flange face dented, crate broken'

  beforeAll(async () => {
    owner.id = (
      await opsDb.user.findFirstOrThrow({ where: { role: 'owner', status: 'active' } })
    ).id
    const client = await opsDb.company.findFirstOrThrow({
      where: { isClient: true },
      select: { id: true },
    })
    const supplier = await opsDb.company.findFirstOrThrow({
      where: { isClient: false },
      select: { id: true },
    })
    ids.forwarder = (
      await opsDb.company.create({
        data: { name: `Example Freight Co ${stamp}`, isSupplier: true },
        select: { id: true },
      })
    ).id
    ids.fwdContact = (
      await opsDb.contact.create({
        data: {
          companyId: ids.forwarder,
          firstName: 'Claims',
          email: `claims${stamp}@freight.example`,
        },
        select: { id: true },
      })
    ).id
    ids.enquiry = (
      await opsDb.enquiry.create({
        data: {
          ref: `ENQ-2093-4${stamp}`,
          title: 'Claim fixture',
          clientId: client.id,
          receivedVia: 'email',
          receivedAt: new Date(),
          stage: 'won',
        },
        select: { id: true },
      })
    ).id
    const order = await opsDb.order.create({
      data: {
        ref: ids.ref,
        enquiryId: ids.enquiry,
        clientId: client.id,
        clientPoNumber: `PO-CL-${stamp}`,
        currency: 'EUR',
        orderValue: new Prisma.Decimal('12960'),
        total: new Prisma.Decimal('12960'),
        stage: 'delivered',
        lines: {
          create: [
            {
              lineNo: 2,
              description: 'Ball valve 4in',
              qty: new Prisma.Decimal(8),
              uom: 'pcs',
              rate: new Prisma.Decimal(1620),
              amount: new Prisma.Decimal(12960),
            },
          ],
        },
      },
      select: { id: true, lines: { select: { id: true } } },
    })
    ids.order = order.id
    ids.line = order.lines[0]!.id
    ids.po = (
      await opsDb.supplierPo.create({
        data: {
          orderId: ids.order,
          supplierId: supplier.id,
          number: `INDUS/PO4${stamp}`,
          status: 'delivered',
          currency: 'EUR',
          total: new Prisma.Decimal('10000'),
          holdUntilClientAdvance: false,
          lines: {
            create: [
              {
                orderLineId: ids.line,
                position: 1,
                description: 'Ball valve',
                qty: new Prisma.Decimal(8),
                unitPrice: new Prisma.Decimal(1250),
                amount: new Prisma.Decimal(10000),
              },
            ],
          },
        },
        select: { id: true },
      })
    ).id
    ids.shipment = (
      await opsDb.shipment.create({
        data: {
          orderId: ids.order,
          label: 'A',
          seq: 1,
          status: 'in_transit',
          forwarderId: ids.forwarder,
          deliveryCondition: 'accepted_with_remarks',
          deliveredAt: new Date(),
          deliveryRemarks: [
            { orderLineId: ids.line, kind: 'damage', qty: 1, note },
          ] as unknown as Prisma.InputJsonValue,
          lines: { create: [{ orderLineId: ids.line, qty: new Prisma.Decimal(8) }] },
        },
        select: { id: true },
      })
    ).id
  })

  afterAll(async () => {
    await su.$transaction(async (t) => {
      await t.$executeRawUnsafe(`SET LOCAL session_replication_role = replica`)
      await t.$executeRawUnsafe(
        `UPDATE ops.settings_entry SET value = jsonb_set(value, '{cargoInsuranceExcessAed}', 'null') WHERE key = 'exceptions'`
      )
      await t.$executeRawUnsafe(
        `DELETE FROM ops.claim_party WHERE "claimId" IN (SELECT id FROM ops.claim WHERE "orderId" = $1::uuid)`,
        ids.order
      )
      for (const table of ['claim', 'order_exception', 'order_cost', 'shipment_line'])
        await t.$executeRawUnsafe(
          table === 'shipment_line'
            ? `DELETE FROM ops.shipment_line WHERE "shipmentId" = $1::uuid`
            : `DELETE FROM ops.${table} WHERE "orderId" = $1::uuid`,
          table === 'shipment_line' ? ids.shipment : ids.order
        )
      await t.$executeRawUnsafe(`DELETE FROM ops.shipment WHERE "orderId" = $1::uuid`, ids.order)
      await t.$executeRawUnsafe(
        `DELETE FROM ops.supplier_po_line WHERE "supplierPoId" IN (SELECT id FROM ops.supplier_po WHERE "orderId" = $1::uuid)`,
        ids.order
      )
      await t.$executeRawUnsafe(`DELETE FROM ops.supplier_po WHERE "orderId" = $1::uuid`, ids.order)
      await t.$executeRawUnsafe(`DELETE FROM ops.order_line WHERE "orderId" = $1::uuid`, ids.order)
      await t.$executeRawUnsafe(`DELETE FROM ops."order" WHERE id = $1::uuid`, ids.order)
      await t.$executeRawUnsafe(`DELETE FROM ops.contact WHERE id = $1::uuid`, ids.fwdContact)
      await t.$executeRawUnsafe(`DELETE FROM ops.company WHERE id = $1::uuid`, ids.forwarder)
      await t.$executeRawUnsafe(
        `DELETE FROM ops.activity_event WHERE "enquiryId" = $1::uuid`,
        ids.enquiry
      )
      await t.$executeRawUnsafe(`DELETE FROM ops.enquiry WHERE id = $1::uuid`, ids.enquiry)
    })
    await su.$disconnect()
    await opsDb.$disconnect()
  })

  it('opens CL-<order>-01 from the remark once; claim_draft refuses a claimed remark', async () => {
    const v0 = (await cl.claimView(ids.ref))!
    expect(v0.remarks).toEqual([
      expect.objectContaining({ orderLineId: ids.line, kind: 'damage', qty: 1, note }),
    ])
    const request = {
      actionKey: 'claim_draft',
      subjectType: 'shipment',
      subjectId: ids.shipment,
      sourceVersion: `${ids.line}:damage`,
    } as unknown as Parameters<typeof draft.gather>[0]['request']
    const before = await draft.gather({ request } as Parameters<typeof draft.gather>[0])
    expect((await draft.verify(before.input, before.input)).confidence).toBe('sure')

    ids.exception = await cl.openClaim(owner, {
      orderRef: ids.ref,
      shipmentId: ids.shipment,
      orderLineId: ids.line,
      qty: 1,
      description: note,
    })
    expect(
      await cl.openClaim(owner, {
        orderRef: ids.ref,
        shipmentId: ids.shipment,
        orderLineId: ids.line,
        qty: 1,
        description: note,
      })
    ).toBe(ids.exception)
    const v = (await cl.claimView(ids.ref))!
    expect(v.claim).toMatchObject({ number: `CL-4${stamp}-01`, status: 'open', description: note })
    const after = await draft.gather({ request } as Parameters<typeof draft.gather>[0])
    const checked = await draft.verify(after.input, after.input)
    expect(checked.confidence).toBe('unsure')
    expect(checked.checks.find((c) => c.label === 'Not claimed already')!.status).toBe('fail')
  })

  it('accept and replace drafts the replacement PO; the insurer is refused when the excess covers the loss', async () => {
    requests.length = 0
    await cl.setClaimPosition(owner, {
      exceptionId: ids.exception,
      position: 'accept_replace',
      replacementCost: '1620',
      currency: 'EUR',
      reason: null,
    })
    expect(requests.map((r) => r.actionKey)).toEqual(['supplier_pos'])
    const replacement = await opsDb.supplierPo.findUniqueOrThrow({
      where: { id: requests[0]!.subjectId },
      select: { status: true, lines: { select: { qty: true } } },
    })
    expect(replacement.status).toBe('draft')
    expect(replacement.lines[0]!.qty.toFixed(0)).toBe('1')
    await su.$executeRawUnsafe(
      `UPDATE ops.settings_entry SET value = jsonb_set(value, '{cargoInsuranceExcessAed}', '100000') WHERE key = 'exceptions'`
    )
    await expect(
      cl.openBackToBack(owner, {
        exceptionId: ids.exception,
        kind: 'insurer',
        companyId: null,
        amount: '1620',
        currency: 'EUR',
      })
    ).rejects.toThrow(/Excess AED 100,000 is more than the loss/)
    const v = (await cl.claimView(ids.ref))!
    expect(v.parties.find((p) => p.kind === 'insurer')!.blocked).toMatch(/more than the loss/)
  })

  it('claims from the forwarder without the client PO, and the letter names no forwarder', async () => {
    await cl.openBackToBack(owner, {
      exceptionId: ids.exception,
      kind: 'forwarder',
      companyId: null,
      amount: '1620',
      currency: 'EUR',
    })
    await cl.draftClaimEmail(owner, { exceptionId: ids.exception, kind: 'forwarder' })
    await cl.draftClaimClientLetter(owner, ids.exception)
    const v = (await cl.claimView(ids.ref))!
    expect(v.claim!.status).toBe('with_back_to_back')
    const f = v.emails.find((e) => e.purpose === 'claim:forwarder')!
    expect(f).toMatchObject({ mailbox: 'purchase', kind: 'forwarder_claim', supplierPoId: null })
    expect(f.to).toEqual([`claims${stamp}@freight.example`])
    expect(f.body).toContain(note)
    expect(f.body).not.toContain(`PO-CL-${stamp}`)
    const letter = v.emails.find((e) => e.purpose === 'client_position')!
    expect(letter.body).toContain('replace the affected quantity')
    expect(letter.body).not.toContain(`Example Freight Co ${stamp}`)
    // order_exception_email finds the draft whose purpose holds a colon.
    const g = await email.gather({
      request: {
        actionKey: 'order_exception_email',
        subjectType: 'order_exception',
        subjectId: ids.exception,
        sourceVersion: `claim:forwarder:${Date.now()}`,
      },
    } as unknown as Parameters<typeof email.gather>[0])
    expect(g.input.draft?.purpose).toBe('claim:forwarder')
  })

  it('closing after the forwarder pays in full writes a net cost of 0 to the order', async () => {
    const v = (await cl.claimView(ids.ref))!
    const fwd = v.parties.find((p) => p.kind === 'forwarder')!
    await cl.recordPartyOutcome(owner, {
      exceptionId: ids.exception,
      partyId: fwd.id!,
      outcome: 'resolved',
      amountAgreed: '1620',
    })
    expect(await cl.closeClaim(owner, ids.exception)).toBe('0.0000')
    const cost = await opsDb.orderCost.findFirstOrThrow({
      where: { orderId: ids.order, label: `Claim CL-4${stamp}-01` },
    })
    expect(cost.actualAed!.toFixed(2)).toBe('0.00')
    const after = (await cl.claimView(ids.ref))!
    expect(after.status).toBe('resolved')
    expect(after.claim).toMatchObject({ status: 'resolved', netCostAed: '0.00' })
  })
})
