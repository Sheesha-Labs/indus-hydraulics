import 'server-only'
import { unstable_cache } from 'next/cache'
import { opsDb, type $Enums } from '@indus/ops-db'
import { SafeError } from '../../lib/safe-message'
import { zohoClient } from './client'
import { ZohoError } from './types'

/**
 * Board 205 · mapping (S27-T01). What Zoho must know for a push to succeed: the two tax rates, the four accounts,
 * the currencies on open documents, and a Zoho contact for every client with an open document. Taxes, items,
 * accounts and currencies are read from Zoho (settings READ) and cached for an hour (tag zoho-reference); a mapping
 * is saved by the Owner and re-queues nothing by itself (the sync log's "retry" does).
 */
export type MappingSection = 'tax_rate' | 'account' | 'currency' | 'item'

export const REQUIRED: Record<MappingSection, Array<{ key: string; label: string }>> = {
  tax_rate: [
    { key: 'standard', label: 'Standard 5%' },
    { key: 'zero_rated', label: 'Zero-rated (export)' },
  ],
  account: [
    { key: 'sales', label: 'Sales' },
    { key: 'purchases', label: 'Purchases' },
    { key: 'bank_charges', label: 'Bank charges' },
    { key: 'fx_gain_loss', label: 'Exchange gain or loss' },
  ],
  item: [{ key: 'default', label: 'Default item (lines without a part)' }],
  currency: [],
}

const REF_KIND: Record<MappingSection, 'taxes' | 'accounts' | 'currencies' | 'items'> = {
  tax_rate: 'taxes',
  account: 'accounts',
  currency: 'currencies',
  item: 'items',
}

export type ZohoRef = { id: string; name: string; extra?: string }

async function readReference(
  kind: 'taxes' | 'items' | 'accounts' | 'currencies'
): Promise<ZohoRef[]> {
  try {
    return await (await zohoClient()).listReference(kind)
  } catch (e) {
    if (e instanceof ZohoError) return []
    throw e
  }
}

export const zohoReference = unstable_cache(
  async () => {
    const [taxes, accounts, currencies, items] = await Promise.all([
      readReference('taxes'),
      readReference('accounts'),
      readReference('currencies'),
      readReference('items'),
    ])
    return { taxes, accounts, currencies, items }
  },
  ['zoho-reference'],
  { tags: ['zoho-reference'], revalidate: 3600 }
)

export interface MappingRow {
  key: string
  label: string
  zohoId: string | null
  zohoLabel: string | null
}

export interface MappingView {
  sections: Array<{
    section: MappingSection
    title: string
    rows: MappingRow[]
    options: ZohoRef[]
    mapped: number
    total: number
  }>
  contacts: { linked: number; total: number; missing: Array<{ id: string; name: string }> }
}

/** The currencies on open client documents and orders, plus AED. */
async function openCurrencies(): Promise<string[]> {
  const [inv, ord] = await Promise.all([
    opsDb.clientInvoice.findMany({
      where: { status: { notIn: ['void', 'paid', 'written_off'] } },
      distinct: ['currency'],
      select: { currency: true },
    }),
    opsDb.order.findMany({
      where: { closedAt: null, cancelledAt: null },
      distinct: ['currency'],
      select: { currency: true },
    }),
  ])
  return [...new Set(['AED', ...inv.map((r) => r.currency), ...ord.map((r) => r.currency)])].sort()
}

export async function mappingView(): Promise<MappingView> {
  const [rows, ref, ccys, clients] = await Promise.all([
    opsDb.zohoMapping.findMany({
      select: { object: true, localKey: true, zohoId: true, label: true },
    }),
    zohoReference(),
    openCurrencies(),
    opsDb.company.findMany({
      where: {
        isClient: true,
        OR: [
          { clientInvoices: { some: { status: { notIn: ['void', 'paid', 'written_off'] } } } },
          { orders: { some: { closedAt: null, cancelledAt: null } } },
        ],
      },
      orderBy: { name: 'asc' },
      take: 500,
      select: { id: true, name: true, zohoContactId: true },
    }),
  ])
  const options: Record<MappingSection, ZohoRef[]> = {
    tax_rate: ref.taxes,
    account: ref.accounts,
    currency: ref.currencies,
    item: ref.items,
  }
  const required: Record<MappingSection, Array<{ key: string; label: string }>> = {
    ...REQUIRED,
    currency: ccys.map((c) => ({ key: c, label: c })),
  }
  const titles: Record<MappingSection, string> = {
    tax_rate: 'Tax rates',
    account: 'Accounts',
    item: 'Items',
    currency: 'Currencies',
  }
  const sections = (['tax_rate', 'account', 'item', 'currency'] as const).map((section) => {
    const list = required[section].map((r) => {
      const m = rows.find((x) => x.object === section && x.localKey === r.key)
      return {
        key: r.key,
        label: r.label,
        zohoId: m?.zohoId ?? null,
        zohoLabel: m?.label ?? options[section].find((o) => o.id === m?.zohoId)?.name ?? null,
      }
    })
    return {
      section,
      title: titles[section],
      rows: list,
      options: options[section],
      mapped: list.filter((r) => r.zohoId).length,
      total: list.length,
    }
  })
  return {
    sections,
    contacts: {
      linked: clients.filter((c) => c.zohoContactId).length,
      total: clients.length,
      missing: clients
        .filter((c) => !c.zohoContactId)
        .slice(0, 20)
        .map((c) => ({ id: c.id, name: c.name })),
    },
  }
}

/** Save one mapping (the Owner's): our key to a Zoho id; clearing removes it. */
export async function saveZohoMapping(i: {
  section: MappingSection
  localKey: string
  zohoId: string | null
}): Promise<void> {
  const object = i.section as $Enums.ZohoObject
  if (!i.zohoId) {
    await opsDb.zohoMapping.deleteMany({ where: { object, localKey: i.localKey } })
    return
  }
  const ref = await zohoReference()
  const opts =
    i.section === 'tax_rate'
      ? ref.taxes
      : i.section === 'account'
        ? ref.accounts
        : i.section === 'currency'
          ? ref.currencies
          : ref.items
  const hit = opts.find((o) => o.id === i.zohoId)
  if (opts.length && !hit)
    throw new SafeError('That is not in Zoho Books any more; reload the page.')
  const clash = await opsDb.zohoMapping.findFirst({
    where: { object, zohoId: i.zohoId, NOT: { localKey: i.localKey } },
    select: { localKey: true },
  })
  if (clash)
    throw new SafeError(
      `That Zoho ${i.section.replace('_', ' ')} is already mapped to ${clash.localKey}.`
    )
  await opsDb.zohoMapping.upsert({
    where: { object_localKey: { object, localKey: i.localKey } },
    create: { object, localKey: i.localKey, zohoId: i.zohoId, label: hit?.name ?? null },
    update: { zohoId: i.zohoId, label: hit?.name ?? null },
  })
}
