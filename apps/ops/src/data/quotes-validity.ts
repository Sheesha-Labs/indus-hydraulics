import 'server-only'
import { localDateKey, rateTrim, validityCoverage, validUntilOf, type ValidityCoverage } from '@indus/ops-core'
import { opsDb } from '@indus/ops-db'

/**
 * Board 146 · Validity and FX (S15-T02): each captured quote of an enquiry with its FX lock and its validity
 * against the client's decision date, and the Central Bank rate date and fetch time (shown apart, C32). Two
 * queries: the enquiry with its live quotes, and the latest stored fetch.
 */
export interface ValidityRow {
  quoteId: string
  supplier: string
  supplierRef: string
  version: number
  currency: string | null
  /** "3.6725 · 18 Nov", or "—" for AED or no lock. */
  fxLocked: string
  fxStale: boolean
  validTo: string | null
  coverage: ValidityCoverage
}

export interface ValidityFxView {
  enquiryRef: string
  decisionDate: string | null
  rows: ValidityRow[]
  /** The latest Central Bank day stored, and when it was fetched. */
  rateDate: string | null
  fetchedAt: string | null
  shortfalls: ValidityRow[]
  /** Today in Dubai, YYYY-MM-DD (the manual rate form's default). */
  today: string
}

const dm = (d: Date | string) =>
  new Date(typeof d === 'string' ? `${d}T00:00:00Z` : d).toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    timeZone: 'UTC',
  })

export async function getValidityFx(ref: string): Promise<ValidityFxView | null> {
  const [e, latest] = await Promise.all([
    opsDb.enquiry.findUnique({
      where: { ref },
      select: {
        ref: true,
        decisionBy: true,
        supplierQuotes: {
          where: { status: { in: ['capturing', 'needs_review', 'confirmed'] } },
          orderBy: [{ receivedAt: 'asc' }],
          select: {
            id: true,
            supplierRef: true,
            version: true,
            currency: true,
            quoteDate: true,
            receivedAt: true,
            validityDays: true,
            validUntil: true,
            fxRateToAed: true,
            fxRateDate: true,
            fxRate: { select: { stale: true } },
            supplier: { select: { name: true } },
          },
        },
      },
    }),
    opsDb.fxRate.findFirst({
      where: { source: 'cbuae' },
      orderBy: [{ rateDate: 'desc' }, { fetchedAt: 'desc' }],
      select: { rateDate: true, fetchedAt: true },
    }),
  ])
  if (!e) return null
  const decision = e.decisionBy?.toISOString().slice(0, 10) ?? null
  const rows: ValidityRow[] = e.supplierQuotes.map((q) => {
    const until =
      q.validUntil?.toISOString().slice(0, 10) ??
      validUntilOf(
        (q.quoteDate ?? q.receivedAt).toISOString().slice(0, 10),
        q.validityDays
      )
    const locked =
      q.currency === 'AED' || !q.fxRateToAed || !q.fxRateDate
        ? '—'
        : `${rateTrim(q.fxRateToAed.toString())} · ${dm(q.fxRateDate)}`
    return {
      quoteId: q.id,
      supplier: q.supplier.name,
      supplierRef: `${q.supplierRef ?? 'No quote no.'}${q.version > 1 ? ` v${q.version}` : ''}`,
      version: q.version,
      currency: q.currency,
      fxLocked: locked,
      fxStale: !!q.fxRate?.stale,
      validTo: until ? dm(until) : null,
      coverage: validityCoverage({ validUntil: until, decisionDate: decision }),
    }
  })
  return {
    enquiryRef: e.ref,
    decisionDate: decision ? dm(decision) : null,
    rows,
    rateDate: latest ? dm(latest.rateDate) : null,
    fetchedAt: latest
      ? latest.fetchedAt.toLocaleString('en-GB', {
          day: 'numeric',
          month: 'short',
          hour: '2-digit',
          minute: '2-digit',
          timeZone: 'Asia/Dubai',
        })
      : null,
    shortfalls: rows.filter((r) => r.coverage.kind === 'early' || r.coverage.kind === 'short'),
    today: localDateKey(new Date(), 'Asia/Dubai'),
  }
}
