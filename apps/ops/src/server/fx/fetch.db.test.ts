import { describe, expect, it, vi } from 'vitest'
import { opsDb } from '@indus/ops-db'
import { localDatabaseUrl } from '../mail-send/testing/fixture'

/**
 * S15-T02 on the local database: the 06:00 fetch stores the day's rates with their unit and raw hash; the 08:00
 * run does nothing once today is stored; a weekend is skipped; a 12 % EUR move keeps yesterday's EUR, marked
 * stale, and alerts; a non-200 page (a bot challenge) is a failed attempt, nothing stored. Rates are insert-only
 * for ops_app, so each run uses its own invented far-future dates.
 */
const DB_URL = localDatabaseUrl()
const captured: string[] = []
vi.mock('@sentry/nextjs', () => ({
  captureException: () => undefined,
  captureMessage: (m: string) => void captured.push(m),
  withScope: () => undefined,
}))
vi.mock('next/cache', () => ({
  unstable_cache: (fn: () => unknown) => fn,
  revalidateTag: () => undefined,
  revalidatePath: () => undefined,
}))

const { fetchCbuae } = await import('./fetch')

/** A Tuesday far away, different every run: yyyy-03-dd. */
const YEAR = 2100 + Math.floor(Math.random() * 600)
function tuesdayIn(year: number): string {
  for (let d = 1; d <= 7; d++) {
    const dt = new Date(Date.UTC(year, 2, d))
    if (dt.getUTCDay() === 2) return dt.toISOString().slice(0, 10)
  }
  throw new Error('no tuesday')
}
const DAY1 = tuesdayIn(YEAR)
const DAY2 = new Date(Date.parse(`${DAY1}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10)
const dubai = (date: string, hh: string) => new Date(`${date}T${hh}:05:00+04:00`)
const page = (date: string, eur: string) => {
  const [y, m, d] = date.split('-')
  return `<p>Last updated: ${d}-${m}-${y}</p><table><tr><td>US Dollar</td><td>3.6725</td></tr><tr><td>Euro</td><td>${eur}</td></tr><tr><td>Japanese Yen (100)</td><td>2.4120</td></tr></table>`
}
const ok = (body: string) => async () => ({ status: 200, body })

describe.skipIf(!DB_URL)('ops.fx.fetch · local database', () => {
  it('06:00 stores the day with unit and hash; 08:00 does nothing once stored', async () => {
    const r = await fetchCbuae('06', {
      now: dubai(DAY1, '06'),
      fetchHtml: ok(page(DAY1, '3.9810')),
    })
    expect(r).toMatchObject({ status: 'stored', rateDate: DAY1, stored: ['USD', 'EUR', 'JPY'] })
    const jpy = await opsDb.fxRate.findFirstOrThrow({
      where: { currency: 'JPY', rateDate: new Date(`${DAY1}T00:00:00Z`), source: 'cbuae' },
    })
    expect([jpy.quoteUnit, jpy.printedRate?.toString(), jpy.rateToAed.toString()]).toEqual([
      100,
      '2.412',
      '0.02412',
    ])
    expect(jpy.rawSha256).toMatch(/^[0-9a-f]{64}$/)
    const fetchHtml = vi.fn(ok(page(DAY1, '3.9810')))
    const again = await fetchCbuae('08', { now: dubai(DAY1, '08'), fetchHtml })
    expect(again).toMatchObject({ status: 'unchanged', reason: 'already stored today' })
    expect(fetchHtml).not.toHaveBeenCalled()
  })

  it('a 12 % EUR move keeps yesterday’s EUR, marked stale, and alerts', async () => {
    const r = await fetchCbuae('06', {
      now: dubai(DAY2, '06'),
      fetchHtml: ok(page(DAY2, '4.4600')),
    })
    expect(r.status).toBe('stored')
    if (r.status !== 'stored') return
    expect(r.stored).toEqual(['USD', 'JPY'])
    expect(r.failed).toEqual([
      expect.objectContaining({ currency: 'EUR', ok: false, reason: 'day_move' }),
    ])
    const eur1 = await opsDb.fxRate.findFirstOrThrow({
      where: { currency: 'EUR', rateDate: new Date(`${DAY1}T00:00:00Z`), source: 'cbuae' },
    })
    expect(eur1.stale).toBe(true)
    expect(captured.some((m) => m.includes('EUR'))).toBe(true)
    const a = await opsDb.fxFetchAttempt.findUniqueOrThrow({ where: { id: r.attemptId } })
    expect(a).toMatchObject({ slot: '06', status: 'stored', rowsStored: 2 })
  })

  it('a Saturday is skipped', async () => {
    const sat = new Date(Date.parse(`${DAY1}T00:00:00Z`) + 4 * 86_400_000)
      .toISOString()
      .slice(0, 10)
    const fetchHtml = vi.fn(ok(''))
    const r = await fetchCbuae('06', { now: dubai(sat, '06'), fetchHtml })
    expect(r.status).toBe('skipped_holiday')
    expect(fetchHtml).not.toHaveBeenCalled()
  })

  it('a bot challenge page is a failed attempt; nothing stored', async () => {
    const day = new Date(Date.parse(`${DAY1}T00:00:00Z`) + 7 * 86_400_000)
      .toISOString()
      .slice(0, 10)
    const r = await fetchCbuae('06', {
      now: dubai(day, '06'),
      fetchHtml: async () => ({ status: 403, body: '<title>Just a moment...</title> challenge' }),
    })
    expect(r).toMatchObject({ status: 'failed', error: 'HTTP 403 (bot challenge)' })
    expect(await opsDb.fxRate.count({ where: { rateDate: new Date(`${day}T00:00:00Z`) } })).toBe(0)
  })
})
