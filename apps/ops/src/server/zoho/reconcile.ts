import 'server-only'
import { zohoContentKey, zohoDiff, type ZohoContent } from '@indus/ops-core'
import { opsDb, Prisma } from '@indus/ops-db'
import { mirrorZohoPayments, matchPayment } from '../orders/advance'
import { raiseNotification } from '../notify/raise'
import { zohoClient, type ZohoClient } from './client'

/**
 * Edited in Zoho, flagged — never overwritten (S27-T01, ADR-17).
 *
 *   reconcileObject   one object re-read from Zoho (the webhook's ops.zoho.object.changed, or the nightly run):
 *                     a document Ops pushed is compared with what Ops pushed (lines, dates, reference, notes,
 *                     terms); a difference sets changedInZohoAt and zohoDiff on zoho_object_map and tells KB once;
 *                     nothing is pushed back. A customer payment is mirrored and matched like the poll does.
 *   reconcileBatch    the nightly ops.zoho.reconcile: the documents Ops pushed in the last 400 days, oldest check
 *                     first, a page at a time
 */
type Module =
  | 'invoices'
  | 'creditnotes'
  | 'estimates'
  | 'customerpayments'
  | 'contacts'
  | 'bills'
  | 'vendorpayments'

/** A field absent from the object stays absent (undefined), so only what was sent is compared. */
const str = (r: Record<string, unknown>, k: string) =>
  !(k in r) ? undefined : typeof r[k] === 'string' ? (r[k] as string) : null

const pick = (r: Record<string, unknown>): ZohoContent => ({
  date: str(r, 'date'),
  due_date: str(r, 'due_date'),
  reference_number: str(r, 'reference_number'),
  currency_code: str(r, 'currency_code'),
  notes: str(r, 'notes'),
  terms: str(r, 'terms'),
  line_items: Array.isArray(r.line_items)
    ? (r.line_items as Array<Record<string, unknown>>).map((l) => ({
        name: typeof l.name === 'string' ? l.name : null,
        description: typeof l.description === 'string' ? l.description : null,
        quantity:
          typeof l.quantity === 'number' || typeof l.quantity === 'string' ? l.quantity : null,
        rate: typeof l.rate === 'number' || typeof l.rate === 'string' ? l.rate : null,
      }))
    : null,
})

/** Keep only the fields Ops sent, so a field Zoho fills by itself never reads as an edit. */
function sameShape(pushed: ZohoContent, theirs: ZohoContent): ZohoContent {
  return {
    date: pushed.date !== undefined ? theirs.date : undefined,
    due_date: pushed.due_date !== undefined ? theirs.due_date : undefined,
    reference_number: pushed.reference_number !== undefined ? theirs.reference_number : undefined,
    currency_code: pushed.currency_code !== undefined ? theirs.currency_code : undefined,
    notes: pushed.notes !== undefined ? theirs.notes : undefined,
    terms: pushed.terms !== undefined ? theirs.terms : undefined,
    line_items: theirs.line_items,
  }
}

async function fetchDoc(client: ZohoClient, module: Module, id: string) {
  if (module === 'invoices') return client.getInvoice(id)
  if (module === 'creditnotes') return client.getCreditNote(id)
  if (module === 'estimates')
    return client.getEstimate(id) as Promise<Record<string, unknown> | null>
  return null
}

export async function reconcileObject(
  module: Module,
  zohoId: string,
  deps: { client?: ZohoClient } = {}
): Promise<'changed' | 'same' | 'mirrored' | 'unknown'> {
  const client = deps.client ?? (await zohoClient())
  if (module === 'customerpayments') {
    const p = await client.getCustomerPayment(zohoId)
    if (!p) return 'unknown'
    const ids = await mirrorZohoPayments([
      {
        id: zohoId,
        amount: Number(p.amount ?? 0),
        currency: typeof p.currency_code === 'string' ? p.currency_code : 'AED',
        date: typeof p.date === 'string' ? p.date : new Date().toISOString().slice(0, 10),
        reference:
          typeof p.reference_number === 'string' && p.reference_number ? p.reference_number : null,
        customerId: p.customer_id != null ? String(p.customer_id) : null,
      },
    ])
    for (const id of ids) await matchPayment(id)
    const { mirrorInvoiceAllocations } = await import('../money/allocations-mirror')
    await mirrorInvoiceAllocations(zohoId, client)
    return 'mirrored'
  }
  const map = await opsDb.zohoObjectMap.findUnique({
    where: { zohoModule_zohoId: { zohoModule: module, zohoId } },
    select: { id: true, opsType: true, opsId: true, changedInZohoAt: true, zohoNumber: true },
  })
  if (!map?.opsId) return 'unknown'
  const pushed = await opsDb.zohoSyncLog.findFirst({
    where: { localId: map.opsId, status: 'done', payload: { not: { equals: null } } as never },
    orderBy: { at: 'desc' },
    select: { payload: true },
  })
  const doc = await fetchDoc(client, module, zohoId)
  if (!doc || !pushed?.payload) return 'unknown'
  const ours = pick(pushed.payload as Record<string, unknown>)
  const theirs = sameShape(ours, pick(doc as Record<string, unknown>))
  if (zohoContentKey(ours) === zohoContentKey(theirs)) {
    if (map.changedInZohoAt)
      await opsDb.zohoObjectMap.update({
        where: { id: map.id },
        data: { changedInZohoAt: null, zohoDiff: Prisma.DbNull, updatedAt: new Date() },
      })
    return 'same'
  }
  const diff = zohoDiff(ours, theirs)
  await opsDb.zohoObjectMap.update({
    where: { id: map.id },
    data: {
      changedInZohoAt: map.changedInZohoAt ?? new Date(),
      zohoDiff: diff as unknown as Prisma.InputJsonValue,
      updatedAt: new Date(),
    },
  })
  if (!map.changedInZohoAt)
    await raiseNotification({
      event: 'sync_error',
      severity: 'warning',
      title: `${map.zohoNumber ?? 'A document'} was changed in Zoho`,
      body: `${diff.length} field${diff.length === 1 ? '' : 's'} differ from what Operations sent (${diff
        .slice(0, 3)
        .map((d) => d.field)
        .join(', ')}). Operations does not push over it; correct it in Zoho or with a credit note.`,
      dedupeKey: `zoho:changed:${module}:${zohoId}`,
      actionUrl: '/settings/accounting',
    })
  return 'changed'
}

/** The documents Ops pushed, oldest check first: one page for the nightly run. */
export async function reconcileTargets(
  limit = 50,
  offset = 0
): Promise<Array<{ module: Module; zohoId: string }>> {
  const rows = await opsDb.zohoObjectMap.findMany({
    where: {
      zohoModule: { in: ['invoices', 'creditnotes', 'estimates'] },
      opsId: { not: null },
      opsVersionPushed: { not: null },
      createdAt: { gte: new Date(Date.now() - 400 * 86_400_000) },
    },
    orderBy: { updatedAt: 'asc' },
    skip: offset,
    take: limit,
    select: { zohoModule: true, zohoId: true },
  })
  return rows.map((r) => ({ module: r.zohoModule as Module, zohoId: r.zohoId }))
}

export async function reconcileBatch(
  targets: Array<{ module: Module; zohoId: string }>
): Promise<{ changed: number; same: number; unknown: number }> {
  const out = { changed: 0, same: 0, unknown: 0 }
  if (!targets.length) return out
  const client = await zohoClient()
  for (const t of targets) {
    const r = await reconcileObject(t.module, t.zohoId, { client })
    if (r === 'changed') out.changed += 1
    else if (r === 'same') out.same += 1
    else out.unknown += 1
  }
  return out
}
