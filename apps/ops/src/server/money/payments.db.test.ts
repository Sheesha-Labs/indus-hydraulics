import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { opsDb, Prisma, PrismaClient } from '@indus/ops-db'
import { localDatabaseUrl } from '../mail-send/testing/fixture'

/**
 * Board 204 on the local database (S27-T04): a pending bank change blocks the payment; with a verified account past
 * its cooling-off the checks pass; only the Owner approves; paid needs a person and the bank reference. The trigger
 * supplier_payment_person_guard refuses a Helper approver, paid without a releaser, and an approval inside cooling-off.
 */
const DB_URL = localDatabaseUrl()
const SUPER = 'postgresql://postgres:postgres@localhost:54329/ops_s04'
vi.mock('@sentry/nextjs', () => ({ captureException: () => undefined, withScope: () => undefined }))
vi.mock('next/cache', () => ({
  unstable_cache: (fn: () => unknown) => fn,
  revalidateTag: () => undefined,
  revalidatePath: () => undefined,
}))

const pay = await import('./payments')
const seal = await import('../directory/iban-seal')

describe.skipIf(!DB_URL)('supplier payments · local database', () => {
  const su = new PrismaClient({ datasourceUrl: SUPER })
  const stamp = String(Date.now()).slice(-6)
  const ids = {
    enquiry: '',
    order: '',
    po: '',
    supplier: '',
    bank: '',
    change: '',
    payment: '',
    helperUser: '',
    ref: `SO-0${stamp}`,
  }
  const owner = { id: '', role: 'owner' as const }
  const helper = { id: '', role: 'helper' as const }
  const ownerUser = {
    id: '',
    email: 'o@example.com',
    name: 'Owner',
    initials: 'O',
    role: 'owner' as const,
    canSeeMargins: true,
    canSendSupplierMail: true,
    canEditChaserRules: true,
  }

  beforeAll(async () => {
    process.env.OPS_TOKEN_KEYS ??= JSON.stringify({ t1: Buffer.alloc(32, 7).toString('base64') })
    process.env.OPS_TOKEN_KEY_ACTIVE ??= 't1'
    const o = await opsDb.user.findFirstOrThrow({ where: { role: 'owner', status: 'active' } })
    owner.id = o.id
    ownerUser.id = o.id
    const h = await opsDb.user.findFirst({ where: { role: 'helper', status: 'active' } })
    ids.helperUser = h?.id ?? ''
    helper.id = h?.id ?? o.id
    const client = await opsDb.company.findFirstOrThrow({
      where: { isClient: true },
      select: { id: true },
    })
    ids.supplier = (
      await su.company.create({
        data: { name: `Example Valve Co ${stamp}`, isSupplier: true },
        select: { id: true },
      })
    ).id
    ids.bank = (
      await su.supplierBankAccount.create({
        data: {
          supplierId: ids.supplier,
          bankName: 'TEST BANK',
          accountName: 'Example Valve Co',
          ibanEnc: Buffer.from(seal.sealIban('AE000000000000000000000', ids.supplier)),
          ibanLast4: '0000',
          status: 'verified',
          verifiedAt: new Date(),
          coolingOffUntil: new Date(Date.now() - 86_400_000),
        },
        select: { id: true },
      })
    ).id
    await su.screeningCheck.create({
      data: {
        companyId: ids.supplier,
        kind: Object.values((await import('@indus/ops-db')).$Enums.ScreeningKind)[0]!,
        result: 'clear',
      },
    })
    ids.enquiry = (
      await opsDb.enquiry.create({
        data: {
          ref: `ENQ-2098-1${stamp}`,
          title: 'Payment fixture',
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
          clientPoNumber: 'PO-PAY',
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
          number: `INDUS/PO5${stamp}`,
          status: 'sent',
          currency: 'EUR',
          total: new Prisma.Decimal('7000'),
          holdUntilClientAdvance: false,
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
      await t.$executeRawUnsafe(`DELETE FROM ops.supplier_po WHERE id = $1::uuid`, ids.po)
      await t.$executeRawUnsafe(`DELETE FROM ops."order" WHERE id = $1::uuid`, ids.order)
      await t.$executeRawUnsafe(
        `DELETE FROM ops.activity_event WHERE "enquiryId" = $1::uuid OR "subjectType" = 'supplier_payment'::ops."RecordType" AND "subjectId" = $2::uuid`,
        ids.enquiry,
        ids.payment || ids.enquiry
      )
      await t.$executeRawUnsafe(`DELETE FROM ops.enquiry WHERE id = $1::uuid`, ids.enquiry)
      await t.$executeRawUnsafe(
        `DELETE FROM ops.screening_check WHERE "companyId" = $1::uuid`,
        ids.supplier
      )
      await t.$executeRawUnsafe(
        `DELETE FROM ops.supplier_bank_account WHERE "supplierId" = $1::uuid`,
        ids.supplier
      )
      await t.$executeRawUnsafe(`DELETE FROM ops.company WHERE id = $1::uuid`, ids.supplier)
    })
    await su.$disconnect()
    await opsDb.$disconnect()
  })

  it('a pending bank change blocks; resolved, the checks pass', async () => {
    ids.change = (
      await su.supplierBankAccount.create({
        data: {
          supplierId: ids.supplier,
          bankName: 'TEST BANK',
          accountName: 'Changed',
          ibanEnc: Buffer.from(seal.sealIban('AE000000000000000000001', ids.supplier)),
          ibanLast4: '0001',
        },
        select: { id: true },
      })
    ).id
    ids.payment = await pay.preparePayment(
      { kind: 'assistant' },
      { supplierPoId: ids.po, kind: 'advance', amount: '2100', trigger: 'with_po' }
    )
    let p = await opsDb.supplierPayment.findUniqueOrThrow({ where: { id: ids.payment } })
    expect([p.status, p.blockedReason]).toEqual([
      'blocked',
      expect.stringMatching(/waits 24 hours/),
    ])
    await su.supplierBankAccount.update({ where: { id: ids.change }, data: { status: 'rejected' } })
    expect(await pay.refreshChecks({ kind: 'assistant' }, ids.payment)).toBe('ready_for_approval')
    p = await opsDb.supplierPayment.findUniqueOrThrow({ where: { id: ids.payment } })
    expect(p.status).toBe('ready_for_approval')
    const v = (await pay.paymentView(ids.payment, { ...ownerUser, role: 'helper' as never }))!
    expect(v.bank?.iban).toBe('•••• 0000')
  })

  it('the trigger refuses a Helper approver, cooling-off, and paid without a person or reference', async () => {
    const tryUpdate = (sql: string) => su.$executeRawUnsafe(sql, ids.payment)
    if (ids.helperUser)
      await expect(
        tryUpdate(
          `UPDATE ops.supplier_payment SET status = 'approved', "approvedById" = '${ids.helperUser}' WHERE id = $1::uuid`
        )
      ).rejects.toThrow(/only the active owner/)
    await su.supplierBankAccount.update({
      where: { id: ids.bank },
      data: { coolingOffUntil: new Date(Date.now() + 86_400_000) },
    })
    await expect(
      tryUpdate(
        `UPDATE ops.supplier_payment SET status = 'approved', "approvedById" = '${owner.id}' WHERE id = $1::uuid`
      )
    ).rejects.toThrow(/cooling-off/)
    await su.supplierBankAccount.update({
      where: { id: ids.bank },
      data: { coolingOffUntil: new Date(Date.now() - 86_400_000) },
    })
    await expect(
      tryUpdate(
        `UPDATE ops.supplier_payment SET status = 'paid', "releasedById" = '${owner.id}', "bankReference" = 'X1' WHERE id = $1::uuid`
      )
    ).rejects.toThrow(/only once approved/)
  })

  it('only the Owner approves; paid needs the bank reference', async () => {
    await expect(pay.approveSupplierPayment(helper, ids.payment)).rejects.toThrow(/Only Krishan/)
    await pay.approveSupplierPayment(owner, ids.payment)
    expect(
      (await opsDb.supplierPayment.findUniqueOrThrow({ where: { id: ids.payment } })).status
    ).toBe('approved')
    await expect(
      su.$executeRawUnsafe(
        `UPDATE ops.supplier_payment SET status = 'paid', "releasedById" = NULL WHERE id = $1::uuid`,
        ids.payment
      )
    ).rejects.toThrow(/a person releases/)
    await expect(
      pay.markSupplierPaymentPaid(owner, {
        paymentId: ids.payment,
        bankReference: ' ',
        paidOn: '2026-12-04',
      })
    ).rejects.toThrow(/bank reference/)
    await pay.markSupplierPaymentPaid(owner, {
      paymentId: ids.payment,
      bankReference: 'TT-123456',
      paidOn: '2026-12-04',
    })
    const p = await opsDb.supplierPayment.findUniqueOrThrow({ where: { id: ids.payment } })
    expect([p.status, p.releasedById, p.bankReference]).toEqual(['paid', owner.id, 'TT-123456'])
  })
})
