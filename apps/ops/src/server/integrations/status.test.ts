import { describe, expect, it, vi } from 'vitest'
import type { IntegrationFacts } from './status'

vi.mock('@indus/ops-db', () => ({ opsDb: {} }))
const { cardsFrom, fxStale } = await import('./status')

const base = (o: Partial<IntegrationFacts> = {}): IntegrationFacts => ({
  now: new Date('2026-12-07T11:00:00+04:00'),
  mailboxes: [
    {
      address: 'sales@example.test',
      role: 'client',
      status: 'live',
      lastSync: '2026-12-07T06:55:00Z',
    },
    {
      address: 'purchase@example.test',
      role: 'supplier',
      status: 'live',
      lastSync: '2026-12-07T06:50:00Z',
    },
  ],
  zoho: { status: 'connected', lastSyncAt: '2026-12-07T06:55:00Z', errorCount: 0, lastError: null },
  website: { route: 'ops', lastSubmissionAt: '2026-12-07T05:00:00Z' },
  fx: { rateDate: '2026-12-07', fetchedAt: '2026-12-07T02:02:00Z' },
  anthropic: {
    lastOkAt: '2026-12-07T06:59:00Z',
    calls24h: 100,
    errors24h: 2,
    spentUsd: 62,
    limitUsd: 150,
    checkedStatus: 'connected',
  },
  resend: { lastSystemAt: '2026-12-07T04:00:00Z', failed7d: 0 },
  holidays: [],
  weekends: { default: [6, 0], byCountry: { AE: [6, 0] } },
  ...o,
})

describe('integration cards', () => {
  it('maps six healthy connections', () => {
    const cards = cardsFrom(base())
    expect(cards.map((c) => [c.key, c.state])).toEqual([
      ['google', 'connected'],
      ['zoho', 'connected'],
      ['website', 'connected'],
      ['fx', 'connected'],
      ['anthropic', 'connected'],
      ['resend', 'connected'],
    ])
    expect(cards[0]!.lines[0]).toBe('sales@example.test · live · synced 5 min ago')
    expect(cards[4]!.lines).toEqual([
      'Last answer 1 min ago · 2% errors in 24 h',
      'USD 62 of 150 this month',
    ])
  })

  it('FX is stale only after 10:00 on a working day with no rate for today', () => {
    expect(fxStale(base({ fx: { rateDate: '2026-12-04', fetchedAt: null } }))).toBe(true)
    expect(
      fxStale(
        base({
          now: new Date('2026-12-07T09:30:00+04:00'),
          fx: { rateDate: '2026-12-04', fetchedAt: null },
        })
      )
    ).toBe(false)
    expect(
      fxStale(
        base({
          now: new Date('2026-12-05T12:00:00+04:00'),
          fx: { rateDate: '2026-12-04', fetchedAt: null },
        })
      )
    ).toBe(false)
    expect(
      fxStale(
        base({
          holidays: [{ country: 'AE', date: '2026-12-07', kind: 'public_holiday' }],
          fx: { rateDate: '2026-12-04', fetchedAt: null },
        })
      )
    ).toBe(false)
  })

  it('flags errors and offers recovery', () => {
    const c = cardsFrom(
      base({
        mailboxes: [
          {
            address: 'sales@example.test',
            role: 'client',
            status: 'token_expired',
            lastSync: null,
          },
        ],
        zoho: { status: 'connected', lastSyncAt: null, errorCount: 1, lastError: 'x' },
        anthropic: {
          lastOkAt: null,
          calls24h: 10,
          errors24h: 5,
          spentUsd: null,
          limitUsd: null,
          checkedStatus: null,
        },
        resend: { lastSystemAt: null, failed7d: 2 },
      })
    )
    expect(c.find((x) => x.key === 'google')).toMatchObject({
      state: 'error',
      reconnect: '/settings/mailboxes',
    })
    expect(c.find((x) => x.key === 'zoho')).toMatchObject({
      state: 'error',
      reconnect: '/settings/accounting',
    })
    expect(c.find((x) => x.key === 'anthropic')!.state).toBe('error')
    expect(c.find((x) => x.key === 'resend')!.state).toBe('error')
  })
})
