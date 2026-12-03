import { parseReference } from '@indus/ops-core'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { opsDb, PrismaClient } from '@indus/ops-db'
import { localDatabaseUrl } from '../mail-send/testing/fixture'

/**
 * Board 211 on the local database (S31-T05): a known reference missing from Operations finds its history-import
 * candidate and its mail (Gmail mocked, read-only), "Import this one" needs Zoho connected, and an unknown
 * spelling gets "Did you mean" with counts.
 */
const DB_URL = localDatabaseUrl()
const SUPER = 'postgresql://postgres:postgres@localhost:54329/ops_s04'
vi.mock('@sentry/nextjs', () => ({
  captureException: () => undefined,
  withScope: () => undefined,
  addBreadcrumb: () => undefined,
}))

const ni = await import('./not-imported')
const { didYouMean, noResultsSentence } = await import('./did-you-mean')

describe.skipIf(!DB_URL)('search states · local database', () => {
  const su = new PrismaClient({ datasourceUrl: SUPER })
  const stamp = String(Date.now()).slice(-4)
  const ref = `ENQ-2019-${stamp}`
  const ids = { job: '', candidate: '', part: '', createdJob: '' }

  beforeAll(async () => {
    const job =
      (await opsDb.importJob.findFirst({ select: { id: true } })) ??
      ((ids.createdJob = (
        await opsDb.importJob.create({ data: { budgetUsd: 0 }, select: { id: true } })
      ).id),
      { id: ids.createdJob })
    if (job) {
      ids.job = job.id
      ids.candidate = (
        await opsDb.importCandidate.create({
          data: {
            jobId: job.id,
            entity: 'enquiry',
            sourceSystem: 'gmail_sales',
            sourceKey: ref,
            payload: { ref },
            confidence: 'likely',
          },
          select: { id: true },
        })
      ).id
    }
    ids.part = (
      await opsDb.part.create({
        data: { partNo: `YK${stamp}-C4`, partNoNorm: `YK${stamp}C4` },
        select: { id: true },
      })
    ).id
  })

  afterAll(async () => {
    await su.$transaction(async (t) => {
      await t.$executeRawUnsafe(`SET LOCAL session_replication_role = replica`)
      if (ids.candidate)
        await t.$executeRawUnsafe(
          `DELETE FROM ops.import_candidate WHERE id = $1::uuid`,
          ids.candidate
        )
      await t.$executeRawUnsafe(
        `DELETE FROM ops.search_document WHERE "recordId" = $1::uuid`,
        ids.part
      )
      await t.$executeRawUnsafe(`DELETE FROM ops.part WHERE id = $1::uuid`, ids.part)
    })
    await su.$disconnect()
    await opsDb.$disconnect()
  })

  it('finds the history-import candidate for a missing reference', async () => {
    if (!ids.candidate) return
    const hits = await ni.searchImportHistory(parseReference(ref)!, ref.toLowerCase())
    expect(hits.map((h) => h.id)).toContain(ids.candidate)
  })

  it('searches mail read-only and marks what is already synced', async () => {
    const list = vi.fn(async () => ({ messages: [{ id: 'g1' }] }))
    const get = vi.fn(async () => ({
      id: 'g1',
      payload: {
        headers: [
          { name: 'Subject', value: `About ${ref}` },
          { name: 'From', value: 'buyer@example.test' },
          { name: 'Date', value: 'Mon, 1 Dec 2025' },
        ],
      },
    }))
    const r = await ni.searchMailFor(ref, { gmail: () => ({ messages: { list, get } }) as never })
    if (
      (await opsDb.mailbox.count({
        where: { status: 'live', role: { in: ['client', 'supplier'] } },
      })) === 0
    )
      return
    expect(list).toHaveBeenCalledWith({ q: `"${ref}"`, maxResults: 10 })
    expect(r.hits[0]).toMatchObject({ subject: `About ${ref}`, messageId: null })
  })

  it('offers "Import this one" only for a quotation with Zoho connected', async () => {
    expect(await ni.zohoImportable(parseReference(ref)!)).toBe(false)
    const zoho = await opsDb.integrationConnection.findUnique({
      where: { provider: 'zoho_books' },
      select: { status: true },
    })
    expect(await ni.zohoImportable(parseReference('INDUS/Q26412')!)).toBe(
      zoho?.status === 'connected'
    )
  })

  it('suggests close spellings with counts', async () => {
    const s = await didYouMean(`YK${stamp}C3`)
    expect(s.map((x) => x.text)).toContain(`YK${stamp}C4`)
    expect(noResultsSentence(`YK${stamp}C3`, s)).toMatch(/^No results for ‘.*’\. Did you mean /)
    expect(noResultsSentence('zzz', [])).toBe(
      'No results for ‘zzz’. Try fewer words, or another spelling.'
    )
  })
})
