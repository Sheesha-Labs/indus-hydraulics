import 'server-only'
import { opsDb } from '@indus/ops-db'
import { importEstimate, type HistoryMonths, type ImportSourceKey } from '@indus/ops-core'
import { aiLedger } from '../assistant/ai-ledger'
import * as P1 from '../assistant/prompts/import-classify.v1'
import * as P3 from '../assistant/prompts/import-enquiry.v1'
import { gmailFor } from '../gmail/mailbox-client'
import { zohoClient } from '../zoho/client'
import { withLegacy } from './legacy/db'
import { legacyOpts } from './sources/legacy-admin'

/**
 * Board 116's counts and estimate (S20-T03, C33). Gmail's resultSizeEstimate per selected mailbox for the range,
 * Zoho's estimates, invoices and contacts (200 a page, at most 20 pages: "<n>+"), the old admin's counts through the
 * import role, and the time and cost from ops-core importEstimate at the model registry's prices. Cached ten minutes
 * per input, so moving the switches does not re-read Gmail and Zoho every time.
 */
export type ScopeEstimate = {
  mailboxes: Record<
    'gmail_sales' | 'gmail_purchase',
    { address: string; status: string; messages: number | null; threads: number | null } | null
  >
  zoho: {
    connected: boolean
    connectedAt: string | null
    estimates: string
    invoices: string
    contacts: string
  } | null
  legacy: {
    enquiries: number
    suppliers: number
    supplierOffers: number
    quotations: number
    quotationsWithPdf: number
    accounts: number
    contacts: number
    callbacks: number
  } | null
  hours: number
  usd: number
}

const cache = new Map<string, { at: number; value: ScopeEstimate }>()
const TTL = 10 * 60_000

async function gmailCount(mailboxId: string, monthsBack: number): Promise<number | null> {
  const after = new Date(Date.now() - monthsBack * 31 * 86_400_000)
  const q = `after:${after.getUTCFullYear()}/${after.getUTCMonth() + 1}/${after.getUTCDate()} -in:chats`
  try {
    const r = await gmailFor(mailboxId, 'backfill').messages.list({ q, maxResults: 1 })
    return (r as { resultSizeEstimate?: number }).resultSizeEstimate ?? null
  } catch {
    return null
  }
}

async function zohoCounts(): Promise<ScopeEstimate['zoho']> {
  const conn = await opsDb.integrationConnection.findUnique({
    where: { provider: 'zoho_books' },
    select: { status: true, connectedAt: true, externalOrg: true },
  })
  if (conn?.status !== 'connected' || !conn.externalOrg)
    return { connected: false, connectedAt: null, estimates: '0', invoices: '0', contacts: '0' }
  try {
    const client = await zohoClient()
    const count = async (module: 'estimates' | 'invoices' | 'contacts') => {
      let n = 0
      for (let page = 1; page <= 20; page += 1) {
        const r = await client.listModule(module, page)
        n += r.items.length
        if (!r.hasMore) return String(n)
      }
      return `${n}+`
    }
    return {
      connected: true,
      connectedAt: conn.connectedAt?.toISOString() ?? null,
      estimates: await count('estimates'),
      invoices: await count('invoices'),
      contacts: await count('contacts'),
    }
  } catch {
    return {
      connected: true,
      connectedAt: conn.connectedAt?.toISOString() ?? null,
      estimates: '?',
      invoices: '?',
      contacts: '?',
    }
  }
}

async function legacyCounts(): Promise<ScopeEstimate['legacy']> {
  return withLegacy(async (r) => {
    const [enquiries, suppliers, supplierOffers, quotations, accounts, contacts, callbacks] =
      await Promise.all([
        r.count('enquiries'),
        r.count('suppliers'),
        r.count('supplier_offer_lines'),
        r.count('quotes'),
        r.count('accounts'),
        r.count('account_contacts'),
        r.count('callback_leads'),
      ])
    return {
      enquiries,
      suppliers,
      supplierOffers,
      quotations,
      quotationsWithPdf: quotations,
      accounts,
      contacts,
      callbacks,
    }
  }, legacyOpts).catch(() => null)
}

export async function estimateImportScope(input: {
  sources: readonly ImportSourceKey[]
  monthsBack: HistoryMonths
}): Promise<ScopeEstimate> {
  const key = `${[...input.sources].sort().join(',')}:${input.monthsBack}`
  const hit = cache.get(key)
  if (hit && Date.now() - hit.at < TTL) return hit.value
  const boxes = await opsDb.mailbox.findMany({
    where: { role: { in: ['client', 'supplier'] } },
    orderBy: { createdAt: 'asc' },
    select: { id: true, address: true, role: true, status: true },
  })
  const pick = async (role: 'client' | 'supplier', source: 'gmail_sales' | 'gmail_purchase') => {
    const b = boxes.find((x) => x.role === role)
    if (!b) return null
    const messages = input.sources.includes(source)
      ? await gmailCount(b.id, input.monthsBack)
      : null
    return {
      address: b.address,
      status: b.status,
      messages,
      threads: messages === null ? null : Math.ceil(messages / 3),
    }
  }
  const [sales, purchase, zoho, legacy, small, large] = await Promise.all([
    pick('client', 'gmail_sales'),
    pick('supplier', 'gmail_purchase'),
    zohoCounts(),
    legacyCounts(),
    aiLedger.prices(P1.MODEL, new Date()).catch(() => null),
    aiLedger.prices(P3.MODEL, new Date()).catch(() => null),
  ])
  const est = importEstimate({
    messages: { sales: sales?.messages ?? 0, purchase: purchase?.messages ?? 0 },
    small: {
      inputPerMtok: Number(small?.inputPerM ?? 1),
      outputPerMtok: Number(small?.outputPerM ?? 5),
    },
    large: {
      inputPerMtok: Number(large?.inputPerM ?? 3),
      outputPerMtok: Number(large?.outputPerM ?? 15),
    },
  })
  const value: ScopeEstimate = {
    mailboxes: { gmail_sales: sales, gmail_purchase: purchase },
    zoho,
    legacy,
    hours: est.hours,
    usd: est.usd,
  }
  cache.set(key, { at: Date.now(), value })
  return value
}
