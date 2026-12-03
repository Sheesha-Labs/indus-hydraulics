import { afterAll, describe, expect, it } from 'vitest'
import { Prisma, PrismaClient } from './index'

/**
 * Every scalar field of every Prisma model has its column in the local database (S28 hotfix). A field put on the
 * wrong model compiles, passes the unit tests and the migration applies; in production the client then selects a
 * column that does not exist and every read of that model that takes all scalars fails (P2022). This catches it
 * against the local database the migrations were applied to.
 *
 *   DATABASE_URL="postgresql://…@localhost:54329/<db>?schema=ops" bun test src/schema-columns.test.ts
 */
function localUrl(): string | undefined {
  const raw = process.env.DATABASE_URL
  if (!raw) return undefined
  try {
    return ['localhost', '127.0.0.1', '[::1]'].includes(new URL(raw).hostname) ? raw : undefined
  } catch {
    return undefined
  }
}

const URL_ = localUrl()

describe.skipIf(!URL_)('schema vs database · every scalar field has its column', () => {
  const db = URL_ ? new PrismaClient({ datasources: { db: { url: URL_ } } }) : null

  afterAll(async () => {
    await db?.$disconnect()
  })

  it('finds no model field without a column', async () => {
    const rows = await db!.$queryRawUnsafe<Array<{ table_name: string; column_name: string }>>(
      `SELECT table_name, column_name FROM information_schema.columns WHERE table_schema = 'ops'`
    )
    const have = new Set(rows.map((r) => `${r.table_name}.${r.column_name}`))
    const tables = new Set(rows.map((r) => r.table_name))
    const missing: string[] = []
    for (const m of Prisma.dmmf.datamodel.models) {
      const table = m.dbName ?? m.name
      if (!tables.has(table)) continue // views and tables of other schemas
      for (const f of m.fields) {
        if (f.kind === 'object') continue
        const column = f.dbName ?? f.name
        if (!have.has(`${table}.${column}`))
          missing.push(`${m.name}.${f.name} (${table}.${column})`)
      }
    }
    expect(missing).toEqual([])
  })
})
