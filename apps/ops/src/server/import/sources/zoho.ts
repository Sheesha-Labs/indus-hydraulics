import 'server-only'
import { opsDb, type Prisma } from '@indus/ops-db'
import { importConfidence, parseIndusQ } from '@indus/ops-core'
import { upsertCandidate } from '../candidates'
import type { StagePageInput, StagePageResult } from '../types'
import { zohoClient, type ZohoClient } from '../../zoho/client'
import {
  ZohoError,
  type ZohoContactRow,
  type ZohoEstimateRow,
  type ZohoInvoiceRow,
} from '../../zoho/types'
import type { StagePart } from './compose'

/**
 * Zoho Books as an import source (S20-T02b, stage "Matching Zoho"), read-only through the S20-T01 client:
 *   contacts   company candidates (customer → client, vendor → supplier) carrying the Zoho id
 *   estimates  quotation candidates (`zoho.estimate:<id>`) with their lines, and INDUS/Q observations (source zoho)
 *   invoices   order candidates; an invoice that names an INDUS/Q in its reference makes that quotation Won
 * Newest change first, stopping at the job's window. A disconnected Zoho pauses only this stage ("Reconnect"); a spent
 * daily allowance waits an hour; mail stages carry on either way.
 */
type Cursor = { module: 'contacts' | 'estimates' | 'invoices' | 'done'; page: number }
const ORDER = ['contacts', 'estimates', 'invoices', 'done'] as const
const SRC = 'zoho_books' as const
const json = (v: unknown) => v as Prisma.InputJsonValue

/** Test seam: the client the stage uses. */
export const zohoSource: { client?: () => Promise<ZohoClient> } = {}

const inWindow = (date: string | undefined, since: Date) => !date || new Date(date) >= since

const domainOf = (v?: string) => {
  if (!v) return null
  const d = v.includes('@')
    ? v.split('@')[1]
    : v
        .replace(/^https?:\/\//, '')
        .replace(/^www\./, '')
        .split('/')[0]
  return d?.toLowerCase() || null
}

async function contacts(jobId: string, rows: ZohoContactRow[]): Promise<number> {
  for (const c of rows) {
    const domain = domainOf(c.email) ?? domainOf(c.website)
    await upsertCandidate({
      jobId,
      entity: 'company',
      sourceSystem: SRC,
      sourceKey: `zoho.contact:${c.contact_id}`,
      payload: json({
        name: c.company_name || c.contact_name,
        type: c.contact_type === 'vendor' ? 'supplier' : 'client',
        domains: domain ? [domain] : [],
        trn: c.tax_reg_no ?? null,
        contacts: c.email ? [{ name: c.contact_name, email: c.email.toLowerCase() }] : [],
        seen: { first: null, last: c.last_modified_time ?? null },
        volume: { enquiries: 0, rfqs: 0, threads: 0 },
        zohoContactId: c.contact_id,
      }),
      evidence: json([`Zoho contact: ${c.contact_name}`]),
      confidence: importConfidence({ zohoId: true, domainMatch: !!domain }),
    })
  }
  return rows.length
}

async function estimates(
  jobId: string,
  client: ZohoClient,
  rows: ZohoEstimateRow[]
): Promise<{ made: number; observed: number }> {
  let made = 0
  const observations: Prisma.ExternalNumberObservationCreateManyInput[] = []
  for (const e of rows) {
    const n = parseIndusQ(e.estimate_number)
    if (!n) continue
    observations.push({
      sequenceKey: 'quotation',
      formatted: n.canonical,
      value: BigInt(n.value),
      source: 'zoho',
      sourceRef: `zoho.estimate:${e.estimate_id}`,
      observedAt: e.date ? new Date(e.date) : new Date(),
    })
    const detail = await client.getEstimate(e.estimate_id)
    const status = /accepted|invoiced/i.test(e.status ?? '')
      ? 'won'
      : /declined|expired/i.test(e.status ?? '')
        ? 'lost'
        : 'sent'
    await upsertCandidate({
      jobId,
      entity: 'quotation',
      sourceSystem: SRC,
      sourceKey: `zoho.estimate:${e.estimate_id}`,
      payload: json({
        number: n.canonical,
        revision: n.revision ?? 1,
        date: e.date ?? null,
        currency: e.currency_code ?? 'AED',
        total: String(e.total ?? 0),
        status,
        enquiryKey: null,
        customerZohoId: e.customer_id ?? null,
        customerName: e.customer_name ?? null,
        clientRef: e.reference_number ?? null,
        zohoEstimateId: e.estimate_id,
        lines: (detail?.line_items ?? []).map((l, i) => ({
          position: l.item_order ?? i + 1,
          description: l.description || l.name || '',
          partNumber: l.name ?? undefined,
          qty: String(l.quantity ?? 0),
          unitPrice: String(l.rate ?? 0),
          uom: l.unit ?? undefined,
        })),
      }),
      evidence: json({ sources: ['zoho'] }),
      confidence: importConfidence({ zohoId: true, domainMatch: !!e.customer_id }),
    })
    made += 1
  }
  const observed = observations.length
    ? (
        await opsDb.externalNumberObservation.createMany({
          data: observations,
          skipDuplicates: true,
        })
      ).count
    : 0
  return { made, observed }
}

async function invoices(jobId: string, rows: ZohoInvoiceRow[]): Promise<number> {
  for (const inv of rows) {
    const q = parseIndusQ(inv.reference_number)
    await upsertCandidate({
      jobId,
      entity: 'order',
      sourceSystem: SRC,
      sourceKey: `zoho.invoice:${inv.invoice_id}`,
      payload: json({
        invoiceNumber: inv.invoice_number,
        date: inv.date ?? null,
        total: String(inv.total ?? 0),
        balance: String(inv.balance ?? 0),
        customerZohoId: inv.customer_id ?? null,
        quotation: q?.canonical ?? null,
      }),
      confidence: importConfidence({ zohoId: true, poOrInvoiceSeen: true }),
    })
    // An invoice against an INDUS/Q makes that quotation Won (evidence on the pending candidates that carry it).
    if (q) {
      const hits = await opsDb.importCandidate.findMany({
        where: {
          jobId,
          entity: 'quotation',
          status: 'pending',
          payload: { path: ['number'], string_starts_with: q.base },
        },
        select: { id: true, payload: true },
      })
      for (const h of hits)
        await opsDb.importCandidate.update({
          where: { id: h.id },
          data: {
            payload: json({
              ...(h.payload as object),
              status: 'won',
              invoiceNumber: inv.invoice_number,
            }),
          },
        })
    }
  }
  return rows.length
}

export async function zohoMatchPage(input: StagePageInput): Promise<StagePageResult> {
  const c = (input.cursor as Cursor | null) ?? { module: 'contacts', page: 1 }
  if (c.module === 'done')
    return { done: input.stage.done, total: input.stage.done, cursor: c, finished: true }
  const since = new Date(Date.now() - input.job.monthsBack * 31 * 86_400_000)
  let client: ZohoClient
  try {
    client = await (zohoSource.client ?? (() => zohoClient()))()
  } catch (e) {
    if (e instanceof ZohoError)
      return { done: input.stage.done, total: null, cursor: c, finished: false, blocked: 'zoho' }
    throw e
  }
  try {
    const page = await client.listModule<Record<string, unknown>>(c.module, c.page)
    const fresh = page.items.filter((r) =>
      inWindow((r.last_modified_time ?? r.date) as string | undefined, since)
    )
    const older = fresh.length < page.items.length
    let made = 0
    const counters: Record<string, number> = {}
    if (c.module === 'contacts')
      counters.zohoContacts = made = await contacts(
        input.job.id,
        fresh as unknown as ZohoContactRow[]
      )
    if (c.module === 'estimates') {
      const r = await estimates(input.job.id, client, fresh as unknown as ZohoEstimateRow[])
      made = r.made
      counters.quotationsFound = r.made
      counters.zohoObservations = r.observed
    }
    if (c.module === 'invoices')
      counters.zohoInvoices = made = await invoices(
        input.job.id,
        fresh as unknown as ZohoInvoiceRow[]
      )
    const next: Cursor =
      page.hasMore && !older
        ? { module: c.module, page: c.page + 1 }
        : { module: ORDER[ORDER.indexOf(c.module) + 1]!, page: 1 }
    return {
      done: input.stage.done + made,
      total: null,
      cursor: next,
      finished: next.module === 'done',
      counters,
    }
  } catch (e) {
    if (e instanceof ZohoError && e.code === 'ZOHO_DAILY_LIMIT')
      return { done: input.stage.done, total: null, cursor: c, finished: false, waitMs: 3_600_000 }
    if (
      e instanceof ZohoError &&
      (e.code === 'ZOHO_AUTH_REVOKED' ||
        e.code === 'ZOHO_NOT_CONNECTED' ||
        e.code === 'ZOHO_ORG_NOT_PINNED')
    )
      return { done: input.stage.done, total: null, cursor: c, finished: false, blocked: 'zoho' }
    throw e
  }
}

export const ZOHO_PART: StagePart = {
  name: 'Zoho Books',
  sources: ['zoho_books'],
  run: zohoMatchPage,
}
