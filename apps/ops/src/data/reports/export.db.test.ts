import { afterAll, describe, expect, it, vi } from 'vitest'
import { opsDb } from '@indus/ops-db'
import { localDatabaseUrl } from '../../server/mail-send/testing/fixture'

/**
 * Report exports (S33-T05): the Owner gets every column, a Helper without margins gets no sensitive column (absent,
 * not blank), a Helper with margins gets them all; a long export is cut at the cap with a closing note. Freshness:
 * stale only during desk hours with an old Zoho cursor.
 */
const DB_URL = localDatabaseUrl()
vi.mock('@sentry/nextjs', () => ({ captureException: () => undefined, withScope: () => undefined }))
vi.mock('next/cache', () => ({ unstable_cache: (fn: () => unknown) => fn, revalidateTag: () => undefined }))

const { exportReport, finish, OVERDUE_COLUMNS } = await import('./export')
const { reportFreshness } = await import('./shared')

const owner = { id: '00000000-0000-7000-8000-0000000000a1', role: 'owner' as const, canSeeMargins: true, canSendSupplierMail: true, canEditChaserRules: true }
const helper = { ...owner, id: '00000000-0000-7000-8000-0000000000a2', role: 'helper' as const, canSeeMargins: false }
const header = (csv: string) => csv.replace(/^\uFEFF/, '').split('\r\n')[0] ?? ''

describe('report freshness', () => {
  const now = new Date('2026-12-07T10:00:00+04:00')
  it('is stale only with an old cursor during desk hours', () => {
    const old = new Date(now.getTime() - 3 * 3_600_000)
    expect(reportFreshness({ zohoAt: old, deskNow: true, staleMinutes: 60, now }).stale).toBe(true)
    expect(reportFreshness({ zohoAt: old, deskNow: false, staleMinutes: 60, now }).stale).toBe(false)
    expect(reportFreshness({ zohoAt: new Date(now.getTime() - 600_000), deskNow: true, staleMinutes: 60, now }).stale).toBe(false)
    expect(reportFreshness({ zohoAt: null, deskNow: true, staleMinutes: 60, now })).toEqual({ stale: false, at: null })
  })
})

describe('export truncation', () => {
  it('cuts at the cap with a closing note', () => {
    const rows = Array.from({ length: 5 }, (_, i) => ({ item_type: 'invoice', ref: `R${i}`, label: null, enquiry_ref: null, value_aed: null, value_note: null, due_at: null, overdue_minutes: i, waits_on: 'owner', user_name: null, action_key: 'call_accounts', margin_pct: null }))
    const r = finish(OVERDUE_COLUMNS, rows, owner, 'overdue:everyone', '2026-12-04', 3)
    expect(r).toMatchObject({ rows: 3, truncated: true, filename: 'indus-overdue-everyone-2026-12-04.csv' })
    expect(r.csv.trimEnd().split('\r\n').at(-1)).toBe('Truncated at 3 rows: narrow the filter for the rest.')
  })
})

describe.skipIf(!DB_URL)('report exports · local database', () => {
  afterAll(async () => {
    await opsDb.$disconnect()
  })

  it('Owner gets every column; a Helper without margins gets none of the sensitive ones', async () => {
    const o = await exportReport({ report: 'pipeline', owner: 'all' }, owner)
    expect(header(o.csv)).toContain('Margin %,Gross profit AED')
    expect(o.masked).toBe(false)
    const h = await exportReport({ report: 'pipeline', owner: 'all' }, helper)
    expect(header(h.csv)).not.toContain('Margin %')
    expect(header(h.csv)).not.toContain('Gross profit')
    expect(h.masked).toBe(true)
    expect(header(h.csv).split(',').length).toBe(header(o.csv).split(',').length - 2)
    const hm = await exportReport({ report: 'pipeline', owner: 'all' }, { ...helper, canSeeMargins: true })
    expect(header(hm.csv)).toBe(header(o.csv))
  })

  it('every report exports with its own header', async () => {
    expect(header((await exportReport({ report: 'overdue', scope: 'everyone' }, owner)).csv)).toMatch(/^Type,Reference,Item,Enquiry,Value AED/)
    expect(header((await exportReport({ report: 'winloss', period: '12m' }, helper)).csv)).not.toContain('Landed cost')
  })
})
