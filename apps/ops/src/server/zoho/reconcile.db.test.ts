import { afterAll, describe, expect, it, vi } from 'vitest'
import { opsDb, PrismaClient } from '@indus/ops-db'
import { localDatabaseUrl } from '../mail-send/testing/fixture'

/**
 * S27-T01 on the local database: a pushed invoice edited in Zoho is flagged with its diff (KB told once) and nothing is
 * pushed back; a field Zoho fills by itself is not an edit; back in step, the flag clears.
 */
const DB_URL = localDatabaseUrl()
vi.mock('@sentry/nextjs', () => ({ captureException: () => undefined, withScope: () => undefined }))
vi.mock('next/cache', () => ({
  unstable_cache: (fn: () => unknown) => fn,
  revalidateTag: () => undefined,
}))
const told: string[] = []
vi.mock('../notify/raise', () => ({
  raiseNotification: async (n: { title: string }) => void told.push(n.title),
}))

const { reconcileObject } = await import('./reconcile')

describe.skipIf(!DB_URL)('Zoho reconcile · local database', () => {
  const stamp = String(Date.now()).slice(-7)
  const zohoId = `46${stamp}`
  const localId = '01a24000-0000-7000-8000-' + stamp.padStart(12, '0')
  const pushed = {
    invoice_number: `INDUS/INV9${stamp}`,
    date: '2026-12-04',
    due_date: '2027-01-03',
    reference_number: 'PO-1',
    currency_code: 'AED',
    line_items: [{ name: 'X', description: 'Hose', quantity: 2, rate: 100 }],
  }
  let zoho: Record<string, unknown> = {}
  const calls: string[] = []
  const client = {
    getInvoice: async () => zoho,
    request: async (m: string) => {
      calls.push(m)
      return {}
    },
  } as never

  afterAll(async () => {
    // ops_app may not delete these; the superuser removes the test rows.
    const su = new PrismaClient({
      datasourceUrl: 'postgresql://postgres:postgres@localhost:54329/ops_s04',
    })
    await su.$transaction(async (t) => {
      await t.$executeRawUnsafe(`SET LOCAL session_replication_role = replica`)
      await t.$executeRawUnsafe(
        `DELETE FROM ops.zoho_object_map WHERE "zohoModule" = 'invoices' AND "zohoId" = $1`,
        zohoId
      )
      await t.$executeRawUnsafe(`DELETE FROM ops.zoho_sync_log WHERE "localId" = $1::uuid`, localId)
    })
    await su.$disconnect()
    await opsDb.$disconnect()
  })

  it('flags an edit made in Zoho, ignores fields Zoho fills, clears when back in step', async () => {
    await opsDb.zohoObjectMap.create({
      data: {
        opsType: 'client_invoice',
        opsId: localId,
        zohoModule: 'invoices',
        zohoId,
        zohoNumber: pushed.invoice_number,
        opsVersionPushed: 1,
      },
    })
    await opsDb.zohoSyncLog.create({
      data: {
        direction: 'push',
        object: 'invoice',
        localType: 'client_invoice',
        localId,
        zohoId,
        summary: 'Created',
        status: 'done',
        payload: pushed,
      },
    })
    zoho = { ...pushed, notes: 'Thank you for your business.', total: 210, status: 'sent' }
    expect(await reconcileObject('invoices', zohoId, { client })).toBe('same')
    zoho = { ...zoho, line_items: [{ name: 'X', description: 'Hose', quantity: 3, rate: 100 }] }
    expect(await reconcileObject('invoices', zohoId, { client })).toBe('changed')
    const m = await opsDb.zohoObjectMap.findUniqueOrThrow({
      where: { zohoModule_zohoId: { zohoModule: 'invoices', zohoId } },
    })
    expect(m.changedInZohoAt).not.toBeNull()
    expect(m.zohoDiff).toEqual([{ field: 'Line 1 quantity', ours: '2.00', theirs: '3.00' }])
    expect(told).toHaveLength(1)
    expect(await reconcileObject('invoices', zohoId, { client })).toBe('changed')
    expect(told).toHaveLength(1)
    expect(calls).toEqual([])
    zoho = { ...pushed }
    expect(await reconcileObject('invoices', zohoId, { client })).toBe('same')
    expect(
      (
        await opsDb.zohoObjectMap.findUniqueOrThrow({
          where: { zohoModule_zohoId: { zohoModule: 'invoices', zohoId } },
        })
      ).changedInZohoAt
    ).toBeNull()
  })
})
