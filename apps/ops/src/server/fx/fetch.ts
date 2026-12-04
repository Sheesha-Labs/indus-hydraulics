import 'server-only'
import { createHash } from 'node:crypto'
import * as Sentry from '@sentry/nextjs'
import {
  checkRates,
  DEFAULT_COUNTRY_WEEKENDS,
  isFxPublishingDay,
  localDateKey,
  parseCbuaeTable,
  type CbuaeRow,
  type SanityVerdict,
} from '@indus/ops-core'
import { opsDb, Prisma } from '@indus/ops-db'
import { holidaysFor } from '../mail-send/slot'
import { raiseNotification } from '../notify/raise'
import { getSettings } from '../settings/get'
import { notifyKey } from '../notify/resolvers'

/**
 * The CBUAE daily rate (S15-T02, ADR-18, C32). Fetched server-side at 06:00 GST on UAE working days with retries
 * at 08:00 and 10:00, a generic user agent, no cookies, a timeout. Every row is sanity-checked; passing rows are
 * stored (never replacing a stored row); a failing row keeps yesterday's rate, marked stale, and raises the "FX
 * source" notification. Every slot leaves one fx_fetch_attempt. The page's own rate date is kept apart from the
 * fetch time.
 */
export type FxSlot = '06' | '08' | '10'

export type FetchOutcome =
  | { status: 'skipped_holiday'; attemptId: string; rateDate: string }
  | { status: 'unchanged'; attemptId: string; rateDate: string; reason: string }
  | {
      status: 'stored'
      attemptId: string
      rateDate: string
      stored: string[]
      failed: SanityVerdict[]
    }
  | { status: 'sanity_failed'; attemptId: string; rateDate: string; failed: SanityVerdict[] }
  | { status: 'failed'; attemptId: string; rateDate: string | null; error: string }

export interface FetchDeps {
  now?: Date
  /** Tests pass the page; production fetches it. */
  fetchHtml?: (
    url: string,
    ua: string,
    timeoutMs: number
  ) => Promise<{ status: number; body: string }>
}

async function httpGet(url: string, ua: string, timeoutMs: number) {
  const res = await fetch(url, {
    headers: { 'user-agent': ua, accept: 'text/html' },
    redirect: 'follow',
    credentials: 'omit',
    cache: 'no-store',
    signal: AbortSignal.timeout(timeoutMs),
  })
  return { status: res.status, body: await res.text() }
}

const toDate = (k: string) => new Date(`${k}T00:00:00Z`)

async function attempt(
  data: {
    slot: string
    status: string
    rateDate: string | null
    rowsStored?: number
    rawSha256?: string | null
    error?: string | null
  },
  db: Pick<Prisma.TransactionClient, 'fxFetchAttempt'> = opsDb
): Promise<string> {
  const row = await db.fxFetchAttempt.create({
    data: {
      slot: data.slot,
      status: data.status,
      rateDate: data.rateDate ? toDate(data.rateDate) : null,
      rowsStored: data.rowsStored ?? 0,
      rawSha256: data.rawSha256 ?? null,
      error: data.error ? data.error.slice(0, 500) : null,
    },
    select: { id: true },
  })
  return row.id
}

/** The latest stored per-1 rate of each currency before `rateDate` (any source), for the day-move check. */
export async function previousRates(rateDate: string): Promise<Map<string, string>> {
  const rows = await opsDb.$queryRaw<Array<{ currency: string; rate: Prisma.Decimal }>>`
    SELECT DISTINCT ON (currency) currency, "rateToAed" AS rate
      FROM ops.fx_rate
     WHERE "rateDate" < ${toDate(rateDate)}::date AND source IN ('cbuae', 'manual')
     ORDER BY currency, "rateDate" DESC`
  return new Map(rows.map((r) => [r.currency, r.rate.toString()]))
}

async function alert(title: string, body: string, rateDate: string | null) {
  await raiseNotification({
    event: 'sync_error',
    severity: 'warning',
    title,
    body,
    dedupeKey: notifyKey('fx_source', rateDate ?? 'unknown'),
    actionUrl: '/settings',
  })
  // No page content goes to Sentry: the title only.
  Sentry.captureMessage(`fx source: ${title}`, 'warning')
}

/** Insert passing rows; mark the previous rows of failing currencies stale. One transaction. */
export async function storeRates(args: {
  slot: string
  rateDate: string
  rows: readonly CbuaeRow[]
  verdicts: readonly SanityVerdict[]
  rawSha256: string | null
  sourceUrl: string | null
  source: 'cbuae' | 'cbuae_monthly'
}): Promise<{ attemptId: string; stored: string[]; failed: SanityVerdict[] }> {
  const failed = args.verdicts.filter((v) => !v.ok)
  const passing = args.rows.filter((r) => args.verdicts.find((v) => v.currency === r.currency)?.ok)
  return opsDb.$transaction(async (tx) => {
    const created = await tx.fxRate.createManyAndReturn({
      data: passing.map((r) => ({
        currency: r.currency,
        rateToAed: r.aedPerUnit,
        printedRate: r.printedRate,
        quoteUnit: r.quoteUnit,
        rateDate: toDate(args.rateDate),
        source: args.source,
        rawSha256: args.rawSha256,
        sourceUrl: args.sourceUrl,
        checks: { unitLabelled: r.unitLabelled, sanity: 'ok' } as Prisma.InputJsonValue,
      })),
      skipDuplicates: true,
      select: { currency: true },
    })
    if (failed.length) {
      // Yesterday's rows stay in use, flagged: the only column ops_app may update.
      await tx.$executeRaw`
        UPDATE ops.fx_rate r SET stale = true
          FROM (SELECT DISTINCT ON (currency) id FROM ops.fx_rate
                 WHERE currency = ANY(${failed.map((f) => f.currency)}) AND "rateDate" < ${toDate(args.rateDate)}::date
                 ORDER BY currency, "rateDate" DESC) p
         WHERE r.id = p.id`
    }
    const attemptId = await attempt(
      {
        slot: args.slot,
        status: created.length ? 'stored' : failed.length ? 'sanity_failed' : 'unchanged',
        rateDate: args.rateDate,
        rowsStored: created.length,
        rawSha256: args.rawSha256,
        error: failed.length ? failed.map((f) => (f.ok ? '' : f.detail)).join('; ') : null,
      },
      tx
    )
    return { attemptId, stored: created.map((c) => c.currency), failed }
  })
}

export async function fetchCbuae(slot: FxSlot, deps: FetchDeps = {}): Promise<FetchOutcome> {
  const now = deps.now ?? new Date()
  const today = localDateKey(now, 'Asia/Dubai')
  const [[cfg, sanity, weekends], holidays] = await Promise.all([
    getSettings(['fx.cbuae', 'fx.sanity', 'calendar.country_weekends'] as const),
    holidaysFor(['AE'], toDate(today), 2),
  ])
  if (!isFxPublishingDay(today, holidays, weekends ?? DEFAULT_COUNTRY_WEEKENDS))
    return {
      status: 'skipped_holiday',
      rateDate: today,
      attemptId: await attempt({ slot, status: 'skipped_holiday', rateDate: today }),
    }
  if (slot !== '06') {
    const have = await opsDb.fxRate.count({ where: { source: 'cbuae', rateDate: toDate(today) } })
    if (have)
      return {
        status: 'unchanged',
        rateDate: today,
        reason: 'already stored today',
        attemptId: await attempt({ slot, status: 'unchanged', rateDate: today }),
      }
  }
  let page: { status: number; body: string }
  try {
    page = await (deps.fetchHtml ?? httpGet)(cfg.url, cfg.userAgent, cfg.timeoutMs)
  } catch (e) {
    const error = e instanceof Error ? e.name : 'fetch failed'
    const attemptId = await attempt({ slot, status: 'failed', rateDate: null, error })
    if (slot === '10')
      await alert(
        'Central Bank rates not fetched today',
        `The 10:00 try failed (${error}). Yesterday's rates stay in use.`,
        today
      )
    return { status: 'failed', rateDate: null, error, attemptId }
  }
  const sha = createHash('sha256').update(page.body).digest('hex')
  if (page.status !== 200) {
    const error = `HTTP ${page.status}${/just a moment|challenge/i.test(page.body) ? ' (bot challenge)' : ''}`
    const attemptId = await attempt({
      slot,
      status: 'failed',
      rateDate: null,
      rawSha256: sha,
      error,
    })
    if (slot === '10')
      await alert(
        'Central Bank rates not fetched today',
        `${error}. Yesterday's rates stay in use; enter today's rate by hand if a quote needs it.`,
        today
      )
    return { status: 'failed', rateDate: null, error, attemptId }
  }
  const table = parseCbuaeTable(page.body)
  if (!table.rateDate || !table.rows.length) {
    const error = !table.rateDate ? 'no rate date on the page' : 'no rates on the page'
    const attemptId = await attempt({
      slot,
      status: 'failed',
      rateDate: table.rateDate,
      rawSha256: sha,
      error,
    })
    if (slot === '10')
      await alert(
        'Central Bank page not readable',
        `${error}. Yesterday's rates stay in use.`,
        today
      )
    return { status: 'failed', rateDate: table.rateDate, error, attemptId }
  }
  const already = await opsDb.fxRate.count({
    where: { source: 'cbuae', rateDate: toDate(table.rateDate) },
  })
  if (already)
    return {
      status: 'unchanged',
      rateDate: table.rateDate,
      reason: 'that rate date is stored',
      attemptId: await attempt({
        slot,
        status: 'unchanged',
        rateDate: table.rateDate,
        rawSha256: sha,
      }),
    }
  const verdicts = checkRates(table.rows, await previousRates(table.rateDate), sanity)
  const r = await storeRates({
    slot,
    rateDate: table.rateDate,
    rows: table.rows,
    verdicts,
    rawSha256: sha,
    sourceUrl: cfg.url,
    source: 'cbuae',
  })
  if (r.failed.length)
    await alert(
      `Central Bank rates failed a check (${r.failed.map((f) => f.currency).join(', ')})`,
      `${r.failed.map((f) => (f.ok ? '' : f.detail)).join('; ')}. Yesterday's rates are kept and marked stale.`,
      table.rateDate
    )
  return r.stored.length
    ? {
        status: 'stored',
        attemptId: r.attemptId,
        rateDate: table.rateDate,
        stored: r.stored,
        failed: r.failed,
      }
    : {
        status: 'sanity_failed',
        attemptId: r.attemptId,
        rateDate: table.rateDate,
        failed: r.failed,
      }
}
