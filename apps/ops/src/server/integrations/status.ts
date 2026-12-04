import 'server-only'
import { isWorkingDay, wallTime, type HolidayRow, type WeekendTable } from '@indus/ops-core'
import { opsDb } from '@indus/ops-db'

/**
 * Board 218 · Integrations (S34-T05): six cards — Google Workspace, Zoho Books, the website, the FX source,
 * Anthropic and Resend — each with its state, last sync and the error that needs attention. One CTE query; the
 * mapping is pure (cardsFrom) and tested. No key is ever read here.
 */
export type CardState = 'connected' | 'error' | 'disconnected' | 'paused' | 'not_connected'

export interface IntegrationCard {
  key: 'google' | 'zoho' | 'website' | 'fx' | 'anthropic' | 'resend'
  name: string
  purpose: string
  state: CardState
  lines: string[]
  details: string | null
  reconnect: string | null
  /** A check the page can run now (no tokens spent, no keys shown). */
  check: 'fx_fetch' | 'anthropic' | null
}

export interface IntegrationFacts {
  now: Date
  mailboxes: Array<{ address: string; role: string; status: string; lastSync: string | null }>
  zoho: {
    status: string
    lastSyncAt: string | null
    errorCount: number
    lastError: string | null
  } | null
  website: { route: string | null; lastSubmissionAt: string | null }
  fx: { rateDate: string | null; fetchedAt: string | null }
  anthropic: {
    lastOkAt: string | null
    calls24h: number
    errors24h: number
    spentUsd: number | null
    limitUsd: number | null
    checkedStatus: string | null
  }
  resend: { lastSystemAt: string | null; failed7d: number }
  holidays: readonly HolidayRow[]
  weekends: WeekendTable
}

const ago = (iso: string | null, now: Date) => {
  if (!iso) return 'never'
  const m = Math.max(0, Math.round((now.getTime() - new Date(iso).getTime()) / 60_000))
  return m < 60
    ? `${m} min ago`
    : m < 48 * 60
      ? `${Math.round(m / 60)} h ago`
      : `${Math.round(m / 1440)} days ago`
}

/** FX is stale on a UAE working day after 10:00 when no rate is dated today. */
export function fxStale(f: IntegrationFacts): boolean {
  const w = wallTime(f.now, 'Asia/Dubai')
  const today = { year: w.year, month: w.month, day: w.day }
  if (!isWorkingDay(today, 'AE', f.holidays, f.weekends) || w.hour < 10) return false
  const key = `${w.year}-${String(w.month).padStart(2, '0')}-${String(w.day).padStart(2, '0')}`
  return f.fx.rateDate !== key
}

const MAILBOX_BAD = new Set(['token_expired', 'revoked', 'disconnected'])
const MAILBOX_WARN = new Set(['behind', 'limit_reached', 'paused', 'backfill_paused'])

export function cardsFrom(f: IntegrationFacts): IntegrationCard[] {
  const work = f.mailboxes.filter((m) => m.role === 'client' || m.role === 'supplier')
  const googleState: CardState = !work.length
    ? 'not_connected'
    : work.some((m) => MAILBOX_BAD.has(m.status))
      ? 'error'
      : work.some((m) => MAILBOX_WARN.has(m.status))
        ? 'paused'
        : 'connected'
  const zohoState: CardState =
    !f.zoho || f.zoho.status === 'not_connected'
      ? 'not_connected'
      : f.zoho.status === 'error' || f.zoho.errorCount > 0
        ? 'error'
        : (f.zoho.status as CardState)
  const errRate = f.anthropic.calls24h ? f.anthropic.errors24h / f.anthropic.calls24h : 0
  return [
    {
      key: 'google',
      name: 'Google Workspace',
      purpose: 'Mailboxes and sign-in',
      state: googleState,
      lines: work
        .slice(0, 4)
        .map(
          (m) => `${m.address} · ${m.status.replace(/_/g, ' ')} · synced ${ago(m.lastSync, f.now)}`
        ),
      details: '/settings/mailboxes',
      reconnect: googleState === 'error' ? '/settings/mailboxes' : null,
      check: null,
    },
    {
      key: 'zoho',
      name: 'Zoho Books',
      purpose: 'Ledger · estimates, invoices, payments',
      state: zohoState,
      lines: f.zoho
        ? [
            `Synced ${ago(f.zoho.lastSyncAt, f.now)}${f.zoho.errorCount ? ` · ${f.zoho.errorCount} error${f.zoho.errorCount === 1 ? '' : 's'}` : ''}`,
          ]
        : ['Not connected yet'],
      details: '/settings/accounting',
      reconnect:
        zohoState === 'error' || zohoState === 'disconnected' ? '/settings/accounting' : null,
      check: null,
    },
    {
      key: 'website',
      name: 'Website',
      purpose: 'Catalogue read · RFQ form and call-back',
      state: f.website.route === 'ops' ? 'connected' : 'paused',
      lines: [
        f.website.route === 'ops'
          ? 'Forms come to Operations'
          : 'Forms go to the website admin until cutover',
        `Last submission ${ago(f.website.lastSubmissionAt, f.now)}`,
      ],
      details: '/settings/intake',
      reconnect: null,
      check: null,
    },
    {
      key: 'fx',
      name: 'FX source',
      purpose: 'Central Bank of the UAE',
      state: fxStale(f) ? 'error' : f.fx.rateDate ? 'connected' : 'not_connected',
      lines: [
        f.fx.rateDate
          ? `Rate date ${f.fx.rateDate} · fetched ${ago(f.fx.fetchedAt, f.now)}`
          : 'No rate stored yet',
      ],
      details: '/settings/pricing#fx',
      reconnect: null,
      check: 'fx_fetch',
    },
    {
      key: 'anthropic',
      name: 'Anthropic',
      purpose: 'Assistant · reading, drafting, research',
      state:
        f.anthropic.checkedStatus === 'error' || errRate > 0.2
          ? 'error'
          : f.anthropic.lastOkAt
            ? 'connected'
            : 'not_connected',
      lines: [
        `Last answer ${ago(f.anthropic.lastOkAt, f.now)}${f.anthropic.calls24h ? ` · ${Math.round(errRate * 100)}% errors in 24 h` : ''}`,
        ...(f.anthropic.limitUsd !== null
          ? [
              `USD ${Math.round(f.anthropic.spentUsd ?? 0)} of ${Math.round(f.anthropic.limitUsd)} this month`,
            ]
          : []),
      ],
      details: '/assistant/cost',
      reconnect: null,
      check: 'anthropic',
    },
    {
      key: 'resend',
      name: 'Resend',
      purpose: 'System mail · visitor acknowledgements, briefs, exports',
      state:
        f.resend.failed7d > 0 ? 'error' : f.resend.lastSystemAt ? 'connected' : 'not_connected',
      lines: [
        `Last system email ${ago(f.resend.lastSystemAt, f.now)}${f.resend.failed7d ? ` · ${f.resend.failed7d} failed in 7 days` : ''}`,
      ],
      details: null,
      reconnect: null,
      check: null,
    },
  ]
}

interface Raw {
  mailboxes: IntegrationFacts['mailboxes'] | null
  zoho: IntegrationFacts['zoho']
  route: string | null
  last_submission: Date | null
  rate_date: string | null
  fetched_at: Date | null
  last_ok: Date | null
  calls24: number
  errors24: number
  spent: number | null
  limit_usd: number | null
  anthropic_status: string | null
  last_system: Date | null
  failed7: number
  holidays: HolidayRow[] | null
  weekends: WeekendTable | null
}

export async function getIntegrationsStatus(now = new Date()): Promise<IntegrationCard[]> {
  const [r] = await opsDb.$queryRaw<Raw[]>`
    SELECT
      (SELECT json_agg(json_build_object('address', m.address, 'role', m.role, 'status', m.status,
                                         'lastSync', s."lastSuccessfulSyncAt") ORDER BY m.role, m.address)
         FROM ops.mailbox m LEFT JOIN ops.mailbox_sync_state s ON s."mailboxId" = m.id
        WHERE m.status <> 'disconnected' OR m."disconnectedAt" > now() - interval '30 days') AS mailboxes,
      (SELECT json_build_object('status', c.status, 'lastSyncAt', c."lastSyncAt", 'errorCount', c."errorCount", 'lastError', c."lastError")
         FROM ops.integration_connection c WHERE c.provider = 'zoho_books') AS zoho,
      (SELECT route FROM ops.intake_route_status LIMIT 1) AS route,
      (SELECT max(w."receivedAt") FROM ops.website_submission w WHERE NOT w."isTest") AS last_submission,
      (SELECT to_char(max(x."rateDate"), 'YYYY-MM-DD') FROM ops.fx_rate x WHERE x.source::text <> 'manual') AS rate_date,
      (SELECT max(x."fetchedAt") FROM ops.fx_rate x WHERE x.source::text <> 'manual') AS fetched_at,
      (SELECT max(a.at) FROM ops.ai_call a WHERE a.ok) AS last_ok,
      (SELECT count(*)::int FROM ops.ai_call a WHERE a.at > now() - interval '24 hours') AS calls24,
      (SELECT count(*)::int FROM ops.ai_call a WHERE a.at > now() - interval '24 hours' AND NOT a.ok) AS errors24,
      (SELECT b."spentUsd"::float FROM ops.ai_budget b WHERE b.month = date_trunc('month', now() AT TIME ZONE 'Asia/Dubai')::date) AS spent,
      (SELECT b."limitUsd"::float FROM ops.ai_budget b WHERE b.month = date_trunc('month', now() AT TIME ZONE 'Asia/Dubai')::date) AS limit_usd,
      (SELECT c.status::text FROM ops.integration_connection c WHERE c.provider = 'anthropic') AS anthropic_status,
      (SELECT max(o."sentAt") FROM ops.outbound_email o WHERE o.channel::text = 'system') AS last_system,
      (SELECT count(*)::int FROM ops.outbound_email o WHERE o.channel::text = 'system' AND o.status::text = 'failed'
          AND o."createdAt" > now() - interval '7 days') AS failed7,
      (SELECT json_agg(json_build_object('country', trim(h.country), 'date', to_char(h.date, 'YYYY-MM-DD'), 'kind', h.kind))
         FROM ops.holiday h WHERE h.date BETWEEN current_date - 1 AND current_date + 1) AS holidays,
      (SELECT value FROM ops.settings_entry WHERE key = 'calendar.country_weekends') AS weekends`
  return cardsFrom({
    now,
    mailboxes: (r?.mailboxes ?? []).map((m) => ({
      ...m,
      lastSync: m.lastSync ? new Date(m.lastSync).toISOString() : null,
    })),
    zoho: r?.zoho ?? null,
    website: {
      route: r?.route ?? null,
      lastSubmissionAt: r?.last_submission?.toISOString() ?? null,
    },
    fx: { rateDate: r?.rate_date ?? null, fetchedAt: r?.fetched_at?.toISOString() ?? null },
    anthropic: {
      lastOkAt: r?.last_ok?.toISOString() ?? null,
      calls24h: r?.calls24 ?? 0,
      errors24h: r?.errors24 ?? 0,
      spentUsd: r?.spent ?? null,
      limitUsd: r?.limit_usd ?? null,
      checkedStatus: r?.anthropic_status ?? null,
    },
    resend: { lastSystemAt: r?.last_system?.toISOString() ?? null, failed7d: r?.failed7 ?? 0 },
    holidays: r?.holidays ?? [],
    weekends: r?.weekends ?? { default: [6, 0], byCountry: {} },
  })
}
