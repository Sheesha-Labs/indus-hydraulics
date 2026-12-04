import { afterAll, describe, expect, it, vi } from 'vitest'
import { opsDb } from '@indus/ops-db'
import type { Fact } from '@indus/ops-core'
import { localDatabaseUrl } from '../../server/mail-send/testing/fixture'

/**
 * A stored report note resolves in Why? (S33-T03): the insight is the title, its cited facts are the reasons, each
 * fact's drill is a source and the History row names the prompt; a note made for margins is hidden from a Helper
 * without them; storing the same facts twice keeps one row.
 */
const DB_URL = localDatabaseUrl()
vi.mock('@sentry/nextjs', () => ({ captureException: () => undefined, withScope: () => undefined }))
vi.mock('next/cache', () => ({ unstable_cache: (fn: () => unknown) => fn, revalidateTag: () => undefined }))
vi.mock('../../inngest/emit', () => ({ emitEvent: async () => true }))

const { storeInsights } = await import('../../server/reports/insights')
const { getWhy } = await import('../why')

describe.skipIf(!DB_URL)('report insight · Why?', () => {
  const stamp = String(Date.now())
  const FACTS: Fact[] = [
    {
      id: 'loss.price.count',
      text: '14 losses were on price',
      values: [{ key: 'count', value: 14, display: '14' }],
      drill: { label: 'Lost enquiries', href: '/enquiries?stage=lost&reason=price' },
      weight: 5,
    },
  ]
  const scope = { report: 'winloss' as const, periodKey: `t${stamp}`, scopeKey: 'owner:margins' }
  let id = ''

  afterAll(async () => {
    await opsDb.reportInsight.deleteMany({ where: { periodKey: scope.periodKey } })
    await opsDb.$disconnect()
  })

  it('resolves the insight with its facts, sources and history', async () => {
    id = await storeInsights({ ...scope, facts: FACTS, insights: [{ text: 'Price caused 14 losses.', factIds: ['loss.price.count'] }], aiCallId: null })
    expect(await storeInsights({ ...scope, facts: FACTS, insights: [], aiCallId: null })).toBe(id)
    const v = await getWhy(`ri_${id}~i1`, { role: 'owner', canSeeMargins: true })
    expect(v).toMatchObject({
      eyebrow: 'Why? · Report insight',
      title: 'Price caused 14 losses.',
      reasons: [{ text: '14 losses were on price.' }],
      footnote: 'report_insights@1',
    })
    expect(v!.spans[0]).toMatchObject({ openHref: '/enquiries?stage=lost&reason=price', doc: 'Lost enquiries' })
    expect(v!.history[0]!.note).toBe('Written with report_insights@1 from 1 facts')
    expect(await getWhy(`ri_${id}~i2`, { role: 'owner', canSeeMargins: true })).toBeNull()
  })

  it('hides a margins note from a Helper without margins', async () => {
    expect(await getWhy(`ri_${id}~i1`, { role: 'helper', canSeeMargins: false })).toBeNull()
  })
})
