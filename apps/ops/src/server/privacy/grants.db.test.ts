import { afterAll, describe, expect, it } from 'vitest'
import { PrismaClient } from '@indus/ops-db'
import { localDatabaseUrl } from '../mail-send/testing/fixture'

/**
 * S37-T01 (security review SR-04) on the local database, as the migration role: the checks the review ran
 * read-only against production, kept as a test so the next migration that forgets `REVOKE ... FROM PUBLIC` on a
 * function, or a table without RLS, fails here. Skips without a local DB.
 */
const SUPER = 'postgresql://postgres:postgres@localhost:54329/ops_s04'
const RUN = Boolean(localDatabaseUrl())
const APPEND_ONLY = [
  'activity_event',
  'ai_call',
  'assistant_action_event',
  'auth_event',
  'share_link_event',
  'zoho_sync_log',
]

describe.skipIf(!RUN)('ops grants and roles · local database', () => {
  const db = new PrismaClient({ datasourceUrl: SUPER })

  afterAll(async () => {
    await db.$disconnect()
  })
  const rows = <T>(sql: string) => db.$queryRawUnsafe<T[]>(sql)

  it('every ops table has row-level security', async () => {
    const r = await rows<{ relname: string }>(
      `SELECT c.relname FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
       WHERE n.nspname = 'ops' AND c.relkind IN ('r', 'p') AND NOT c.relrowsecurity`
    )
    expect(r.map((x) => x.relname)).toEqual([])
  })

  it('no table, schema or function privilege for PUBLIC, anon or authenticated', async () => {
    const tables = await rows<{ t: string }>(
      `SELECT grantee || ' ' || privilege_type || ' ' || table_name AS t
       FROM information_schema.role_table_grants
       WHERE table_schema = 'ops' AND grantee IN ('anon', 'authenticated', 'PUBLIC')`
    )
    expect(tables).toEqual([])
    const fns = await rows<{ proname: string }>(
      `SELECT p.proname FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
       WHERE n.nspname = 'ops' AND EXISTS (
         SELECT 1 FROM aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a WHERE a.grantee = 0
       )`
    )
    expect(fns.map((f) => f.proname)).toEqual([])
    const schema = await rows<{ grantee: string }>(
      `SELECT a.grantee::text AS grantee
       FROM pg_namespace n, aclexplode(coalesce(n.nspacl, acldefault('n', n.nspowner))) a
       WHERE n.nspname = 'ops' AND (a.grantee = 0 OR a.grantee IN (
         SELECT oid FROM pg_roles WHERE rolname IN ('anon', 'authenticated')))`
    )
    expect(schema).toEqual([])
  })

  it('append-only tables give ops_app INSERT and SELECT only, behind their guard trigger', async () => {
    const r = await rows<{ table_name: string; privs: string; triggers: number }>(
      `SELECT c.relname AS table_name,
         (SELECT string_agg(privilege_type, ',' ORDER BY privilege_type) FROM information_schema.role_table_grants g
           WHERE g.table_schema = 'ops' AND g.table_name = c.relname AND g.grantee = 'ops_app') AS privs,
         (SELECT count(*)::int FROM pg_trigger t WHERE t.tgrelid = c.oid AND NOT t.tgisinternal) AS triggers
       FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
       WHERE n.nspname = 'ops' AND c.relname IN (${APPEND_ONLY.map((t) => `'${t}'`).join(',')})
       ORDER BY 1`
    )
    expect(r.map((x) => x.table_name)).toEqual(APPEND_ONLY)
    for (const t of r) {
      expect(t.privs, t.table_name).toBe('INSERT,SELECT')
      expect(t.triggers, t.table_name).toBeGreaterThanOrEqual(1)
    }
  })

  it('ops_app and ops_maint: no elevated attribute, the connection budget and their timeouts', async () => {
    const r = await rows<{
      rolname: string
      elevated: boolean
      rolconnlimit: number
      config: string
    }>(
      `SELECT rolname, (rolsuper OR rolbypassrls OR rolcreaterole OR rolcreatedb) AS elevated, rolconnlimit,
         array_to_string(rolconfig, ' ') AS config
       FROM pg_roles WHERE rolname IN ('ops_app', 'ops_maint') ORDER BY rolname`
    )
    expect(r.map((x) => [x.rolname, x.elevated, x.rolconnlimit])).toEqual([
      ['ops_app', false, 15],
      ['ops_maint', false, 2],
    ])
    expect(r[0]!.config).toContain('statement_timeout=15s')
    expect(r[0]!.config).toContain('search_path=ops')
  })
})
