import 'server-only'
import * as Sentry from '@sentry/nextjs'
import { opsDb } from '@indus/ops-db'
import type {
  ZohoContactPayload,
  ZohoCreditNotePayload,
  ZohoEstimatePayload,
  ZohoInvoicePayload,
} from '@indus/ops-core'
import { raiseNotification } from '../notify/raise'
import { getSetting } from '../settings/get'
import { countDailyCall, zohoBucket, type ZohoBucket } from './bucket'
import { zohoApiBase, zohoTokenUrl } from './dc'
import { zohoClientConfig, zohoTokenPost } from './oauth'
import { loadZohoConnection, openTokens, sealTokens, type ZohoConnectionRow } from './tokens'
import {
  MODULE_KEYS,
  ZohoError,
  type ZohoContactRow,
  type ZohoCreditNoteRow,
  type ZohoEstimateLine,
  type ZohoEstimateRow,
  type ZohoInvoiceRow,
  type ZohoModule,
  type ZohoPage,
  type ZohoPaymentRow,
} from './types'
import { notifyKey } from '../notify/resolvers'

/**
 * The Zoho Books client (S20-T01, 08-map-integrations §4.1–4.2, ADR-17, ADR-04).
 *
 * - Every call carries organization_id and is refused (ZOHO_ORG_NOT_PINNED) until the Owner pins one, except the
 *   organisations list used to pin it.
 * - The access token is refreshed when under 120 s remain, by compare-and-set on the row's updatedAt: no database
 *   connection is held while Zoho answers, and two instances refreshing at once both end with a valid token.
 * - 429 or Zoho code 1070 backs off 2, 4, 8, 16 s, then throws a retriable error. A revoked or invalid refresh
 *   token disconnects the connection and raises the locked sync_error notification.
 * - The method list is an allow-list. There is no delete of any kind; write methods refuse a read-only connection.
 */
export const ZOHO_CLIENT_METHODS = [
  'listOrganisations',
  'listContacts',
  'listEstimates',
  'listInvoices',
  'listCustomerPayments',
  'listModule',
  'getEstimate',
  'getEstimateByNumber',
  'searchContacts',
  'getContact',
  'createEstimate',
  'updateEstimate',
  'createContact',
  // S27 (board 205): reference lists for the mapping, invoices and credit notes, write-offs, bank charges.
  'listReference',
  'getInvoice',
  'getInvoiceByNumber',
  'listInvoiceNumbers',
  'createInvoice',
  'markInvoiceSent',
  'writeOffInvoice',
  'getCreditNote',
  'getCreditNoteByNumber',
  'createCreditNote',
  'getCustomerPayment',
  'setPaymentBankCharges',
] as const

type Fetch = typeof fetch
type Sleep = (ms: number) => Promise<void>

export interface ZohoClientDeps {
  fetch?: Fetch
  now?: () => number
  sleep?: Sleep
  bucket?: ZohoBucket
  /** Test seam for the daily counter. */
  countCall?: (limit: number) => Promise<{ count: number; crossed: 70 | 90 | null; over: boolean }>
  connection?: ZohoConnectionRow
}

const REFRESH_MARGIN_MS = 120_000
const BACKOFF_MS = [2_000, 4_000, 8_000, 16_000]
const realSleep: Sleep = (ms) => new Promise((r) => setTimeout(r, ms))

type Query = Record<string, string | number | boolean | undefined>

export class ZohoClient {
  private conn: ZohoConnectionRow
  private readonly fetch: Fetch
  private readonly now: () => number
  private readonly sleep: Sleep
  private readonly bucket: ZohoBucket
  private readonly countCall: NonNullable<ZohoClientDeps['countCall']>

  constructor(conn: ZohoConnectionRow, deps: ZohoClientDeps = {}) {
    this.conn = conn
    this.fetch = deps.fetch ?? fetch
    this.now = deps.now ?? Date.now
    this.sleep = deps.sleep ?? realSleep
    this.bucket = deps.bucket ?? zohoBucket
    this.countCall =
      deps.countCall ??
      (async (limit) => {
        const r = await countDailyCall(limit, this.now())
        if (r.crossed)
          await raiseNotification({
            event: 'sync_error',
            severity: r.crossed >= 90 ? 'warning' : 'info',
            title: `Zoho Books: ${r.crossed}% of today's calls used`,
            body: `${r.count} of ${limit} calls today. The poll slows down at the limit and resumes tomorrow.`,
            dedupeKey: `zoho-daily-${r.crossed}`,
            actionUrl: '/settings/integrations',
          })
        return r
      })
  }

  get organisationId(): string | null {
    return this.conn.externalOrg
  }

  get readOnly(): boolean {
    return this.conn.readOnly
  }

  // ── tokens ────────────────────────────────────────────────────────────────

  private async accessToken(force = false): Promise<string> {
    const tokens = openTokens(this.conn.tokensEnc)
    if (!tokens) throw new ZohoError('ZOHO_NOT_CONNECTED', 'Zoho Books is not connected.')
    if (
      !force &&
      tokens.access &&
      tokens.accessExpiresAt &&
      tokens.accessExpiresAt - this.now() > REFRESH_MARGIN_MS
    )
      return tokens.access
    const config = zohoClientConfig()
    if (!config || !this.conn.accountsServer)
      throw new ZohoError('ZOHO_NOT_CONFIGURED', 'Zoho Books is not configured.')
    const fresh = await zohoTokenPost(
      zohoTokenUrl(this.conn.accountsServer),
      {
        grant_type: 'refresh_token',
        refresh_token: tokens.refresh,
        client_id: config.clientId,
        client_secret: config.clientSecret,
      },
      this.fetch
    ).catch(
      () => ({ error: 'network' }) as { error: string; access_token?: string; expires_in?: number }
    )
    if (
      fresh.error === 'invalid_code' ||
      fresh.error === 'invalid_client' ||
      fresh.error === 'access_denied'
    ) {
      await this.disconnect(fresh.error)
      throw new ZohoError(
        'ZOHO_AUTH_REVOKED',
        'Zoho Books no longer accepts the saved access. Reconnect it.'
      )
    }
    if (fresh.error || !fresh.access_token)
      throw new ZohoError('ZOHO_API', 'Zoho Books did not refresh the access token.', true)
    const next = {
      refresh: tokens.refresh,
      access: fresh.access_token,
      accessExpiresAt: this.now() + (fresh.expires_in ?? 3600) * 1000,
    }
    // Compare-and-set: only the instance that read this version writes; a loser reads the winner's token.
    const won = await opsDb.integrationConnection.updateMany({
      where: { provider: 'zoho_books', updatedAt: this.conn.updatedAt },
      data: { tokensEnc: sealTokens(next), lastError: null },
    })
    const reread = await loadZohoConnection()
    if (reread) this.conn = reread
    if (won.count === 0) {
      const other = openTokens(this.conn.tokensEnc)
      if (
        other?.access &&
        other.accessExpiresAt &&
        other.accessExpiresAt - this.now() > REFRESH_MARGIN_MS
      )
        return other.access
    }
    return fresh.access_token
  }

  private async disconnect(reason: string): Promise<void> {
    await opsDb.integrationConnection.update({
      where: { provider: 'zoho_books' },
      data: { status: 'disconnected', lastError: reason, errorCount: { increment: 1 } },
    })
    await raiseNotification({
      event: 'sync_error',
      severity: 'critical',
      title: 'Zoho Books is disconnected',
      body: 'Zoho no longer accepts the saved access. Reconnect it in Settings › Integrations; nothing was lost.',
      dedupeKey: notifyKey('zoho_disconnected'),
      actionUrl: '/settings/integrations',
    })
  }

  // ── transport ─────────────────────────────────────────────────────────────

  async request<T>(
    method: 'GET' | 'POST' | 'PUT',
    path: string,
    opts: { query?: Query; body?: unknown; allowUnpinned?: boolean } = {}
  ): Promise<T> {
    if (this.conn.status !== 'connected')
      throw new ZohoError('ZOHO_NOT_CONNECTED', 'Zoho Books is not connected.')
    if (!opts.allowUnpinned && !this.conn.externalOrg)
      throw new ZohoError('ZOHO_ORG_NOT_PINNED', 'Pick the Zoho organisation first.')
    if (method !== 'GET' && this.conn.readOnly)
      throw new ZohoError('ZOHO_READ_ONLY', 'Zoho Books is connected read-only.')
    const limit = (await getSetting('zoho')).dailyCallLimit
    const url = new URL(`${zohoApiBase(this.conn)}${path}`)
    if (this.conn.externalOrg) url.searchParams.set('organization_id', this.conn.externalOrg)
    for (const [k, v] of Object.entries(opts.query ?? {}))
      if (v !== undefined) url.searchParams.set(k, String(v))

    let refreshed = false
    for (let attempt = 0; ; attempt += 1) {
      const counted = await this.countCall(limit)
      if (counted.over)
        throw new ZohoError('ZOHO_DAILY_LIMIT', "Today's Zoho Books call allowance is used.", true)
      const token = await this.accessToken()
      const release = await this.bucket.acquire()
      let res: Response
      try {
        res = await this.fetch(url, {
          method,
          headers: {
            authorization: `Zoho-oauthtoken ${token}`,
            ...(opts.body ? { 'content-type': 'application/json' } : {}),
          },
          ...(opts.body ? { body: JSON.stringify(opts.body) } : {}),
          signal: AbortSignal.timeout(30_000),
        })
      } catch (error) {
        throw new ZohoError(
          'ZOHO_API',
          `Zoho Books did not answer (${(error as Error).name}).`,
          true
        )
      } finally {
        release()
      }
      const json = (await res.json().catch(() => ({}))) as { code?: number; message?: string } & T
      const rateLimited = res.status === 429 || json.code === 1070
      if (rateLimited) {
        const wait = BACKOFF_MS[attempt]
        if (wait === undefined)
          throw new ZohoError(
            'ZOHO_RATE_LIMITED',
            'Zoho Books is rate limiting; retry later.',
            true,
            json.code
          )
        await this.sleep(wait)
        continue
      }
      if (res.status === 401 && !refreshed) {
        refreshed = true
        await this.accessToken(true)
        continue
      }
      if (!res.ok || (json.code !== undefined && json.code !== 0)) {
        Sentry.captureMessage('zoho books api error', {
          level: 'warning',
          tags: { zoho_status: String(res.status), zoho_code: String(json.code ?? '') },
        })
        throw new ZohoError(
          'ZOHO_API',
          `Zoho Books refused the request (${json.code ?? res.status}).`,
          res.status >= 500,
          json.code
        )
      }
      return json
    }
  }

  // ── reads ─────────────────────────────────────────────────────────────────

  async listOrganisations(): Promise<Array<{ id: string; name: string }>> {
    const r = await this.request<{
      organizations?: Array<{ organization_id: string; name: string }>
    }>('GET', '/organizations', { allowUnpinned: true })
    return (r.organizations ?? []).map((o) => ({ id: String(o.organization_id), name: o.name }))
  }

  /** One page of a module, newest change first. */
  async listModule<T>(module: ZohoModule, page = 1, perPage = 200): Promise<ZohoPage<T>> {
    const key = MODULE_KEYS[module].list
    const r = await this.request<
      Record<string, unknown> & { page_context?: { has_more_page?: boolean } }
    >('GET', `/${module}`, {
      query: { page, per_page: perPage, sort_column: 'last_modified_time', sort_order: 'D' },
    })
    return {
      items: (r[key] as T[] | undefined) ?? [],
      hasMore: !!r.page_context?.has_more_page,
      page,
    }
  }

  listContacts(page = 1) {
    return this.listModule<ZohoContactRow>('contacts', page)
  }
  listEstimates(page = 1) {
    return this.listModule<ZohoEstimateRow>('estimates', page)
  }
  listInvoices(page = 1) {
    return this.listModule<ZohoInvoiceRow>('invoices', page)
  }
  listCustomerPayments(page = 1) {
    return this.listModule<ZohoPaymentRow>('customerpayments', page)
  }

  /** One estimate with its line items (the list rows carry none). */
  async getEstimate(
    id: string
  ): Promise<(ZohoEstimateRow & { line_items?: ZohoEstimateLine[] }) | null> {
    const r = await this.request<{
      estimate?: ZohoEstimateRow & { line_items?: ZohoEstimateLine[] }
    }>('GET', `/estimates/${encodeURIComponent(id)}`)
    return r.estimate ?? null
  }

  async getEstimateByNumber(number: string): Promise<ZohoEstimateRow | null> {
    const r = await this.request<{ estimates?: ZohoEstimateRow[] }>('GET', '/estimates', {
      query: { estimate_number: number },
    })
    return (r.estimates ?? []).find((e) => e.estimate_number === number) ?? null
  }

  /** Contacts whose name, email or company holds `text` (check before create). One page. */
  async searchContacts(text: string): Promise<ZohoContactRow[]> {
    const q = text.trim()
    if (q.length < 3) return []
    const r = await this.request<{ contacts?: ZohoContactRow[] }>('GET', '/contacts', {
      query: { search_text: q.slice(0, 100), per_page: 50 },
    })
    return r.contacts ?? []
  }

  async getContact(id: string): Promise<ZohoContactRow | null> {
    const r = await this.request<{ contact?: ZohoContactRow }>(
      'GET',
      `/contacts/${encodeURIComponent(id)}`
    )
    return r.contact ?? null
  }

  // ── writes (refused while read-only) ──────────────────────────────────────

  async createEstimate(payload: ZohoEstimatePayload): Promise<ZohoEstimateRow> {
    const r = await this.request<{ estimate: ZohoEstimateRow }>('POST', '/estimates', {
      query: { ignore_auto_number_generation: true },
      body: payload,
    })
    return r.estimate
  }

  async updateEstimate(id: string, payload: ZohoEstimatePayload): Promise<ZohoEstimateRow> {
    const r = await this.request<{ estimate: ZohoEstimateRow }>(
      'PUT',
      `/estimates/${encodeURIComponent(id)}`,
      {
        query: { ignore_auto_number_generation: true },
        body: payload,
      }
    )
    return r.estimate
  }

  // ── S27: reference lists (board 205 mapping) ─────────────────────────────

  /** Taxes, items, chart of accounts or currencies: id and name of each, one page of up to 200. */
  async listReference(
    kind: 'taxes' | 'items' | 'accounts' | 'currencies'
  ): Promise<Array<{ id: string; name: string; extra?: string }>> {
    if (kind === 'taxes') {
      const r = await this.request<{
        taxes?: Array<{ tax_id: string; tax_name: string; tax_percentage?: number }>
      }>('GET', '/settings/taxes')
      return (r.taxes ?? []).map((t) => ({
        id: String(t.tax_id),
        name: t.tax_name,
        ...(t.tax_percentage !== undefined ? { extra: `${t.tax_percentage}%` } : {}),
      }))
    }
    if (kind === 'items') {
      const r = await this.request<{ items?: Array<{ item_id: string; name: string }> }>(
        'GET',
        '/items',
        { query: { per_page: 200 } }
      )
      return (r.items ?? []).map((t) => ({ id: String(t.item_id), name: t.name }))
    }
    if (kind === 'accounts') {
      const r = await this.request<{
        chartofaccounts?: Array<{ account_id: string; account_name: string; account_type?: string }>
      }>('GET', '/chartofaccounts', { query: { per_page: 200 } })
      return (r.chartofaccounts ?? []).map((t) => ({
        id: String(t.account_id),
        name: t.account_name,
        ...(t.account_type ? { extra: t.account_type } : {}),
      }))
    }
    const r = await this.request<{
      currencies?: Array<{ currency_id: string; currency_code: string; currency_name?: string }>
    }>('GET', '/settings/currencies')
    return (r.currencies ?? []).map((t) => ({
      id: String(t.currency_id),
      name: t.currency_code,
      ...(t.currency_name ? { extra: t.currency_name } : {}),
    }))
  }

  // ── S26/S27: invoices and credit notes ───────────────────────────────────

  async getInvoice(id: string): Promise<(ZohoInvoiceRow & Record<string, unknown>) | null> {
    const r = await this.request<{ invoice?: ZohoInvoiceRow & Record<string, unknown> }>(
      'GET',
      `/invoices/${encodeURIComponent(id)}`
    )
    return r.invoice ?? null
  }

  async getInvoiceByNumber(number: string): Promise<ZohoInvoiceRow | null> {
    const r = await this.request<{ invoices?: ZohoInvoiceRow[] }>('GET', '/invoices', {
      query: { invoice_number: number },
    })
    return (r.invoices ?? []).find((e) => e.invoice_number === number) ?? null
  }

  /** The invoice numbers of the newest invoices (continuity check, ADR-15): up to `pages` pages of 200. */
  async listInvoiceNumbers(pages = 2): Promise<string[]> {
    const out: string[] = []
    for (let page = 1; page <= pages; page += 1) {
      const r = await this.request<{
        invoices?: ZohoInvoiceRow[]
        page_context?: { has_more_page?: boolean }
      }>('GET', '/invoices', {
        query: { page, per_page: 200, sort_column: 'created_time', sort_order: 'D' },
      })
      out.push(...(r.invoices ?? []).map((i) => i.invoice_number))
      if (!r.page_context?.has_more_page) break
    }
    return out
  }

  async createInvoice(payload: ZohoInvoicePayload): Promise<ZohoInvoiceRow> {
    const r = await this.request<{ invoice: ZohoInvoiceRow }>('POST', '/invoices', {
      query: { ignore_auto_number_generation: true },
      body: payload,
    })
    return r.invoice
  }

  /** Mark a draft invoice sent in Zoho once our email has left (never emails from Zoho). */
  async markInvoiceSent(id: string): Promise<void> {
    await this.request('POST', `/invoices/${encodeURIComponent(id)}/status/sent`)
  }

  /** Write an invoice off with the Owner's reason (board 203). */
  async writeOffInvoice(id: string, reason: string): Promise<void> {
    await this.request('POST', `/invoices/${encodeURIComponent(id)}/writeoff`, {
      body: { reason: reason.slice(0, 500) },
    })
  }

  async getCreditNote(id: string): Promise<(ZohoCreditNoteRow & Record<string, unknown>) | null> {
    const r = await this.request<{ creditnote?: ZohoCreditNoteRow & Record<string, unknown> }>(
      'GET',
      `/creditnotes/${encodeURIComponent(id)}`
    )
    return r.creditnote ?? null
  }

  async getCreditNoteByNumber(number: string): Promise<ZohoCreditNoteRow | null> {
    const r = await this.request<{ creditnotes?: ZohoCreditNoteRow[] }>('GET', '/creditnotes', {
      query: { creditnote_number: number },
    })
    return (r.creditnotes ?? []).find((e) => e.creditnote_number === number) ?? null
  }

  async createCreditNote(payload: ZohoCreditNotePayload): Promise<ZohoCreditNoteRow> {
    const r = await this.request<{ creditnote: ZohoCreditNoteRow }>('POST', '/creditnotes', {
      query: { ignore_auto_number_generation: true },
      body: payload,
    })
    return r.creditnote
  }

  // ── S27: a short payment absorbed as bank charges (board 203) ────────────

  async getCustomerPayment(id: string): Promise<Record<string, unknown> | null> {
    const r = await this.request<{ payment?: Record<string, unknown> }>(
      'GET',
      `/customerpayments/${encodeURIComponent(id)}`
    )
    return r.payment ?? null
  }

  /** Re-save a customer payment with its bank charges set (Zoho needs the payment's own fields back). */
  async setPaymentBankCharges(id: string, bankCharges: number): Promise<void> {
    const p = await this.getCustomerPayment(id)
    if (!p) throw new ZohoError('ZOHO_API', 'That payment is no longer in Zoho Books.')
    const invoices = Array.isArray(p.invoices)
      ? (p.invoices as Array<Record<string, unknown>>).map((i) => ({
          invoice_id: i.invoice_id,
          amount_applied: i.amount_applied,
        }))
      : []
    await this.request('PUT', `/customerpayments/${encodeURIComponent(id)}`, {
      body: {
        customer_id: p.customer_id,
        payment_mode: p.payment_mode,
        amount: p.amount,
        date: p.date,
        reference_number: p.reference_number,
        account_id: p.account_id,
        invoices,
        bank_charges: bankCharges,
      },
    })
  }

  async createContact(payload: ZohoContactPayload): Promise<ZohoContactRow> {
    const r = await this.request<{ contact: ZohoContactRow }>('POST', '/contacts', {
      body: payload,
    })
    return r.contact
  }
}

/** A client over the stored connection. Throws ZOHO_NOT_CONNECTED when there is none. */
export async function zohoClient(deps: ZohoClientDeps = {}): Promise<ZohoClient> {
  const conn = deps.connection ?? (await loadZohoConnection())
  if (!conn || conn.status !== 'connected' || !conn.tokensEnc)
    throw new ZohoError('ZOHO_NOT_CONNECTED', 'Zoho Books is not connected.')
  return new ZohoClient(conn, deps)
}

/** The organisations the connected account can see (the pin step after consent). */
export async function listOrganisationsForPin(): Promise<Array<{ id: string; name: string }>> {
  return (await zohoClient()).listOrganisations()
}
