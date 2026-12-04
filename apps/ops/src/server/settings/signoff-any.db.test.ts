import { afterAll, describe, expect, it, vi } from 'vitest'
import { opsDb, PrismaClient } from '@indus/ops-db'
import { localDatabaseUrl } from '../mail-send/testing/fixture'

/**
 * Sign-off across tables (S34-T01): every ops table with a signoffStatus column is in ops.signoff_awaiting and in
 * SIGNOFF_TABLES; an awaiting row is listed with its page; the Owner confirms it (activity written, no longer
 * listed); a Helper is refused. Status lines come from the local data.
 */
const DB_URL = localDatabaseUrl()
const SUPER = 'postgresql://postgres:postgres@localhost:54329/ops_s04'
vi.mock('@sentry/nextjs', () => ({ captureException: () => undefined, withScope: () => undefined }))
vi.mock('next/cache', () => ({
  unstable_cache: (fn: () => unknown) => fn,
  revalidateTag: () => undefined,
  revalidatePath: () => undefined,
}))

const { confirmSignoffAny, listAwaitingAll, SIGNOFF_TABLE_NAMES } = await import('./signoff-any')
const { getSettingsStatus } = await import('./status')

describe.skipIf(!DB_URL)('sign-off across tables · local database', () => {
  const su = new PrismaClient({ datasourceUrl: SUPER })
  let ownerUser: { id: string; role: 'owner' } & Record<string, unknown>
  let clauseId = ''

  afterAll(async () => {
    if (clauseId)
      await su.$executeRawUnsafe(
        `UPDATE ops.terms_clause SET "signoffStatus" = 'awaiting', "signedOffById" = NULL, "signedOffAt" = NULL WHERE id = $1::uuid`,
        clauseId
      )
    await su.$disconnect()
    await opsDb.$disconnect()
  })

  it('covers every table that carries signoffStatus', async () => {
    const cols = await su.$queryRawUnsafe<Array<{ table_name: string }>>(
      `SELECT table_name FROM information_schema.columns
        WHERE table_schema = 'ops' AND column_name = 'signoffStatus'
          AND table_name IN (SELECT table_name FROM information_schema.tables WHERE table_schema = 'ops' AND table_type = 'BASE TABLE')
        ORDER BY 1`
    )
    const tables = cols.map((c) => c.table_name)
    expect([...SIGNOFF_TABLE_NAMES].sort()).toEqual(tables)
    const [def] = await su.$queryRawUnsafe<Array<{ d: string }>>(
      `SELECT pg_get_viewdef('ops.signoff_awaiting'::regclass) AS d`
    )
    for (const t of tables)
      expect({
        t,
        inView:
          def!.d.includes(`ops.${t} `) ||
          def!.d.includes(`FROM ops.${t}`) ||
          def!.d.includes(`${t} `),
      }).toEqual({ t, inView: true })
  })

  it('lists an awaiting row with its page, and the Owner confirms it', async () => {
    const u = await opsDb.user.findFirstOrThrow({
      where: { role: 'owner', status: 'active' },
      orderBy: { createdAt: 'asc' },
    })
    ownerUser = { ...u, role: 'owner' } as never
    const rows = await listAwaitingAll()
    const clause = rows.find((r) => r.sourceTable === 'terms_clause')
    expect(clause).toBeDefined()
    expect(clause!.href).toBe('/settings/terms')
    clauseId = clause!.rowKey
    const setting = rows.find(
      (r) => r.sourceTable === 'settings_entry' && r.rowKey === 'pricing.defaults'
    )
    if (setting) expect(setting.href).toBe('/settings/pricing#pricing-defaults')
    await expect(
      confirmSignoffAny({ sourceTable: 'terms_clause', rowKey: clauseId }, {
        ...ownerUser,
        role: 'helper',
      } as never)
    ).rejects.toThrow()
    expect(
      await confirmSignoffAny({ sourceTable: 'terms_clause', rowKey: clauseId }, ownerUser as never)
    ).toEqual({ confirmed: true })
    expect(
      await confirmSignoffAny({ sourceTable: 'terms_clause', rowKey: clauseId }, ownerUser as never)
    ).toEqual({ confirmed: false })
    expect(
      (await listAwaitingAll()).some(
        (r) => r.sourceTable === 'terms_clause' && r.rowKey === clauseId
      )
    ).toBe(false)
    expect(
      await opsDb.activityEvent.count({
        where: { kind: 'settings_signoff', field: 'terms_clause', actorId: u.id },
      })
    ).toBeGreaterThan(0)
  })

  it('reads one status line per section', async () => {
    const lines = await getSettingsStatus()
    expect(lines.map((l) => l.title)).toEqual([
      'Company',
      'People',
      'Mail',
      'Assistant',
      'Selling',
      'Documents',
      'Intake',
      'Integrations',
      'Data',
    ])
    expect(lines.find((l) => l.key === 'selling')!.text).toMatch(
      /^Margin \d+(\.\d+)?%, floor \d+(\.\d+)?%/
    )
    expect(lines.find((l) => l.key === 'data')!.text).toMatch(/retention \d+ years$/)
  })
})
