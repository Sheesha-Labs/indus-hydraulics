import 'server-only'
import { opsDb, type Prisma } from '@indus/ops-db'
import { nextNumberFor } from '../numbering/sequences'

/**
 * Settings home status lines (S34-T01, board 212): one line per section, from one CTE query (counts across
 * mailboxes, sessions, templates, documents, numbering, integrations, exports, the AI budget, settings values and
 * the Assistant's pause) plus the next quotation number when numbering is seeded. Pure formatting in statusLines.
 */
export type StatusMark = 'ok' | 'warn'
export interface StatusLine {
  key:
    | 'company'
    | 'people'
    | 'mail'
    | 'assistant'
    | 'selling'
    | 'documents'
    | 'intake'
    | 'integrations'
    | 'data'
  title: string
  text: string
  mark: StatusMark
  href: string
}

export interface StatusFacts {
  documents: number
  soonestDoc: { title: string; days: number } | null
  people: Array<{ name: string; role: string }>
  devices: number
  mailboxesLive: number
  mailboxesTotal: number
  templates: number
  paused: boolean
  spentUsd: number | null
  limitUsd: number | null
  marginPct: number | null
  floorPct: number | null
  fxSource: string | null
  nextQuotation: string | null
  intakeRoute: string | null
  zoho: { status: string; minutesAgo: number | null; errors: number } | null
  lastExportAt: string | null
  retentionYears: number | null
}

const DAY = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Dubai',
  day: 'numeric',
  month: 'short',
})
const first = (n: string) => n.trim().split(/\s+/)[0] ?? n
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)

/** "Krishan (Owner), Ayush (Helper)"; at most three names, then "and n more". */
export function peopleText(people: ReadonlyArray<{ name: string; role: string }>): string {
  if (!people.length) return 'No one yet'
  const shown = people.slice(0, 3).map((p) => `${first(p.name)} (${cap(p.role)})`)
  return people.length > 3 ? `${shown.join(', ')} and ${people.length - 3} more` : shown.join(', ')
}

export function statusLines(f: StatusFacts): StatusLine[] {
  const docWarn = f.soonestDoc !== null && f.soonestDoc.days < 30
  const docText = f.soonestDoc
    ? f.soonestDoc.days < 0
      ? ` · ${f.soonestDoc.title} expired`
      : ` · ${f.soonestDoc.title} expires in ${f.soonestDoc.days} day${f.soonestDoc.days === 1 ? '' : 's'}`
    : ''
  const zohoErr = (f.zoho?.errors ?? 0) > 0 || f.zoho?.status === 'error'
  return [
    {
      key: 'company',
      title: 'Company',
      text: `Profile, bank, ${f.documents} document${f.documents === 1 ? '' : 's'}${docText}`,
      mark: docWarn ? 'warn' : 'ok',
      href: '/settings/company',
    },
    {
      key: 'people',
      title: 'People',
      text: `${peopleText(f.people)} · ${f.devices} device${f.devices === 1 ? '' : 's'}`,
      mark: 'ok',
      href: '/settings/team',
    },
    {
      key: 'mail',
      title: 'Mail',
      text: `${f.mailboxesLive} mailbox${f.mailboxesLive === 1 ? '' : 'es'} live · ${f.templates} templates`,
      mark: f.mailboxesLive < f.mailboxesTotal ? 'warn' : 'ok',
      href: '/settings/mailboxes',
    },
    {
      key: 'assistant',
      title: 'Assistant',
      text: `${f.paused ? 'Paused' : 'Running'}${f.limitUsd !== null ? ` · USD ${Math.round(f.spentUsd ?? 0)} of ${Math.round(f.limitUsd)} this month` : ''}`,
      mark: f.paused ? 'warn' : 'ok',
      href: '/assistant/cost',
    },
    {
      key: 'selling',
      title: 'Selling',
      text: `Margin ${f.marginPct ?? '—'}%, floor ${f.floorPct ?? '—'}%${f.fxSource ? ` · FX ${f.fxSource}` : ''}`,
      mark: 'ok',
      href: '/settings/pricing',
    },
    {
      key: 'documents',
      title: 'Documents',
      text: f.nextQuotation
        ? `Next quotation ${f.nextQuotation}`
        : 'Numbering not seeded until cutover',
      mark: 'ok',
      href: '/settings/numbering',
    },
    {
      key: 'intake',
      title: 'Intake',
      text:
        f.intakeRoute === 'ops'
          ? 'Website form live · call-back live'
          : 'Website form through the website admin until cutover',
      mark: 'ok',
      href: '/settings/intake',
    },
    {
      key: 'integrations',
      title: 'Integrations',
      text: f.zoho
        ? `Zoho: ${f.zoho.minutesAgo === null ? 'not synced yet' : `synced ${f.zoho.minutesAgo < 60 ? `${f.zoho.minutesAgo} min` : `${Math.round(f.zoho.minutesAgo / 60)} h`} ago`}${f.zoho.errors ? ` · ${f.zoho.errors} error${f.zoho.errors === 1 ? '' : 's'}` : ''}`
        : 'Zoho: not connected',
      mark: zohoErr ? 'warn' : 'ok',
      href: '/settings/integrations',
    },
    {
      key: 'data',
      title: 'Data',
      text: `${f.lastExportAt ? `Last export ${DAY.format(new Date(f.lastExportAt))}` : 'No export yet'} · retention ${f.retentionYears ?? '—'} years`,
      mark: 'ok',
      href: '/settings/privacy',
    },
  ]
}

interface Raw {
  documents: bigint
  soonest_title: string | null
  soonest_days: number | null
  people: Array<{ name: string; role: string }> | null
  devices: bigint
  mailboxes_live: bigint
  mailboxes_total: bigint
  templates: bigint
  paused: boolean
  spent: Prisma.Decimal | null
  limit_usd: Prisma.Decimal | null
  pricing: { marginPct?: number; floorPct?: number } | null
  fx_source: string | null
  quotation_seeded: boolean
  intake_route: string | null
  zoho_status: string | null
  zoho_minutes: number | null
  zoho_errors: number | null
  last_export: Date | null
  retention: { years?: number } | null
}

export async function getSettingsStatus(now = new Date()): Promise<StatusLine[]> {
  const [r] = await opsDb.$queryRaw<Raw[]>`
    SELECT
      (SELECT count(*) FROM ops.compliance_document d WHERE d."archivedAt" IS NULL) AS documents,
      (SELECT d.title FROM ops.compliance_document d WHERE d."archivedAt" IS NULL AND d."expiresAt" IS NOT NULL
        ORDER BY d."expiresAt" LIMIT 1) AS soonest_title,
      (SELECT (d."expiresAt" - (now() AT TIME ZONE 'Asia/Dubai')::date) FROM ops.compliance_document d
        WHERE d."archivedAt" IS NULL AND d."expiresAt" IS NOT NULL ORDER BY d."expiresAt" LIMIT 1) AS soonest_days,
      (SELECT json_agg(json_build_object('name', u.name, 'role', u.role) ORDER BY u.role DESC, u."createdAt")
         FROM ops."user" u WHERE u.status = 'active') AS people,
      (SELECT count(*) FROM ops.user_session s WHERE s."revokedAt" IS NULL AND s.expires > now()) AS devices,
      (SELECT count(*) FROM ops.mailbox m WHERE m.status = 'live') AS mailboxes_live,
      (SELECT count(*) FROM ops.mailbox m WHERE m.status <> 'disconnected') AS mailboxes_total,
      (SELECT count(*) FROM ops.email_template t WHERE t."archivedAt" IS NULL) AS templates,
      coalesce((SELECT a."pausedAt" IS NOT NULL FROM ops.assistant_state a WHERE a.id = 1), false) AS paused,
      (SELECT b."spentUsd" FROM ops.ai_budget b WHERE b.month = date_trunc('month', now() AT TIME ZONE 'Asia/Dubai')::date) AS spent,
      (SELECT b."limitUsd" FROM ops.ai_budget b WHERE b.month = date_trunc('month', now() AT TIME ZONE 'Asia/Dubai')::date) AS limit_usd,
      (SELECT value FROM ops.settings_entry WHERE key = 'pricing.defaults') AS pricing,
      CASE WHEN EXISTS (SELECT 1 FROM ops.settings_entry WHERE key = 'fx.cbuae') THEN 'CBUAE daily' END AS fx_source,
      coalesce((SELECT q."seededAt" IS NOT NULL FROM ops.number_sequence q WHERE q.key = 'quotation'), false) AS quotation_seeded,
      (SELECT route FROM ops.intake_route_status LIMIT 1) AS intake_route,
      (SELECT c.status::text FROM ops.integration_connection c WHERE c.provider = 'zoho_books') AS zoho_status,
      (SELECT floor(extract(epoch FROM now() - c."lastSyncAt") / 60)::int FROM ops.integration_connection c
        WHERE c.provider = 'zoho_books') AS zoho_minutes,
      (SELECT c."errorCount" FROM ops.integration_connection c WHERE c.provider = 'zoho_books') AS zoho_errors,
      (SELECT max(x."finishedAt") FROM ops.data_export x WHERE x.status = 'done') AS last_export,
      (SELECT value FROM ops.settings_entry WHERE key = 'retention') AS retention`
  if (!r) return []
  const nextQuotation = r.quotation_seeded
    ? await nextNumberFor('quotation', now).catch(() => null)
    : null
  return statusLines({
    documents: Number(r.documents),
    soonestDoc:
      r.soonest_title !== null && r.soonest_days !== null
        ? { title: r.soonest_title, days: r.soonest_days }
        : null,
    people: r.people ?? [],
    devices: Number(r.devices),
    mailboxesLive: Number(r.mailboxes_live),
    mailboxesTotal: Number(r.mailboxes_total),
    templates: Number(r.templates),
    paused: r.paused,
    spentUsd: r.spent === null ? null : Number(r.spent),
    limitUsd: r.limit_usd === null ? null : Number(r.limit_usd),
    marginPct: r.pricing?.marginPct ?? null,
    floorPct: r.pricing?.floorPct ?? null,
    fxSource: r.fx_source,
    nextQuotation,
    intakeRoute: r.intake_route,
    zoho:
      r.zoho_status === null
        ? null
        : { status: r.zoho_status, minutesAgo: r.zoho_minutes, errors: r.zoho_errors ?? 0 },
    lastExportAt: r.last_export ? r.last_export.toISOString() : null,
    retentionYears: r.retention?.years ?? null,
  })
}
