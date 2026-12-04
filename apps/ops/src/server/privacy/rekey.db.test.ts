import { randomBytes } from 'node:crypto'
import { afterAll, describe, expect, it, vi } from 'vitest'
import { opsDb, PrismaClient } from '@indus/ops-db'
import { localDatabaseUrl } from '../mail-send/testing/fixture'

/**
 * Re-key (S34-T06): a value sealed with key 1 is re-sealed with the active key 2 and the same additional data, and
 * still opens; values already on the active key are left alone; the job refuses without a second key.
 */
const DB_URL = localDatabaseUrl()
const SUPER = 'postgresql://postgres:postgres@localhost:54329/ops_s04'
vi.mock('@sentry/nextjs', () => ({ captureException: () => undefined, withScope: () => undefined }))
const { additionalData, open, seal, sealedKeyId } = await import('../../lib/crypto')
const { ENCRYPTED_COLUMNS } = await import('../../lib/crypto-registry')
const { rekeyAllowed, rekeyColumn } = await import('./rekey')

const k = () => randomBytes(32).toString('base64')
const keys = { k1: k(), k2: k() }
const ring1 = { keys: { k1: keys.k1 }, active: 'k1' }
const ring2 = { keys, active: 'k2' }

describe.skipIf(!DB_URL)('re-key · local database', () => {
  const su = new PrismaClient({ datasourceUrl: SUPER })
  const stamp = String(Date.now())
  let company = ''
  let account = ''

  afterAll(async () => {
    await su.supplierBankAccount.deleteMany({ where: { supplierId: company } })
    await su.company.deleteMany({ where: { id: company } })
    await su.$disconnect()
    await opsDb.$disconnect()
  })

  it('refuses without a newer active key', () => {
    expect(rekeyAllowed(ring1).ok).toBe(false)
    expect(rekeyAllowed({ keys, active: 'k1' }).ok).toBe(false)
    expect(rekeyAllowed(ring2)).toEqual({ ok: true })
  })

  it('moves a value to the active key with the same additional data', async () => {
    company = (
      await su.company.create({
        data: { name: `Rekey Supplier ${stamp}`, isSupplier: true },
        select: { id: true },
      })
    ).id
    const aad = additionalData('supplier_iban', company)
    const sealed = seal('AE070331234567890123456', aad, ring1)
    account = (
      await su.supplierBankAccount.create({
        data: {
          supplierId: company,
          bankName: 'Test Bank',
          accountName: 'Test',
          ibanEnc: Buffer.from(sealed, 'utf8'),
          ibanLast4: '3456',
        },
        select: { id: true },
      })
    ).id
    const col = ENCRYPTED_COLUMNS.find((c) => c.key === 'supplier.iban')!
    const out = await rekeyColumn(col, ring2, su)
    expect(out.moved).toBeGreaterThanOrEqual(1)
    const row = await su.supplierBankAccount.findUniqueOrThrow({ where: { id: account } })
    const now = Buffer.from(row.ibanEnc).toString('utf8')
    expect(sealedKeyId(now)).toBe('k2')
    expect(open(now, aad, ring2).toString('utf8')).toBe('AE070331234567890123456')
    const again = await rekeyColumn(col, ring2, su)
    expect(again.moved).toBe(0)
  })
})
