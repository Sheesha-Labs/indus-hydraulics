import 'server-only'
import { DEFAULT_COUNTRY_WEEKENDS, pickLockRate, type LockPick } from '@indus/ops-core'
import type { Prisma } from '@indus/ops-db'
import { holidaysFor } from '../mail-send/slot'
import { getSettings } from '../settings/get'

/**
 * The FX lock of one supplier quote (S15-T02, ADR-18): the latest rate on or before its quote date (the date it
 * was received when it prints none). A v2 relocks at its own capture. Returns the pick and the columns to write;
 * the caller writes them with writeTracked inside its own transaction (persist, S15-T03).
 */
export interface FxLockPatch {
  fxRateId: string | null
  fxRateToAed: string | null
  fxRateDate: Date | null
  fxLockedAt: Date | null
}

export async function fxLockFor(
  q: { currency: string | null; quoteDate: string | null; receivedAt: Date },
  tx: Pick<Prisma.TransactionClient, 'fxRate' | 'holiday' | 'workCalendarDay'>,
  now = new Date()
): Promise<{ pick: LockPick | null; patch: FxLockPatch | null }> {
  if (!q.currency) return { pick: null, patch: null }
  const date = q.quoteDate ?? q.receivedAt.toISOString().slice(0, 10)
  const from = new Date(`${date}T00:00:00Z`)
  const [[sanity, weekends], holidays, rates] = await Promise.all([
    getSettings(['fx.sanity', 'calendar.country_weekends'] as const),
    holidaysFor(['AE'], new Date(from.getTime() - 40 * 86_400_000), 42, tx),
    tx.fxRate.findMany({
      where: { currency: q.currency, rateDate: { lte: from, gte: new Date(from.getTime() - 60 * 86_400_000) } },
      select: { id: true, currency: true, rateToAed: true, rateDate: true, source: true, stale: true },
      orderBy: { rateDate: 'desc' },
      take: 20,
    }),
  ])
  const pick = pickLockRate(
    rates.map((r) => ({
      id: r.id,
      currency: r.currency,
      rateToAed: r.rateToAed.toString(),
      rateDate: r.rateDate.toISOString().slice(0, 10),
      source: r.source,
      stale: r.stale,
    })),
    {
      currency: q.currency,
      quoteDate: date,
      holidays,
      weekends: weekends ?? DEFAULT_COUNTRY_WEEKENDS,
      maxAgeWorkingDays: sanity.lockMaxAgeWorkingDays,
    }
  )
  if (pick.kind === 'none_needed')
    return { pick, patch: { fxRateId: null, fxRateToAed: '1', fxRateDate: null, fxLockedAt: now } }
  if (pick.kind === 'locked')
    return {
      pick,
      patch: {
        fxRateId: pick.rateId,
        fxRateToAed: pick.rate,
        fxRateDate: new Date(`${pick.rateDate}T00:00:00Z`),
        fxLockedAt: now,
      },
    }
  return { pick, patch: null }
}
