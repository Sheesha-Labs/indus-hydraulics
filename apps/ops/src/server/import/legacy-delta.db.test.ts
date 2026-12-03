import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { opsDb, PrismaClient } from '@indus/ops-db'
import { localDatabaseUrl } from '../mail-send/testing/fixture'

/**
 * The final legacy delta (S21-T02) on the local database: refused without the old-admin connection; chained to the
 * last job that read the old admin, with the window starting a day before it finished; only the old admin is read.
 */
const DB_URL = localDatabaseUrl()
const SUPER = 'postgresql://postgres:postgres@localhost:54329/ops_s04'
vi.mock('@sentry/nextjs', () => ({
  captureException: () => undefined,
  captureMessage: () => undefined,
}))
vi.mock('../../inngest/emit', () => ({
  emitEvent: async () => true,
  emitEventOrThrow: async () => undefined,
}))

const { startLegacyDeltaImport } = await import('./service')

describe.skipIf(!DB_URL)('legacy delta import · local database', () => {
  const su = new PrismaClient({ datasourceUrl: SUPER })
  const ids: string[] = []
  let owner = ''

  beforeAll(async () => {
    owner = (await opsDb.user.findFirstOrThrow({ where: { role: 'owner', status: 'active' } })).id
    // No import may be active for the test; park any leftover from earlier runs.
    await su.$executeRawUnsafe(
      `UPDATE ops.import_job SET status = 'failed' WHERE status IN ('running', 'paused')`
    )
  })

  afterAll(async () => {
    if (ids.length)
      await su.$executeRawUnsafe(`DELETE FROM ops.import_job WHERE id = ANY($1::uuid[])`, ids)
    await su.$disconnect()
    await opsDb.$disconnect()
  })

  it('refuses without the old-admin connection', async () => {
    await expect(startLegacyDeltaImport(owner, { legacyUrl: undefined })).rejects.toThrow(
      /not set up, or was removed/
    )
  })

  it('chains to the last legacy read with a one-day overlap', async () => {
    const finishedAt = new Date('2031-01-10T08:00:00Z')
    const parent = await opsDb.importJob.create({
      data: {
        sources: ['legacy_admin', 'gmail_sales'],
        monthsBack: 12,
        budgetUsd: 25,
        status: 'finished',
        finishedAt,
        createdById: owner,
      },
      select: { id: true },
    })
    ids.push(parent.id)
    const out = await startLegacyDeltaImport(owner, {
      legacyUrl: 'postgresql://ops_import@localhost/x',
    })
    ids.push(out.id)
    expect(out.since).toBe('2031-01-09T08:00:00.000Z')
    const job = await opsDb.importJob.findUniqueOrThrow({ where: { id: out.id } })
    expect(job.kind).toBe('legacy_delta')
    expect(job.sources).toEqual(['legacy_admin'])
    expect(job.parentJobId).toBe(parent.id)
    expect(job.monthsBack).toBe(12)
    expect(job.status).toBe('draft')
    expect((job.counters as { deltaSince: string }).deltaSince).toBe(out.since)
  })
})
