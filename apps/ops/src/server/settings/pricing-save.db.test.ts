import { afterAll, describe, expect, it, vi } from 'vitest'
import { opsDb, PrismaClient } from '@indus/ops-db'
import { localDatabaseUrl } from '../mail-send/testing/fixture'

/**
 * Board 215 save (S34-T02): a floor change writes the margin_floor guardrail in the same transaction and confirms
 * the awaiting row; a stale version is refused; a Helper is refused; a category margin below the hard minimum is
 * refused.
 */
const DB_URL = localDatabaseUrl()
const SUPER = 'postgresql://postgres:postgres@localhost:54329/ops_s04'
vi.mock('@sentry/nextjs', () => ({ captureException: () => undefined, withScope: () => undefined }))
vi.mock('next/cache', () => ({
  unstable_cache: (fn: () => unknown) => fn,
  revalidateTag: () => undefined,
  revalidatePath: () => undefined,
}))

const { savePricingSettings } = await import('./pricing-save')

describe.skipIf(!DB_URL)('pricing settings save · local database', () => {
  const su = new PrismaClient({ datasourceUrl: SUPER })
  let before: { value: unknown; version: number; signoffStatus: string } | null = null
  let guardBefore: unknown = null

  afterAll(async () => {
    if (before)
      await su.settingsEntry.update({
        where: { key: 'pricing.defaults' },
        data: {
          value: before.value as never,
          signoffStatus: before.signoffStatus as never,
          signedOffAt: null,
          signedOffById: null,
        },
      })
    if (guardBefore !== null)
      await su.guardrail.update({
        where: { key: 'margin_floor' },
        data: { params: guardBefore as never },
      })
    await su.$disconnect()
    await opsDb.$disconnect()
  })

  it('writes the floor through to the guardrail and confirms the row', async () => {
    const owner = await opsDb.user.findFirstOrThrow({
      where: { role: 'owner', status: 'active' },
      orderBy: { createdAt: 'asc' },
    })
    const row = await opsDb.settingsEntry.findUniqueOrThrow({ where: { key: 'pricing.defaults' } })
    before = { value: row.value, version: row.version, signoffStatus: row.signoffStatus }
    guardBefore = (await opsDb.guardrail.findUniqueOrThrow({ where: { key: 'margin_floor' } }))
      .params
    const value = { ...(row.value as Record<string, unknown>), floorPct: 13 }
    const u = { ...owner, role: 'owner' as const } as never
    await expect(
      savePricingSettings({ pricing: { value, version: row.version } }, {
        ...owner,
        role: 'helper',
      } as never)
    ).rejects.toThrow(/Only the Owner/)
    expect(await savePricingSettings({ pricing: { value, version: row.version } }, u)).toEqual({
      saved: 1,
    })
    const g = await opsDb.guardrail.findUniqueOrThrow({ where: { key: 'margin_floor' } })
    expect((g.params as { floorPct: number }).floorPct).toBe(13)
    const after = await opsDb.settingsEntry.findUniqueOrThrow({
      where: { key: 'pricing.defaults' },
    })
    expect(after.signoffStatus).toBe(
      row.signoffStatus === 'awaiting' ? 'signed_off' : row.signoffStatus
    )
    await expect(
      savePricingSettings({ pricing: { value, version: row.version } }, u)
    ).rejects.toThrow()
    const trade = await opsDb.trade.findFirst({ where: { archivedAt: null }, select: { id: true } })
    if (trade)
      await expect(
        savePricingSettings({ categories: [{ tradeId: trade.id, pct: 1 }] }, u)
      ).rejects.toThrow(/between/)
  })
})
