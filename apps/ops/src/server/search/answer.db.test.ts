import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { opsDb, PrismaClient } from '@indus/ops-db'
import { localDatabaseUrl } from '../mail-send/testing/fixture'

/**
 * Command-bar answers on the local database (S31-T02): a client named by an alias resolves to its company; a Helper
 * without margins gets no supplier price; the model's typed query is run by code (valid, refused, paused,
 * unsupported); the command search finds a record by a short reference form and a part by a spelling variant.
 */
const DB_URL = localDatabaseUrl()
const SUPER = 'postgresql://postgres:postgres@localhost:54329/ops_s04'
vi.mock('@sentry/nextjs', () => ({ captureException: () => undefined, withScope: () => undefined }))
vi.mock('next/cache', () => ({
  unstable_cache: (fn: () => unknown) => fn,
  revalidateTag: () => undefined,
  revalidatePath: () => undefined,
}))

const { runTypedQuery, resolveCompany, answerFor } = await import('./typed-queries')
const { answerQuestion } = await import('./answer-question')
const { searchRecords, searchPartsQuick } = await import('./command-search')

describe.skipIf(!DB_URL)('command-bar answers · local database', () => {
  const su = new PrismaClient({ datasourceUrl: SUPER })
  const stamp = String(Date.now()).slice(-6)
  const ids = { client: '', part: '' }
  const owner = {
    id: '',
    email: 'o@example.test',
    name: 'Owner',
    initials: 'O',
    role: 'owner' as const,
    canSeeMargins: true,
    canSendSupplierMail: true,
    canEditChaserRules: true,
  }
  const helper = { ...owner, role: 'helper' as const, canSeeMargins: false }

  beforeAll(async () => {
    ids.client = (
      await opsDb.company.create({
        data: {
          name: `Zephyrine Sample Trading ${stamp} LLC`,
          aliases: [`ZST${stamp}`],
          isClient: true,
        },
        select: { id: true },
      })
    ).id
    ids.part = (
      await opsDb.part.create({
        data: { partNo: `QW${stamp}-C3`, partNoNorm: `QW${stamp}C3` },
        select: { id: true },
      })
    ).id
  })

  afterAll(async () => {
    await su.$transaction(async (t) => {
      await t.$executeRawUnsafe(`SET LOCAL session_replication_role = replica`)
      await t.$executeRawUnsafe(
        `DELETE FROM ops.search_document WHERE "recordId" = ANY($1::uuid[])`,
        [ids.client, ids.part]
      )
      await t.$executeRawUnsafe(`DELETE FROM ops.company WHERE id = $1::uuid`, ids.client)
      await t.$executeRawUnsafe(`DELETE FROM ops.part WHERE id = $1::uuid`, ids.part)
    })
    await su.$disconnect()
    await opsDb.$disconnect()
  })

  it('resolves a client by an alias and runs the query', async () => {
    const r = await resolveCompany(`zst${stamp}`, 'client')
    expect(r.company?.id).toBe(ids.client)
    const q = { type: 'enquiries' as const, client: `ZST${stamp}`, limit: 5 }
    const res = await runTypedQuery(q, owner)
    expect(res.resolved.client?.name).toMatch(/Zephyrine/)
    expect(answerFor(q, res)).toBe('No enquiries match.')
  })

  it('hides supplier prices from a Helper without margins', async () => {
    const q = {
      type: 'supplier_quotes_for_part' as const,
      part: `QW${stamp} C3`,
      includeEquivalents: false,
      sort: 'newest' as const,
      limit: 2,
    }
    const res = await runTypedQuery(q, helper)
    expect(res.masked).toBe(true)
    expect(answerFor(q, res)).toBe('Prices and margins are hidden for your role.')
    const ownerRes = await runTypedQuery(q, owner)
    expect(ownerRes.resolved.partForms).toContain(`QW${stamp}C3`)
  })

  it('runs the typed query the model chose, and falls back when it cannot', async () => {
    const ok = vi.fn(async () => ({
      ok: true as const,
      value: { query: { type: 'orders' as const, late: true, limit: 3 } },
      usage: {} as never,
      costUsd: '0',
      stopReason: 'end_turn',
      model: 'm',
      attempts: 1,
      callIds: [],
    }))
    const a = await answerQuestion('which orders are late?', owner, {
      call: ok,
      paused: async () => false,
    })
    expect(a).toMatchObject({ kind: 'answer', queryText: 'orders · late only · limit 3' })
    const refused = vi.fn(async () => ({
      ok: false as const,
      reason: 'refusal' as const,
      detail: '',
      costUsd: '0',
      attempts: 2,
      callIds: [],
    }))
    expect(await answerQuestion('x?', owner, { call: refused, paused: async () => false })).toEqual(
      {
        kind: 'fallback',
        note: "I couldn't turn that into a query; showing search results.",
      }
    )
    expect(await answerQuestion('x?', owner, { call: ok, paused: async () => true })).toMatchObject(
      { kind: 'fallback' }
    )
    const unsupported = vi.fn(async () => ({
      ...(await ok()),
      value: { query: { type: 'unsupported' as const, reason: 'a forecast' } },
    }))
    expect(
      await answerQuestion('what will sell next year?', owner, {
        call: unsupported,
        paused: async () => false,
      })
    ).toEqual({
      kind: 'fallback',
      note: "I can't answer that from the records: a forecast",
    })
  })

  it('finds records by a short form and parts by a spelling variant', async () => {
    const hits = await searchRecords(`ZST${stamp}`, owner)
    expect(hits.some((h) => h.href === `/clients/${ids.client}`)).toBe(true)
    const parts = await searchPartsQuick(`qw${stamp} c3`)
    expect(parts.map((p) => p.href)).toContain(`/parts/${ids.part}`)
  })
})
