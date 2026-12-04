import { badgeFor, type HeldItem, type HeldStates } from '@indus/ops-core'
import { Banner, BannerAction, HeldBadge } from '@indus/ops-ui/status'
import type { ReactNode } from 'react'
import { bannerSpecs, type BannerInput, type BannerMailbox } from '../../lib/system-banner-rules'

/**
 * Board 220 as a sheet (S36-T01): eight connection and Assistant states, each with its banner (from the same
 * rules the console uses) and one inline row with its held badge. Fictional names; no session, no database.
 */
const NOW = new Date('2026-12-04T07:30:00Z') // 11:30 Dubai
const at = (hhmm: string) => new Date(`2026-12-04T${hhmm}:00+04:00`)
const box = (over: Partial<BannerMailbox>): BannerMailbox => ({
  id: 'sales',
  address: 'sales@example.test',
  role: 'client',
  status: 'live',
  brokenAt: null,
  pausedAt: null,
  pausedByInitials: null,
  lastSuccessfulSyncAt: NOW,
  backfillPhase: null,
  heldForCap: 0,
  failedRecently: 0,
  sentToday: 0,
  dailySendCap: 40,
  ...over,
})
const BASE: BannerInput = { mailboxes: [], assistantPause: null, capReset: '08:30', now: NOW }
const HELD: HeldStates = {
  aiDown: false,
  assistantPaused: false,
  mailboxes: {},
  researchPaused: false,
  zohoFailingSince: null,
  fxFrom: null,
}

interface Card {
  eyebrow: string
  ref?: string
  input: Partial<BannerInput>
  row: string
  item: HeldItem
  held: Partial<HeldStates>
  foot?: string
}

const CARDS: Card[] = [
  {
    eyebrow: 'sales@ disconnected',
    ref: 'P02 89',
    input: { mailboxes: [box({ status: 'disconnected', brokenAt: at('09:12') })] },
    row: 'Send INDUS/Q26941 to a client',
    item: { kind: 'outbound', mailboxId: 'sales', mailboxLabel: 'sales@', status: 'scheduled' },
    held: { mailboxes: { sales: 'disconnected' } },
  },
  {
    eyebrow: 'purchase@ behind',
    ref: 'P02 89',
    input: {
      mailboxes: [
        box({
          id: 'p',
          address: 'purchase@example.test',
          role: 'supplier',
          lastSuccessfulSyncAt: at('09:30'),
        }),
      ],
    },
    row: 'IH-RFQ-2609-P08 · Group A',
    item: { kind: 'rfq', replyMailboxId: 'p' },
    held: { mailboxes: { p: 'behind' } },
  },
  {
    eyebrow: 'Sending limit reached',
    ref: 'P02 89',
    input: {
      mailboxes: [
        box({ id: 'p', address: 'purchase@example.test', role: 'supplier', heldForCap: 6 }),
      ],
    },
    row: 'Chaser · Supplier A',
    item: { kind: 'outbound', mailboxId: 'p', status: 'held', scheduledFor: at('08:30') },
    held: {},
  },
  {
    eyebrow: 'Mailbox paused',
    ref: 'P02 89',
    input: {
      mailboxes: [box({ status: 'paused', pausedAt: at('10:05'), pausedByInitials: 'you' })],
    },
    row: 'New mail on sales@',
    item: { kind: 'mail', mailboxId: 'sales', awaitingClassification: true },
    held: { mailboxes: { sales: 'paused' } },
  },
  {
    eyebrow: 'Assistant paused by the Owner',
    ref: 'P04 102',
    input: {
      assistantPause: {
        pausedAt: at('08:50').toISOString(),
        byInitials: 'you',
        byYou: true,
        canResume: true,
      },
    },
    row: 'Chase Supplier B · approved',
    item: { kind: 'outbound', mailboxId: 'p', status: 'scheduled' },
    held: { assistantPaused: true },
  },
  {
    eyebrow: 'Assistant paused by budget',
    ref: 'P04 101',
    input: { budget: { state: 'research_paused', canRaise: true } },
    row: 'ENQ-2026-0433 · find suppliers',
    item: { kind: 'research' },
    held: { researchPaused: true },
  },
  {
    eyebrow: 'AI provider unavailable',
    input: { ai: { since: at('11:04'), probeMinutes: 2 } },
    row: '3 new emails · sales@',
    item: { kind: 'mail', mailboxId: 'sales', awaitingClassification: true },
    held: { aiDown: true },
    foot: 'Approvals and sends that are already drafted still work.',
  },
  {
    eyebrow: 'Zoho sync failing',
    input: {
      zoho: {
        state: 'failing',
        since: at('07:30'),
        message: 'token expired',
        copy: 'Zoho Books sync failing since {since}. Invoices and payments are not updating. Zoho says: “{zohoMessage}”.',
        canReconnect: true,
      },
    },
    row: 'INDUS/INV26318 · paid?',
    item: { kind: 'invoice', lastCheckedAt: at('07:30') },
    held: { zohoFailingSince: at('07:30') },
  },
]

function CardFrame({ c }: { c: Card }) {
  const [spec] = bannerSpecs({ ...BASE, ...c.input })
  const badge = badgeFor(c.item, { ...HELD, ...c.held })
  let action: ReactNode = null
  if (spec?.resume || spec?.kind === 'mailbox-paused')
    action =
      spec.kind === 'mailbox-paused' ? (
        <span className="bg-io-accent rounded-io-ctl px-3 py-1.5 text-[12.5px] font-medium text-white">
          Resume
        </span>
      ) : (
        <BannerAction href="#">Resume</BannerAction>
      )
  else if (spec?.action) action = <BannerAction href="#">{spec.action.label}</BannerAction>
  return (
    <section className="rounded-io-card border-io-line bg-io-card flex min-w-0 flex-col gap-3 border px-4 pt-4 pb-4">
      <span className="flex items-center justify-between">
        <span className="io-eyebrow">{c.eyebrow}</span>
        {c.ref ? <span className="text-io-ink-3 text-[11px]">{c.ref}</span> : null}
      </span>
      {spec ? (
        <Banner
          tone={spec.tone}
          {...(spec.title ? { title: spec.title } : {})}
          {...(action ? { actions: action } : {})}
        >
          {spec.text}
        </Banner>
      ) : null}
      <span className="io-eyebrow">Inline</span>
      <div className="rounded-io-ctl border-io-line flex items-center justify-between gap-2 border px-3 py-2.5 text-[12.5px]">
        <span className="min-w-0 truncate">{c.row}</span>
        {badge ? <HeldBadge label={badge.label} tone={badge.tone} /> : null}
      </div>
      {c.foot ? <p className="text-io-ink-3 m-0 text-[12px]">{c.foot}</p> : null}
    </section>
  )
}

export default function StatesSheet220() {
  return (
    <main
      data-built="kit-states-220"
      className="bg-io-paper flex min-h-screen w-[1440px] flex-col gap-4 px-[33px] py-[29px]"
    >
      <p className="text-io-ink-2 m-0 text-[12.5px]">
        Each state has one global banner, shown at the top of Today, Review, Mail and any affected
        record, and an inline badge on every item it holds up. The sidebar pill takes the worst
        current state.
      </p>
      <div className="grid grid-cols-[repeat(4,minmax(0,1fr))] items-start gap-[17px]">
        {CARDS.map((c) => (
          <CardFrame key={c.eyebrow} c={c} />
        ))}
      </div>
    </main>
  )
}
