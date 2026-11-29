import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { PrismaClient } from './index'

/**
 * S12-T00 (ADR-13): identifier_check_run is append-only for ops_app except the Owner-override columns, and an
 * override needs its reason, person and time together. Connected as ops_app to the local Postgres, inside
 * rolled-back transactions.
 *
 *   DATABASE_URL="postgresql://ops_app:…@localhost:54329/<db>?schema=ops" bun test src/identifier-check-run.test.ts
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

describe.skipIf(!URL_)('identifier_check_run grants · local database as ops_app', () => {
  let db: PrismaClient
  beforeAll(() => {
    db = new PrismaClient({ datasources: { db: { url: URL_! } } })
  })

  afterAll(async () => {
    await db?.$disconnect()
  })

  /** Runs `fn` after inserting one run; always rolls back. */
  async function withRun(fn: (tx: PrismaClient, id: string, userId: string) => Promise<void>) {
    await expect(
      db.$transaction(async (tx) => {
        const user = await tx.user.findFirstOrThrow({ select: { id: true } })
        const run = await tx.identifierCheckRun.create({
          data: {
            direction: 'to_supplier',
            inputSha256: 'a'.repeat(64),
            checkVersion: `test@${Date.now()}`,
            modelVerdict: 'finding',
            passed: false,
          },
          select: { id: true },
        })
        await fn(tx as unknown as PrismaClient, run.id, user.id)
        throw new Error(ROLLBACK)
      })
    ).rejects.toThrow(ROLLBACK)
  }

  it('inserts, and refuses an UPDATE of passed', async () => {
    await withRun(async (tx, id) => {
      await expect(
        tx.$executeRawUnsafe(`UPDATE ops.identifier_check_run SET passed = true WHERE id = '${id}'`)
      ).rejects.toThrow(/permission denied/i)
    })
  })

  it('refuses DELETE', async () => {
    await withRun(async (tx, id) => {
      await expect(
        tx.$executeRawUnsafe(`DELETE FROM ops.identifier_check_run WHERE id = '${id}'`)
      ).rejects.toThrow(/permission denied/i)
    })
  })

  it('accepts an override with reason, person and time together', async () => {
    await withRun(async (tx, id, userId) => {
      const n = await tx.$executeRawUnsafe(
        `UPDATE ops.identifier_check_run SET "overrideReason" = 'The site name is the supplier''s own town.',
           "overriddenById" = '${userId}', "overriddenAt" = now() WHERE id = '${id}'`
      )
      expect(n).toBe(1)
    })
  })

  it('refuses a partial override', async () => {
    await withRun(async (tx, id) => {
      await expect(
        tx.$executeRawUnsafe(
          `UPDATE ops.identifier_check_run SET "overrideReason" = 'A reason long enough' WHERE id = '${id}'`
        )
      ).rejects.toThrow(/override_all_or_none|check constraint/i)
    })
  })
})
