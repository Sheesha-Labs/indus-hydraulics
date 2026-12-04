import 'server-only'
import type { WeekendTable } from '@indus/ops-core'
import { isWorkingDay } from '@indus/ops-core'
import { opsDb } from '@indus/ops-db'
import { dubaiDateKey, fxStale, zohoStateOf } from '../../lib/system-checks'
import { holidaysFor } from '../mail-send/slot'
import { getSetting } from '../settings/get'
import { getCircuit } from './provider-circuit'

/**
 * S36-T01 (board 220): the AI circuit, Zoho's sync and today's CBUAE rates as banner inputs. DB reads only
 * (no Zoho or CBUAE call). `fxLatest` is set only when the rates are late (undefined otherwise).
 */
export interface SystemStateInputs {
  ai: { since: Date; probeMinutes: number } | null
  zoho: { state: 'failing'; since: Date; message: string | null } | { state: 'degraded' } | null
  zohoCopy: string
  fxLatest?: string | null
}

export async function systemStateInputs(now = new Date()): Promise<SystemStateInputs> {
  const [states, circuit, zoho, holidays, weekends, latest] = await Promise.all([
    getSetting('system.states'),
    getCircuit('anthropic'),
    opsDb.integrationConnection.findUnique({
      where: { provider: 'zoho_books' },
      select: { status: true, lastSyncAt: true, lastError: true, updatedAt: true },
    }),
    holidaysFor(['AE'], now, 1),
    getSetting('calendar.country_weekends'),
    // The newest rate up to today: a row dated ahead (a fixture, a mistyped manual entry) never hides a missing day.
    opsDb.fxRate.findFirst({
      where: { source: 'cbuae', rateDate: { lte: new Date(`${dubaiDateKey(now)}T00:00:00Z`) } },
      orderBy: { rateDate: 'desc' },
      select: { rateDate: true },
    }),
  ])
  const local = new Date(now.getTime() + 4 * 3_600_000)
  const date = {
    year: local.getUTCFullYear(),
    month: local.getUTCMonth() + 1,
    day: local.getUTCDate(),
  }
  const workingDay = isWorkingDay(date, 'AE', holidays, weekends as WeekendTable)
  const hour = local.getUTCHours()
  const latestKey = latest ? latest.rateDate.toISOString().slice(0, 10) : null
  const stale = fxStale(now, {
    workingDay,
    staleAfter: states.fxStaleAfter,
    haveToday: latestKey === dubaiDateKey(now),
  })
  return {
    ai:
      circuit.state !== 'closed'
        ? { since: circuit.openedAt ?? now, probeMinutes: states.aiProbeMinutes }
        : null,
    zoho: zohoStateOf(zoho, now, {
      workingHours: workingDay && hour >= 8 && hour < 18,
      failingAfterMinutes: states.zohoFailingAfterMinutes,
    }),
    zohoCopy: states.zohoFailingCopy,
    ...(stale ? { fxLatest: latestKey } : {}),
  }
}
