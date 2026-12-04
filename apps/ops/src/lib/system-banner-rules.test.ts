import { orderBanners } from '@indus/ops-ui/status'
import { describe, expect, it } from 'vitest'
import { bannerSpecs, lagText, zohoMessageText, type BannerMailbox } from './system-banner-rules'

const NOW = new Date('2026-11-23T06:00:00Z') // 10:00 GST
const box = (over: Partial<BannerMailbox>): BannerMailbox => ({
  id: 'm1',
  address: 'sales@example.test',
  role: 'client',
  status: 'live',
  brokenAt: null,
  pausedAt: null,
  pausedByInitials: null,
  lastSuccessfulSyncAt: new Date(NOW.getTime() - 60_000),
  backfillPhase: null,
  heldForCap: 0,
  failedRecently: 0,
  sentToday: 0,
  dailySendCap: 40,
  ...over,
})
const specs = (
  mailboxes: BannerMailbox[],
  pause: {
    pausedAt: string
    byInitials: string | null
    byYou?: boolean
    canResume?: boolean
  } | null = null
) => bannerSpecs({ mailboxes, assistantPause: pause, capReset: '04:00', now: NOW })

describe('board 89 banners', () => {
  it('a healthy mailbox raises nothing', () => {
    expect(specs([box({})])).toEqual([])
  })

  it('token expired or revoked: disconnected at a time, Reconnect, the role’s mail', () => {
    const [s] = specs([
      box({ status: 'token_expired', brokenAt: new Date('2026-11-23T05:12:00Z') }),
    ])
    expect(s).toMatchObject({
      kind: 'mailbox-disconnected',
      tone: 'bad',
      title: 'sales@ disconnected 09:12.',
      text: 'The Assistant can’t read or send client mail.',
      action: { label: 'Reconnect', href: '/settings/mailboxes' },
    })
    expect(
      specs([box({ status: 'revoked', role: 'supplier', address: 'purchase@example.test' })])[0]
        ?.text
    ).toBe('The Assistant can’t read or send supplier mail.')
  })

  it('behind: the lag in words, checking every 5 minutes', () => {
    const [s] = specs([
      box({
        address: 'purchase@example.test',
        lastSuccessfulSyncAt: new Date(NOW.getTime() - 2 * 3_600_000),
      }),
    ])
    expect(s).toMatchObject({ kind: 'sync-delayed', title: 'purchase@ is 2 hours behind.' })
    expect(s?.text).toContain('Checking every 5 minutes.')
    expect([lagText(0.4), lagText(45), lagText(60), lagText(150)]).toEqual([
      '1 minute',
      '45 minutes',
      '1 hour',
      '3 hours',
    ])
  })

  it('limit reached: Operations’ own limit, sends queued, resumes 04:00 GST', () => {
    const [s] = specs([box({ heldForCap: 6, sentToday: 40 })])
    expect(s).toMatchObject({
      kind: 'limit-reached',
      title: 'sales@ reached its daily sending limit.',
      text: '6 sends are queued. Sending resumes at 04:00 GST.',
    })
    expect(s?.title).not.toMatch(/Google/)
  })

  it('a failed send, a paused mailbox, the slow past-mail read (C33 copy)', () => {
    expect(specs([box({ failedRecently: 1 })])[0]).toMatchObject({
      kind: 'send-failed',
      title: 'A message failed to send.',
    })
    // S05-T07: a bounce fills the same slot (board 89 banner 4); the send itself stays 'sent'.
    expect(specs([box({ bouncedRecently: 1, bouncedTo: 'buyer@example.test' })])[0]).toMatchObject({
      kind: 'send-failed',
      title: 'Email to buyer@example.test bounced.',
    })
    expect(specs([box({ failedRecently: 1, bouncedRecently: 2 })])[0]).toMatchObject({
      title: '3 messages failed to send.',
    })
    expect(
      specs([
        box({
          status: 'paused',
          pausedAt: new Date('2026-11-23T04:50:00Z'),
          pausedByInitials: 'KB',
        }),
      ])[0]
    ).toMatchObject({
      kind: 'mailbox-paused',
      title: 'sales@ reading is paused since 08:50 by KB.',
      text: 'New mail waits in Gmail; nothing is sent from sales@.',
      action: { label: 'Resume' },
    })
    const slow = specs([box({ status: 'backfill_paused' })])[0]
    expect(slow?.kind).toBe('backfill-paused')
    expect(`${slow?.title} ${slow?.text}`).not.toMatch(/quota|04:00/)
    expect(slow?.text).toBe('New mail is still read live.')
  })

  it('one banner shows: the most severe first, the rest behind "+n more"', () => {
    const all = specs(
      [
        box({ id: 'a', status: 'backfill_paused' }),
        box({
          id: 'b',
          address: 'purchase@example.test',
          heldForCap: 2,
          sentToday: 80,
          dailySendCap: 80,
        }),
        box({
          id: 'c',
          address: 'accounts@example.test',
          role: 'read_only',
          status: 'disconnected',
        }),
      ],
      { pausedAt: '2026-11-23T05:00:00Z', byInitials: 'KB' }
    )
    const ordered = orderBanners(
      all.map((s) => ({ kind: s.kind, props: { tone: s.tone, children: s.text } }))
    )
    expect(ordered.map((b) => b.kind)).toEqual([
      'mailbox-disconnected',
      'assistant-paused',
      'limit-reached',
      'backfill-paused',
    ])
    expect(all.find((s) => s.kind === 'mailbox-disconnected')?.text).toBe(
      'The Assistant can’t read this mailbox.'
    )
  })

  it('Assistant paused (board 102 state 2): by you with Resume for the Owner; by KB, no Resume, for the Helper', () => {
    expect(
      specs([], {
        pausedAt: '2026-11-23T04:50:00Z',
        byInitials: 'KB',
        byYou: true,
        canResume: true,
      })[0]
    ).toMatchObject({
      kind: 'assistant-paused',
      title: 'Assistant paused by you at 08:50.',
      text: 'Nothing is read or sent until you resume. Mail keeps arriving in Gmail.',
      resume: true,
    })
    const helper = specs([], { pausedAt: '2026-11-23T04:50:00Z', byInitials: 'KB' })[0]
    expect(helper).toMatchObject({
      title: 'Assistant paused by KB at 08:50.',
      text: 'Nothing is read or sent until it resumes. Mail keeps arriving in Gmail.',
    })
    expect(helper?.resume).toBeUndefined()
  })
})

describe('board 102 banners (S07-T04)', () => {
  it('a reached budget: research paused or everything stopped, Raise limit for the Owner', () => {
    const paused = bannerSpecs({
      mailboxes: [],
      assistantPause: null,
      capReset: '04:00',
      now: NOW,
      budget: { state: 'research_paused', canRaise: true },
    })[0]
    expect(paused).toMatchObject({
      kind: 'budget-reached',
      tone: 'warn',
      title: 'Research paused: the monthly AI budget is reached.',
      action: { label: 'Raise limit', href: '/assistant/cost' },
    })
    const stop = bannerSpecs({
      mailboxes: [],
      assistantPause: null,
      capReset: '04:00',
      now: NOW,
      budget: { state: 'hard_stop', canRaise: false },
    })[0]
    expect(stop?.title).toBe('Assistant stopped: the monthly AI budget is reached.')
    expect(stop?.action).toBeUndefined()
  })

  it('a disconnected mailbox says the other one still runs', () => {
    const [s] = specs([
      box({ status: 'token_expired' }),
      box({ id: 'p', address: 'purchase@example.test', role: 'supplier' }),
    ])
    expect(s?.text).toBe('The Assistant can’t read or send client mail. purchase@ still runs.')
  })
})

describe('board 238 banner (S19-T06)', () => {
  const run = (
    intake: { notReaching: boolean; testFailed: boolean; quietHours: number | null } | null
  ) => bannerSpecs({ mailboxes: [], assistantPause: null, capReset: '04:00', now: NOW, intake })

  it('the test submission failed: hours since the last submission, one action', () => {
    expect(run({ notReaching: false, testFailed: true, quietHours: 26 })).toEqual([
      {
        kind: 'intake-not-reaching',
        tone: 'bad',
        title: 'No website submissions for 26 hours; the test submission failed.',
        text: 'The website still records and emails every form; Operations picks them up when this clears.',
        action: { label: 'Send a test submission', href: '/settings/intake' },
      },
    ])
  })

  it('the monitor says not reaching', () => {
    expect(run({ notReaching: true, testFailed: false, quietHours: 1 })[0]?.title).toBe(
      'Website forms are not reaching Operations.'
    )
  })

  it('nothing while live, and it sorts after a failed send', () => {
    expect(run({ notReaching: false, testFailed: false, quietHours: 2 })).toEqual([])
    expect(run(null)).toEqual([])
    const ordered = orderBanners([
      { kind: 'intake-not-reaching', props: { tone: 'bad', title: 'x', children: 'x' } },
      { kind: 'mailbox-disconnected', props: { tone: 'bad', title: 'y', children: 'y' } },
    ])
    expect(ordered.map((b) => b.kind)).toEqual(['mailbox-disconnected', 'intake-not-reaching'])
  })
})

describe('S36-T01 system states (board 220)', () => {
  const now = new Date('2026-12-04T08:00:00Z')
  const empty = { mailboxes: [], assistantPause: null, capReset: '04:00', now }

  it('AI service down: reading delayed, nothing lost, the probe interval and since', () => {
    const [b] = bannerSpecs({
      ...empty,
      ai: { since: new Date('2026-12-04T07:42:00Z'), probeMinutes: 2 },
    })
    expect(b).toMatchObject({
      kind: 'ai-unavailable',
      tone: 'warn',
      title: 'Reading is delayed; nothing is lost.',
      text: 'The AI service is not responding. Retrying every 2 minutes since 11:42.',
    })
  })

  it('Zoho failing uses the Owner’s copy with Zoho’s own words, plain and short; Reconnect for the Owner only', () => {
    const z = {
      state: 'failing' as const,
      since: new Date('2026-12-04T03:30:00Z'),
      message: '<b>Invalid</b> OAuth token',
      copy: 'Zoho Books sync failing since {since}. Zoho says: “{zohoMessage}”.',
    }
    const [owner] = bannerSpecs({ ...empty, zoho: { ...z, canReconnect: true } })
    expect(owner).toMatchObject({
      kind: 'zoho-failing',
      tone: 'bad',
      text: 'Zoho Books sync failing since 07:30. Zoho says: “Invalid OAuth token”.',
      action: { label: 'Reconnect Zoho' },
    })
    const [helper] = bannerSpecs({ ...empty, zoho: { ...z, canReconnect: false } })
    expect(helper!.action).toBeUndefined()
    expect(zohoMessageText('x'.repeat(100))).toHaveLength(80)
  })

  it('Zoho degraded and late FX rates are information only', () => {
    expect(bannerSpecs({ ...empty, zoho: { state: 'degraded' } })[0]).toMatchObject({
      kind: 'zoho-degraded',
      tone: 'info',
    })
    const [fx] = bannerSpecs({ ...empty, fx: { latestDate: '2026-11-18', canEnter: true } })
    expect(fx).toMatchObject({
      kind: 'fx-stale',
      text: 'Pricing uses the rates of 18 Nov and says so.',
      action: { label: 'Enter rates' },
    })
  })

  it('one banner order: Zoho failing above a pause, the AI outage above a delayed mailbox, FX last', () => {
    const b = (kind: string) =>
      ({ kind, props: { tone: 'info', title: kind, children: kind } }) as never
    expect(
      orderBanners([
        b('fx-stale'),
        b('sync-delayed'),
        b('ai-unavailable'),
        b('assistant-paused'),
        b('zoho-failing'),
      ]).map((x) => x.kind)
    ).toEqual(['zoho-failing', 'assistant-paused', 'ai-unavailable', 'sync-delayed', 'fx-stale'])
  })
})
