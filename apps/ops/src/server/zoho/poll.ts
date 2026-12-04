import 'server-only'
import { matchPayment, mirrorZohoPayments } from '../orders/advance'
import { opsDb } from '@indus/ops-db'
import { isWorkingDay, parseIndusQ, type WeekendTable } from '@indus/ops-core'
import { holidaysFor } from '../mail-send/slot'
import { getSetting } from '../settings/get'
import { zohoClient, type ZohoClient } from './client'
import { MODULE_KEYS, ZOHO_MODULES, type ZohoModule } from './types'

/**
 * The Zoho read poll (S20-T01, 08-map-integrations §4.4). Polling is the source of truth: every 15 minutes in UAE
 * working hours (08:00–18:00 on working days from the work calendar), hourly otherwise. For each module the list
 * is read newest change first until a record is older than the stored cursor less the overlap (10 minutes absorbs
 * clock skew); each page is written (zoho_object_map upserts, INDUS/Q observations from estimates) before the
 * cursor moves. The poll creates no company, quotation or payment: the history import (S20) and Money (S27) own
 * those.
 */
export const POLL_PAGE_LIMIT = 20

/** Whether this cron tick should read Zoho: always in working hours, on the hour otherwise. */
export function pollDue(
  at: Date,
  calendar: { holidays: Parameters<typeof isWorkingDay>[2]; weekends: WeekendTable }
): boolean {
  const local = new Date(at.getTime() + 4 * 3_600_000)
  const date = {
    year: local.getUTCFullYear(),
    month: local.getUTCMonth() + 1,
    day: local.getUTCDate(),
  }
  const hour = local.getUTCHours()
  const working =
    isWorkingDay(date, 'AE', calendar.holidays, calendar.weekends) && hour >= 8 && hour < 18
  return working || local.getUTCMinutes() < 5
}

export async function zohoPollDue(at = new Date()): Promise<boolean> {
  const [holidays, weekends] = await Promise.all([
    holidaysFor(['AE'], at, 2),
    getSetting('calendar.country_weekends'),
  ])
  return pollDue(at, { holidays, weekends: weekends as WeekendTable })
}

export type PageResult = {
  module: ZohoModule
  page: number
  written: number
  observations: number
  /** Another page should be read. */
  more: boolean
  /** The newest last_modified_time seen on this page (ISO). */
  newest: string | null
}

const lmt = (row: Record<string, unknown>) => {
  const v = row.last_modified_time
  if (typeof v !== 'string') return null
  const t = Date.parse(v)
  return Number.isNaN(t) ? null : new Date(t)
}

/** Read and write one page of one module. Pure of the cursor: the caller moves it after this returns. */
export async function pollPage(
  module: ZohoModule,
  page: number,
  since: Date | null,
  client?: ZohoClient
): Promise<PageResult> {
  const c = client ?? (await zohoClient())
  const res = await c.listModule<Record<string, unknown>>(module, page)
  const keys = MODULE_KEYS[module]
  let written = 0
  let observations = 0
  let older = false
  let newest: Date | null = null
  const rows: Array<{ id: string; number: string | null; modified: Date | null }> = []
  for (const r of res.items) {
    const modified = lmt(r)
    if (since && modified && modified < since) {
      older = true
      break
    }
    const id = r[keys.id]
    if (typeof id !== 'string' && typeof id !== 'number') continue
    const number =
      keys.number && typeof r[keys.number] === 'string' ? (r[keys.number] as string) : null
    rows.push({ id: String(id), number, modified })
    if (modified && (!newest || modified > newest)) newest = modified
  }
  // At most 200 rows a page, so one transaction per page stays well under the 500-row cap.
  await opsDb.$transaction(async (tx) => {
    for (const row of rows) {
      await tx.zohoObjectMap.upsert({
        where: { zohoModule_zohoId: { zohoModule: module, zohoId: row.id } },
        create: {
          zohoModule: module,
          zohoId: row.id,
          zohoNumber: row.number,
          zohoLastModified: row.modified,
        },
        update: { zohoNumber: row.number, zohoLastModified: row.modified, updatedAt: new Date() },
      })
      written += 1
    }
    if (module === 'estimates') {
      const obs = rows.flatMap((row) => {
        const n = parseIndusQ(row.number)
        return n
          ? [
              {
                sequenceKey: 'quotation',
                formatted: n.canonical,
                value: BigInt(n.value),
                source: 'zoho' as const,
                sourceRef: `zoho.estimate:${row.id}`,
              },
            ]
          : []
      })
      if (obs.length)
        observations = (
          await tx.externalNumberObservation.createMany({ data: obs, skipDuplicates: true })
        ).count
    }
  })
  // S24-T03: a customer payment is mirrored and matched against the open advance proformas (after the commit).
  if (module === 'customerpayments') {
    const pays = res.items
      .filter((r) => rows.some((x) => x.id === String(r.payment_id)))
      .map((r) => ({
        id: String(r.payment_id),
        amount: Number(r.amount ?? 0),
        currency: typeof r.currency_code === 'string' ? r.currency_code : 'AED',
        date: typeof r.date === 'string' ? r.date : new Date().toISOString().slice(0, 10),
        reference:
          typeof r.reference_number === 'string' && r.reference_number ? r.reference_number : null,
        customerId: r.customer_id != null ? String(r.customer_id) : null,
      }))
    for (const id of await mirrorZohoPayments(pays)) await matchPayment(id)
    // S27-T03: what each payment was applied to in Zoho becomes allocations on our tax invoices (Zoho wins on money).
    const { mirrorInvoiceAllocations } = await import('../money/allocations-mirror')
    for (const p of pays) await mirrorInvoiceAllocations(p.id, c)
  }
  return {
    module,
    page,
    written,
    observations,
    more: res.hasMore && !older && page < POLL_PAGE_LIMIT,
    newest: newest?.toISOString() ?? null,
  }
}

/** The stored cursor for a module, less its overlap: where reading may stop. */
export async function cursorFor(
  module: ZohoModule
): Promise<{ since: Date | null; reached: Date | null }> {
  const c = await opsDb.zohoSyncCursor.findUnique({ where: { module } })
  if (!c?.lastModifiedTime) return { since: null, reached: null }
  return {
    since: new Date(c.lastModifiedTime.getTime() - c.overlapMinutes * 60_000),
    reached: c.lastModifiedTime,
  }
}

/** Move a module's cursor forward (never back) once its pages are written. */
export async function advanceCursor(
  module: ZohoModule,
  newest: string | null,
  pages: number
): Promise<void> {
  const prev = await opsDb.zohoSyncCursor.findUnique({
    where: { module },
    select: { lastModifiedTime: true },
  })
  const next = newest ? new Date(newest) : null
  const keep =
    prev?.lastModifiedTime && (!next || prev.lastModifiedTime > next) ? prev.lastModifiedTime : next
  const now = new Date()
  await opsDb.zohoSyncCursor.upsert({
    where: { module },
    create: { module, lastModifiedTime: keep, lastRunAt: now, lastPage: pages, updatedAt: now },
    update: { lastModifiedTime: keep, lastRunAt: now, lastPage: pages, updatedAt: now },
  })
  await opsDb.integrationConnection.updateMany({
    where: { provider: 'zoho_books' },
    data: { lastSyncAt: now },
  })
}

/** Whether there is anything to poll: connected and an organisation pinned. */
export async function zohoReady(): Promise<boolean> {
  const c = await opsDb.integrationConnection.findUnique({
    where: { provider: 'zoho_books' },
    select: { status: true, externalOrg: true },
  })
  return c?.status === 'connected' && !!c.externalOrg
}

export { ZOHO_MODULES }
