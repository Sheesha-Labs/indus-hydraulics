import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { opsDb, PrismaClient } from '@indus/ops-db'
import { localDatabaseUrl } from '../mail-send/testing/fixture'

/**
 * Seeding INDUS/Q on the local database (S21-T03, C4):
 *   - refused while the website admin's allocators are not frozen
 *   - refused when the evidence moved since the dialog opened, or a source reaches the number
 *   - the Helper cannot seed
 *   - a good seed sets the next number, records the evidence and marks cutover step 2 done and signed off
 * Stand-in freeze triggers are created on the local public schema and removed afterwards; the sequence is put
 * back unseeded so the other quotation suites still see "not set up yet".
 */
const DB_URL = localDatabaseUrl()
const SUPER = 'postgresql://postgres:postgres@localhost:54329/ops_s04'
vi.mock('@sentry/nextjs', () => ({
  captureException: () => undefined,
  captureMessage: () => undefined,
}))

const { quotationEvidence, seedQuotationSequence } = await import('./quotation-seed')
const { peek } = await import('./allocate')

const OBS_VALUE = 990_001

describe.skipIf(!DB_URL)('INDUS/Q seed · local database', () => {
  const su = new PrismaClient({ datasourceUrl: SUPER })
  let owner = { id: '', role: 'owner' }
  let helper = { id: '', role: 'helper' }
  let madeCounters = false

  const unseed = async () => {
    await su.$executeRawUnsafe(
      `UPDATE ops.number_sequence SET "seededAt" = NULL, "seededById" = NULL, "seedEvidence" = NULL, "continuityStatus" = 'unseeded' WHERE key = 'quotation'`
    )
    await su.$executeRawUnsafe(`DELETE FROM ops.number_counter WHERE "sequenceKey" = 'quotation'`)
  }
  const unfreeze = async () => {
    for (const [t, tg] of [
      ['quotes', 'quotes_numbering_moved'],
      ['enquiries', 'enquiries_numbering_moved'],
      ['counters', 'counters_numbering_moved'],
    ])
      await su.$executeRawUnsafe(`DROP TRIGGER IF EXISTS ${tg} ON public.${t}`)
  }
  /** The website's freeze (packages/db migration, held for the cutover): the three triggers, as stand-ins. */
  const freeze = async () => {
    await su.$executeRawUnsafe(
      `CREATE OR REPLACE FUNCTION public.raise_numbering_moved() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION '%', TG_ARGV[0]; END $$`
    )
    for (const [t, tg] of [
      ['quotes', 'quotes_numbering_moved'],
      ['enquiries', 'enquiries_numbering_moved'],
      ['counters', 'counters_numbering_moved'],
    ])
      await su.$executeRawUnsafe(
        `CREATE TRIGGER ${tg} BEFORE INSERT ON public.${t} FOR EACH ROW EXECUTE FUNCTION public.raise_numbering_moved('moved')`
      )
  }

  beforeAll(async () => {
    owner = {
      id: (await opsDb.user.findFirstOrThrow({ where: { role: 'owner', status: 'active' } })).id,
      role: 'owner',
    }
    helper = {
      id: (await opsDb.user.findFirstOrThrow({ where: { role: 'helper', status: 'active' } })).id,
      role: 'helper',
    }
    const seq = await opsDb.numberSequence.findUniqueOrThrow({ where: { key: 'quotation' } })
    if (seq.seededAt) throw new Error('quotation is seeded locally; the suite expects it unseeded')
    const c = await su.$queryRawUnsafe<Array<{ t: string | null }>>(
      `SELECT to_regclass('public.counters')::text AS t`
    )
    if (!c[0]?.t) {
      await su.$executeRawUnsafe(
        `CREATE TABLE public.counters ("scope" text NOT NULL, "year" int NOT NULL, "value" int NOT NULL DEFAULT 0, "updatedAt" timestamptz NOT NULL DEFAULT now(), PRIMARY KEY ("scope", "year"))`
      )
      madeCounters = true
    }
    await su.$executeRawUnsafe(
      `UPDATE ops.checklist_item SET status = 'todo', "doneById" = NULL, "doneAt" = NULL, "signedOffById" = NULL, "signedOffAt" = NULL, evidence = NULL, "startedAt" = NULL WHERE checklist = 'cutover' AND key = 'numbering'`
    )
    await su.$executeRawUnsafe(
      `INSERT INTO ops.external_number_observation ("sequenceKey", formatted, value, scope, source, "sourceRef", "observedAt") VALUES ('quotation', 'INDUS/Q${OBS_VALUE}', ${OBS_VALUE}, '', 'gmail_sent', 's21-seed-test', now()) ON CONFLICT DO NOTHING`
    )
  })

  afterAll(async () => {
    await unseed()
    await unfreeze()
    if (madeCounters) await su.$executeRawUnsafe(`DROP TABLE IF EXISTS public.counters`)
    await su.$executeRawUnsafe(
      `DELETE FROM ops.external_number_observation WHERE "sourceRef" = 's21-seed-test'`
    )
    await su.$executeRawUnsafe(
      `UPDATE ops.checklist_item SET status = 'todo', "doneById" = NULL, "doneAt" = NULL, "signedOffById" = NULL, "signedOffAt" = NULL, evidence = NULL, "startedAt" = NULL WHERE checklist = 'cutover' AND key = 'numbering'`
    )
    await su.$disconnect()
    await opsDb.$disconnect()
  })

  it('is refused while the website admin can still issue numbers', async () => {
    const ev = await quotationEvidence()
    expect(ev.frozen).toBe(false)
    expect(ev.max).toBeGreaterThanOrEqual(OBS_VALUE)
    await expect(
      seedQuotationSequence(owner, { next: ev.proposed, evidenceHash: ev.hash })
    ).rejects.toThrow(/can still issue INDUS\/Q/)
  })

  it('checks the evidence, the number and the person', async () => {
    await freeze()
    const ev = await quotationEvidence()
    expect(ev.frozen).toBe(true)
    await expect(
      seedQuotationSequence(helper, { next: ev.proposed, evidenceHash: ev.hash })
    ).rejects.toThrow(/Only the Owner/)
    await expect(
      seedQuotationSequence(owner, { next: ev.proposed, evidenceHash: 'stale0000' })
    ).rejects.toThrow(/evidence changed/)
    await expect(
      seedQuotationSequence(owner, { next: ev.max, evidenceHash: ev.hash })
    ).rejects.toThrow(/already been used/)
  })

  it('seeds INDUS/Q and marks cutover step 2 done and signed off', async () => {
    const ev = await quotationEvidence()
    const next = ev.proposed + 4
    expect(await seedQuotationSequence(owner, { next, evidenceHash: ev.hash })).toEqual({
      formatted: `INDUS/Q${next}`,
    })
    // The counter starts at the confirmed number (peek would first hand back a released number left by other suites).
    const counter = await su.$queryRawUnsafe<Array<{ n: bigint }>>(
      `SELECT "nextValue" AS n FROM ops.number_counter WHERE "sequenceKey" = 'quotation' AND scope = ''`
    )
    expect(Number(counter[0]?.n)).toBe(next)
    expect(await peek(opsDb, 'quotation', '')).not.toBeNull()
    const seq = await opsDb.numberSequence.findUniqueOrThrow({ where: { key: 'quotation' } })
    expect((seq.seedEvidence as { confirmed: number; hash: string }).confirmed).toBe(next)
    const step = await opsDb.checklistItem.findFirstOrThrow({
      where: { checklist: 'cutover', key: 'numbering' },
    })
    expect(step.status).toBe('done')
    expect(step.signedOffById).toBe(owner.id)
    await expect(
      seedQuotationSequence(owner, { next: next + 1, evidenceHash: ev.hash })
    ).rejects.toThrow(/already seeded/)
  })
})
