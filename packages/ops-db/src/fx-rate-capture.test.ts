import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { PrismaClient } from './index'

/**
 * S15-T00 (ADR-18): an fx_rate row is never silently replaced — ops_app may insert it and flag it stale, nothing
 * else — and a captured quote line's price basis is one of the drawn values. Connected as ops_app to the local
 * Postgres, inside rolled-back transactions.
 *
 *   DATABASE_URL="postgresql://ops_app:…@localhost:54329/<db>?schema=ops" bun test src/fx-rate-capture.test.ts
 */
function localOpsAppUrl(): string | undefined {
  const raw = process.env.DATABASE_URL
  if (!raw) return undefined
  try {
    const u = new URL(raw)
    return ['localhost', '127.0.0.1', '[::1]'].includes(u.hostname) && u.username === 'ops_app'
      ? raw
      : undefined
  } catch {
    return undefined
  }
}

const URL_ = localOpsAppUrl()
const ROLLBACK = 'ROLLBACK: test transaction'

describe.skipIf(!URL_)('S15 fx_rate grants and capture checks · local database as ops_app', () => {
  let db: PrismaClient
  beforeAll(() => {
    db = new PrismaClient({ datasources: { db: { url: URL_! } } })
  })

  afterAll(async () => {
    await db?.$disconnect()
  })

  /** Runs `fn` after inserting one rate; always rolls back. */
  async function withRate(fn: (tx: PrismaClient, id: string) => Promise<void>) {
    await expect(
      db.$transaction(async (tx) => {
        const rate = await tx.fxRate.create({
          data: {
            currency: 'JPY',
            rateToAed: '0.0245000000',
            printedRate: '2.4500000000',
            quoteUnit: 100,
            rateDate: new Date('2001-01-02'),
            source: 'manual',
            note: 'test row',
          },
          select: { id: true },
        })
        await fn(tx as unknown as PrismaClient, rate.id)
        throw new Error(ROLLBACK)
      })
    ).rejects.toThrow(ROLLBACK)
  }

  it('refuses an UPDATE of rateToAed', async () => {
    await withRate(async (tx, id) => {
      await expect(
        tx.$executeRawUnsafe(`UPDATE ops.fx_rate SET "rateToAed" = 1 WHERE id = '${id}'`)
      ).rejects.toThrow(/permission denied/i)
    })
  })

  it('refuses DELETE', async () => {
    await withRate(async (tx, id) => {
      await expect(
        tx.$executeRawUnsafe(`DELETE FROM ops.fx_rate WHERE id = '${id}'`)
      ).rejects.toThrow(/permission denied/i)
    })
  })

  it('allows flagging a rate stale', async () => {
    await withRate(async (tx, id) => {
      const n = await tx.$executeRawUnsafe(`UPDATE ops.fx_rate SET stale = true WHERE id = '${id}'`)
      expect(n).toBe(1)
    })
  })

  it('refuses a quote unit other than 1, 100 or 1000', async () => {
    await withRate(async (tx) => {
      await expect(
        tx.$executeRawUnsafe(
          `INSERT INTO ops.fx_rate (id, currency, "rateToAed", "rateDate", source, "quoteUnit")
           VALUES (gen_random_uuid(), 'JPY', 1, '2001-01-03', 'manual', 10)`
        )
      ).rejects.toThrow(/fx_rate_quote_unit_check/)
    })
  })

  it('records a fetch attempt and refuses an unknown status', async () => {
    await withRate(async (tx) => {
      await tx.fxFetchAttempt.create({ data: { slot: '06', status: 'stored', rowsStored: 3 } })
      await expect(
        tx.$executeRawUnsafe(
          `INSERT INTO ops.fx_fetch_attempt (id, slot, status) VALUES (gen_random_uuid(), '06', 'maybe')`
        )
      ).rejects.toThrow(/fx_fetch_attempt_status_check/)
    })
  })

  it("refuses a price basis of 'box'", async () => {
    await withRate(async (tx) => {
      const line = await tx.supplierQuoteLine.findFirst({ select: { id: true } })
      if (!line) return
      await expect(
        tx.$executeRawUnsafe(
          `UPDATE ops.supplier_quote_line SET "priceBasis" = 'box' WHERE id = '${line.id}'`
        )
      ).rejects.toThrow(/supplier_quote_line_price_basis_check/)
    })
  })
})
