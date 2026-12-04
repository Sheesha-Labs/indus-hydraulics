import 'server-only'
import {
  expirySentence,
  fxDrift,
  validityGap,
  type FxDrift,
  type HoldStatus,
  type SourceQuote,
  type ValidityGap,
} from '@indus/ops-core'
import { opsDb } from '@indus/ops-db'
import { SafeError } from '../../lib/safe-message'
import { TX_OPTIONS } from '../../lib/tx-options'
import { requestAction } from '../assistant/request'
import { setActor, writeTracked } from '../assistant/write-tracked'
import { latestSnapshot } from '../pricing/inputs'
import { getSetting, getSettings } from '../settings/get'

/**
 * Board 65 · price expiry (S23-T05). The supplier quotes a quotation is priced from and how their validity sits
 * against ours; the FX drift since they were logged; and what can be done before sending (ask suppliers to extend
 * (#23), print validity per line, shorten ours, or send as it is with the Owner's note: the last two are S17's
 * edits). After sending, the watch asks suppliers to hold prices that lapse before the client decides. Nothing here
 * ever writes to the client about validity.
 */
const DAY = 86_400_000
const key = (d: Date) => d.toISOString().slice(0, 10)

export interface ValidityView {
  quotationId: string
  enquiryRef: string
  number: string | null
  status: string
  version: number
  validityMode: string
  riskNoted: boolean
  gap: ValidityGap
  sentence: string | null
  drift: FxDrift[]
  tolerancePct: number
  /** The day the view was read (the Gantt's start), YYYY-MM-DD. */
  today: string
}

async function sources(quotationId: string) {
  return opsDb.quotation.findUnique({
    where: { id: quotationId },
    select: {
      id: true,
      number: true,
      status: true,
      version: true,
      validityMode: true,
      validityDays: true,
      validUntil: true,
      validityRiskAckAt: true,
      sentAt: true,
      enquiry: { select: { ref: true, decisionBy: true } },
      lines: {
        where: { status: 'priced' },
        select: {
          lineNo: true,
          sourceQuoteLine: {
            select: {
              quote: {
                select: {
                  id: true,
                  supplierRef: true,
                  validUntil: true,
                  holdStatus: true,
                  holdRequestedAt: true,
                  maxValidityDays: true,
                  currency: true,
                  fxRateToAed: true,
                  supplier: { select: { name: true } },
                },
              },
            },
          },
        },
      },
    },
  })
}

export async function validityView(
  quotationId: string,
  now = new Date()
): Promise<ValidityView | null> {
  const q = await sources(quotationId)
  if (!q) return null
  const ourUntil = q.validUntil
    ? key(q.validUntil)
    : key(new Date(now.getTime() + q.validityDays * DAY))
  const by = new Map<string, SourceQuote>()
  const locked: Array<{ currency: string; rateToAed: number }> = []
  for (const l of q.lines) {
    const s = l.sourceQuoteLine?.quote
    if (!s) continue
    const row = by.get(s.id) ?? {
      supplierQuoteId: s.id,
      supplier: s.supplier.name,
      ref: s.supplierRef,
      validUntil: s.validUntil ? key(s.validUntil) : null,
      holdStatus: s.holdStatus as HoldStatus,
      holdRequestedAt: s.holdRequestedAt?.toISOString() ?? null,
      maxValidityDays: s.maxValidityDays,
      lineNos: [],
    }
    row.lineNos.push(l.lineNo)
    by.set(s.id, row)
    if (s.currency && s.fxRateToAed)
      locked.push({ currency: s.currency, rateToAed: Number(s.fxRateToAed) })
  }
  const [fx, snap] = await Promise.all([
    getSetting('fx').catch(() => ({ repriceThresholdPct: 2 })),
    latestSnapshot().catch(() => ({ rates: {} as Record<string, string> })),
  ])
  const gap = validityGap(ourUntil, [...by.values()], q.lines.length)
  return {
    quotationId: q.id,
    enquiryRef: q.enquiry.ref,
    number: q.number,
    status: q.status,
    version: q.version,
    validityMode: q.validityMode,
    riskNoted: !!q.validityRiskAckAt,
    gap,
    sentence: expirySentence(gap, q.number),
    drift: fxDrift(locked, snap.rates, Number(fx.repriceThresholdPct)),
    tolerancePct: Number(fx.repriceThresholdPct),
    today: key(now),
  }
}

/** "Validity per line": each line prints its supplier's date; the quotation keeps its own for the rest. */
export async function setPerLineValidity(quotationId: string, version: number, by: { id: string }) {
  const v = await validityView(quotationId)
  if (!v) throw new SafeError('That quotation was not found.')
  if (!['draft', 'awaiting_approval'].includes(v.status))
    throw new SafeError('The quotation has been approved; its validity can no longer change.')
  if (v.version !== version) throw new SafeError('The quotation changed; reload and try again.')
  const dates = new Map<number, string>()
  for (const r of v.gap.short)
    for (const n of r.lineNos) if (r.validUntil) dates.set(n, r.validUntil)
  await opsDb.$transaction(async (tx) => {
    await setActor(tx, { kind: 'user', id: by.id })
    await writeTracked(
      tx,
      {
        actor: { kind: 'user', id: by.id },
        subjectType: 'quotation',
        subjectId: quotationId,
        changes: [
          { field: 'validityMode', before: v.validityMode, after: 'per_line', kind: 'documents' },
        ],
        note: `Validity per line for line${dates.size === 1 ? '' : 's'} ${[...dates.keys()].join(', ')}`,
      },
      async (t) => {
        await t.quotation.update({
          where: { id: quotationId },
          data: { validityMode: 'per_line', version: { increment: 1 } },
        })
        await t.quotationLine.updateMany({ where: { quotationId }, data: { validUntil: null } })
        for (const [lineNo, d] of dates)
          await t.quotationLine.updateMany({
            where: { quotationId, lineNo },
            data: { validUntil: new Date(`${d}T00:00:00Z`) },
          })
      }
    )
  }, TX_OPTIONS)
}

/** The document's sentence for validity per line: "Prices for lines 3, 4 valid until 15 Dec 2026." */
export async function perLineValidityNote(quotationId: string): Promise<string | null> {
  const rows = await opsDb.quotationLine.findMany({
    where: { quotationId, validUntil: { not: null }, quotation: { validityMode: 'per_line' } },
    orderBy: { lineNo: 'asc' },
    select: { lineNo: true, validUntil: true },
  })
  if (!rows.length) return null
  const byDate = new Map<string, number[]>()
  for (const r of rows) {
    const d = key(r.validUntil!)
    byDate.set(d, [...(byDate.get(d) ?? []), r.lineNo])
  }
  const fmt = (d: string) =>
    new Date(`${d}T00:00:00Z`).toLocaleDateString('en-GB', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      timeZone: 'UTC',
    })
  return [...byDate]
    .map(
      ([d, nos]) =>
        `Prices for line${nos.length === 1 ? '' : 's'} ${nos.join(', ')} valid until ${fmt(d)}.`
    )
    .join(' ')
}

/** "Ask suppliers to extend": one #23 card per short supplier quote, to hold until our date. */
export async function requestHolds(
  quotationId: string,
  opts: {
    supplierQuoteIds?: readonly string[]
    until?: string
    requestedById?: string | null
    trigger?: string
  } = {}
): Promise<number> {
  const v = await validityView(quotationId)
  if (!v) return 0
  const until = opts.until ?? v.gap.ourUntil
  // Against the date asked for (a follow-up's hold date, the client's decision date), else our validity.
  const g = opts.until ? validityGap(opts.until, v.gap.rows, v.gap.pricedLines) : v.gap
  const targets = g.short.filter(
    (r) =>
      (!opts.supplierQuoteIds || opts.supplierQuoteIds.includes(r.supplierQuoteId)) &&
      r.status === 'short'
  )
  const q = await opsDb.quotation.findUniqueOrThrow({
    where: { id: quotationId },
    select: { enquiryId: true },
  })
  for (const r of targets)
    await requestAction({
      actionKey: 'ask_price_hold',
      subjectType: 'supplier_quote',
      subjectId: r.supplierQuoteId,
      enquiryId: q.enquiryId,
      trigger: opts.trigger ?? 'quotation.validity',
      origin: 'live',
      sourceVersion: `hold:${until}`,
      requestedById: opts.requestedById ?? null,
    })
  return targets.length
}

/** A person records the supplier's answer (board 65 watch list): a new date, a refusal or a maximum validity. */
export async function recordHoldOutcome(
  by: { id: string },
  i: {
    supplierQuoteId: string
    outcome: 'extended' | 'refused' | 'max_validity'
    until?: string | null
    maxDays?: number | null
  }
) {
  const s = await opsDb.supplierQuote.findUnique({
    where: { id: i.supplierQuoteId },
    select: { enquiryId: true, validUntil: true, validUntilOriginal: true, holdStatus: true },
  })
  if (!s) throw new SafeError('That supplier quote was not found.')
  if (i.outcome === 'extended' && !i.until) throw new SafeError('Give the new validity date.')
  if (i.outcome === 'max_validity' && !i.maxDays)
    throw new SafeError('Give the maximum validity in days.')
  await opsDb.$transaction(async (tx) => {
    await setActor(tx, { kind: 'user', id: by.id })
    await writeTracked(
      tx,
      {
        actor: { kind: 'user', id: by.id },
        enquiryId: s.enquiryId,
        subjectType: 'supplier_quote',
        subjectId: i.supplierQuoteId,
        changes: [
          { field: 'holdStatus', before: s.holdStatus, after: i.outcome, kind: 'supplier' },
          ...(i.outcome === 'extended'
            ? [
                {
                  field: 'validUntil',
                  before: s.validUntil ? key(s.validUntil) : null,
                  after: i.until!,
                  kind: 'supplier' as const,
                },
              ]
            : []),
        ],
      },
      (t) =>
        t.supplierQuote.update({
          where: { id: i.supplierQuoteId },
          data: {
            holdStatus: i.outcome,
            ...(i.outcome === 'extended'
              ? {
                  validUntil: new Date(`${i.until}T00:00:00Z`),
                  validUntilOriginal: s.validUntilOriginal ?? s.validUntil,
                }
              : {}),
            ...(i.outcome === 'max_validity' ? { maxValidityDays: i.maxDays ?? null } : {}),
          },
        })
    )
  }, TX_OPTIONS)
}

/**
 * ops.supplier.validity.watch: sent quotations whose supplier prices lapse within the watch window and before the
 * client decides, with nothing asked yet: one #23 card each. Never a client email.
 */
export async function watchSupplierValidity(
  now = new Date()
): Promise<{ quotations: number; asked: number }> {
  const [s] = await getSettings(['supplier_hold'] as const)
  const horizon = new Date(now.getTime() + s.watchDaysAfterSend * DAY)
  const qs = await opsDb.quotation.findMany({
    where: {
      origin: 'ops',
      status: { in: ['sent', 'viewed', 'evaluating'] },
      supersededBy: null,
      lines: {
        some: {
          status: 'priced',
          sourceQuoteLine: {
            quote: { holdStatus: 'none', validUntil: { not: null, lte: horizon } },
          },
        },
      },
    },
    take: 200,
    select: {
      id: true,
      validUntil: true,
      enquiry: {
        select: {
          decisionBy: true,
          tender: { select: { bidValidUntil: true, bidValidityDays: true, closingAt: true } },
        },
      },
    },
  })
  let asked = 0
  for (const q of qs) {
    // S32-T07: on a tender the prices must hold through the bid validity, not the client's decision date.
    const t = q.enquiry.tender
    const tenderUntil = t
      ? (t.bidValidUntil ??
        (t.bidValidityDays
          ? new Date(t.closingAt.getTime() + t.bidValidityDays * 86_400_000)
          : null))
      : null
    const decide = tenderUntil ?? q.enquiry.decisionBy ?? q.validUntil
    if (!decide) continue
    asked += await requestHolds(q.id, { until: key(decide), trigger: 'cron.validity_watch' })
  }
  return { quotations: qs.length, asked }
}
