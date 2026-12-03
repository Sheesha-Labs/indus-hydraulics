import 'server-only'
import { createHash, createHmac } from 'node:crypto'
import { suggestionStatusFor, supplierTermsIn, type SuggestionStatus } from '@indus/ops-core'
import { opsDb, Prisma } from '@indus/ops-db'
import { env } from '../../lib/env'
import { SafeError } from '../../lib/safe-message'
import { TX_OPTIONS } from '../../lib/tx-options'
import { setActor, writeTracked } from '../assistant/write-tracked'
import { getSettings } from '../settings/get'

/**
 * Board 166 · catalogue suggestions (S29-T05, ADR-03). Parts asked often by several clients and not on the website
 * are suggested to the website team. Ops never writes the website's tables: it POSTs a supplier-free payload to the
 * website's signed endpoint (shipped with the S21 cutover; X-Ops-Timestamp and X-Ops-Signature = HMAC-SHA256 of
 * `${ts}.${body}`), which creates a hidden product draft and answers 202 { productId, created }. Ops keeps the
 * product id and notices publication when the product appears in ops.catalogue_product_v.
 *
 * The payload is built only from the part, its aliases and its counts (never a supplier quote, profile, company or
 * contact), then scanned against every supplier name, alias and email domain: a hit records the error and nothing is
 * sent. 4xx is final; 5xx and network errors count an attempt (at most 3).
 *
 * (decision) The page's "Send n to website team" is the person's approval; no batched Assistant card is raised.
 * Without OPS_WEBSITE_SUGGEST_URL and OPS_WEBSITE_SIGNING_SECRET (the endpoint arrives with the held S21 cutover),
 * suggestions are prepared and previewable but never sent.
 */
type By = { id: string; role: 'owner' | 'helper' }
export const MAX_ATTEMPTS = 3

export interface SuggestionPayload {
  suggestionId: string
  partNo: string
  title: string
  description: string
  specs: Record<string, string>
  evidence: { asks: number; clients: number; months: number }
}

/** The payload, from Part, PartAlias and part_stat only. */
export async function buildSuggestionPayload(suggestionId: string): Promise<SuggestionPayload> {
  const [s, [settings]] = await Promise.all([
    opsDb.catalogueSuggestion.findUnique({
      where: { id: suggestionId },
      select: {
        id: true,
        part: {
          select: {
            partNo: true,
            brand: true,
            description: true,
            trade: { select: { name: true } },
            aliases: { select: { text: true }, take: 5 },
            stat: { select: { asked6m: true, clients6m: true } },
          },
        },
      },
    }),
    getSettings(['parts.catalogue_suggest'] as const),
  ])
  if (!s) throw new SafeError('That suggestion was not found.')
  const p = s.part
  const title = [p.brand, p.partNo].filter(Boolean).join(' ').trim()
  const specs: Record<string, string> = {}
  if (p.brand) specs['Brand'] = p.brand
  if (p.trade?.name) specs['Category'] = p.trade.name
  if (p.aliases.length)
    specs['Also written'] = p.aliases
      .map((a) => a.text)
      .join(', ')
      .slice(0, 200)
  return {
    suggestionId: s.id,
    partNo: p.partNo.slice(0, 64),
    title: (title.length >= 3 ? title : `Part ${p.partNo}`).slice(0, 255),
    description: (p.description ?? '').slice(0, 5000),
    specs,
    evidence: {
      asks: p.stat?.asked6m ?? 0,
      clients: p.stat?.clients6m ?? 0,
      months: settings.windowMonths,
    },
  }
}

/** Every supplier name, alias and email domain that appears in any string of the payload. */
export async function supplierHits(payload: SuggestionPayload): Promise<string[]> {
  const suppliers = await opsDb.company.findMany({
    where: { isSupplier: true },
    select: { name: true, aliases: true, domains: true },
  })
  const terms = suppliers.flatMap((c) => [c.name, ...c.aliases, ...c.domains])
  const text = [
    payload.partNo,
    payload.title,
    payload.description,
    ...Object.values(payload.specs),
  ].join('\n')
  return supplierTermsIn(text, terms)
}

/** The scan: every part_stat row sets its suggestion's status (the hand-off's statuses are never moved back). */
export async function scanSuggestions(): Promise<{ suggested: number }> {
  const [settings] = await getSettings(['parts.catalogue_suggest'] as const)
  const stats = await opsDb.partStat.findMany({
    where: {
      OR: [
        { asked6m: { gte: settings.minAsks }, clients6m: { gte: settings.minClients } },
        { part: { suggestion: { isNot: null } } },
      ],
    },
    take: 2000,
    select: {
      partId: true,
      asked6m: true,
      clients6m: true,
      onWebsite: true,
      part: { select: { mergedIntoId: true, suggestion: { select: { id: true, status: true } } } },
    },
  })
  let suggested = 0
  for (const s of stats) {
    if (s.part.mergedIntoId) continue
    const existing = (s.part.suggestion?.status ?? null) as SuggestionStatus | null
    const status = suggestionStatusFor(s, existing, settings)
    if (status === 'suggested') suggested += 1
    if (status === existing) continue
    await opsDb.catalogueSuggestion.upsert({
      where: { partId: s.partId },
      create: {
        partId: s.partId,
        status,
        askedCount: s.asked6m,
        clientCount: s.clients6m,
        windowStart: new Date(Date.now() - settings.windowMonths * 30 * 86_400_000),
      },
      update: { status, askedCount: s.asked6m, clientCount: s.clients6m },
    })
  }
  return { suggested }
}

export function websiteConfigured(): boolean {
  return !!env().OPS_WEBSITE_SUGGEST_URL && !!env().OPS_WEBSITE_SIGNING_SECRET
}

type Post = (
  url: string,
  init: { method: 'POST'; headers: Record<string, string>; body: string }
) => Promise<{
  status: number
  json: () => Promise<unknown>
}>

/** Send one suggestion. Returns what happened; never throws for an endpoint answer. */
export async function sendSuggestion(
  suggestionId: string,
  post: Post = fetch as unknown as Post
): Promise<'sent' | 'drafted' | 'refused' | 'retry' | 'blocked' | 'not_configured'> {
  const payload = await buildSuggestionPayload(suggestionId)
  const hits = await supplierHits(payload)
  if (hits.length) {
    await opsDb.catalogueSuggestion.update({
      where: { id: suggestionId },
      data: { lastError: `Names a supplier (${hits.length}); not sent`, payload: Prisma.DbNull },
    })
    return 'blocked'
  }
  if (!websiteConfigured()) return 'not_configured'
  const body = JSON.stringify(payload)
  const ts = Math.floor(Date.now() / 1000)
  const signature = createHmac('sha256', env().OPS_WEBSITE_SIGNING_SECRET!)
    .update(`${ts}.${body}`)
    .digest('hex')
  const key = `ops-cat:${suggestionId}:${createHash('sha256').update(body).digest('hex').slice(0, 16)}`
  let status = 0
  let out: { productId?: string; created?: boolean } = {}
  try {
    const r = await post(env().OPS_WEBSITE_SUGGEST_URL!, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-ops-timestamp': String(ts),
        'x-ops-signature': signature,
        'idempotency-key': key,
      },
      body,
    })
    status = r.status
    out = ((await r.json().catch(() => ({}))) ?? {}) as typeof out
  } catch {
    status = 0
  }
  if (status >= 200 && status < 300 && out.productId) {
    await opsDb.catalogueSuggestion.update({
      where: { id: suggestionId },
      data: {
        status: 'drafted',
        websiteProductId: out.productId,
        sentAt: new Date(),
        draftedAt: new Date(),
        payload: payload as unknown as Prisma.InputJsonValue,
        lastError: null,
      },
    })
    return 'drafted'
  }
  if (status >= 400 && status < 500) {
    await opsDb.catalogueSuggestion.update({
      where: { id: suggestionId },
      data: {
        lastError: `The website refused it (${status})`,
        payload: payload as unknown as Prisma.InputJsonValue,
      },
    })
    return 'refused'
  }
  await opsDb.catalogueSuggestion.update({
    where: { id: suggestionId },
    data: {
      attempts: { increment: 1 },
      lastError: status
        ? `The website failed (${status}); retried later`
        : 'The website did not answer; retried later',
    },
  })
  return 'retry'
}

/** "Send n to website team": every suggested row, by the person who pressed it. */
export async function sendSuggested(by: By): Promise<Record<string, number>> {
  if (by.role !== 'owner')
    throw new SafeError('Only the Owner sends suggestions to the website team.')
  const rows = await opsDb.catalogueSuggestion.findMany({
    where: { status: 'suggested', attempts: { lt: MAX_ATTEMPTS } },
    take: 50,
    select: { id: true, partId: true },
  })
  const tally: Record<string, number> = {}
  for (const r of rows) {
    const out = await sendSuggestion(r.id)
    tally[out] = (tally[out] ?? 0) + 1
    if (out === 'drafted')
      await opsDb.$transaction(async (tx) => {
        await setActor(tx, { kind: 'user', id: by.id })
        await writeTracked(
          tx,
          {
            actor: { kind: 'user', id: by.id },
            subjectType: 'part',
            subjectId: r.partId,
            changes: [
              {
                field: 'catalogue_suggestion',
                before: 'suggested',
                after: 'drafted',
                kind: 'other',
              },
            ],
            note: 'Suggested to the website team',
          },
          async () => undefined
        )
      }, TX_OPTIONS)
  }
  return tally
}

/** A person declines a suggestion (it never comes back by itself). */
export async function declineSuggestion(by: By, id: string): Promise<void> {
  await opsDb.catalogueSuggestion.update({ where: { id }, data: { status: 'declined' } })
  void by
}

/** Publication: a sent or drafted product that is now active on the website. */
export async function syncSuggestionStatuses(): Promise<{ published: number }> {
  const rows = await opsDb.catalogueSuggestion.findMany({
    where: { status: { in: ['sent', 'drafted'] }, websiteProductId: { not: null } },
    take: 500,
    select: { id: true, partId: true, websiteProductId: true },
  })
  if (!rows.length) return { published: 0 }
  const live = await opsDb.catalogueProduct.findMany({
    where: { id: { in: rows.map((r) => r.websiteProductId!) } },
    select: { id: true, url: true },
  })
  let published = 0
  for (const r of rows) {
    const p = live.find((l) => l.id === r.websiteProductId)
    if (!p) continue
    await opsDb.$transaction([
      opsDb.catalogueSuggestion.update({
        where: { id: r.id },
        data: { status: 'published', publishedAt: new Date() },
      }),
      opsDb.part.update({ where: { id: r.partId }, data: { catalogueProductId: p.id } }),
      opsDb.partStat.updateMany({
        where: { partId: r.partId },
        data: { onWebsite: true, websiteUrl: p.url },
      }),
    ])
    published += 1
  }
  return { published }
}

export interface SuggestionsView {
  configured: boolean
  threshold: { minAsks: number; minClients: number; windowMonths: number; awaiting: boolean }
  rows: Array<{
    id: string
    partId: string
    partNo: string
    description: string | null
    asked: number
    clients: number
    status: SuggestionStatus
    when: string | null
    lastError: string | null
  }>
  sendable: number
}

export async function suggestionsView(): Promise<SuggestionsView> {
  const [[settings], entry, rows] = await Promise.all([
    getSettings(['parts.catalogue_suggest'] as const),
    opsDb.settingsEntry.findUnique({
      where: { key: 'parts.catalogue_suggest' },
      select: { signoffStatus: true },
    }),
    opsDb.catalogueSuggestion.findMany({
      where: { status: { not: 'not_suggested' } },
      orderBy: [{ status: 'asc' }, { askedCount: 'desc' }],
      take: 200,
      select: {
        id: true,
        partId: true,
        status: true,
        askedCount: true,
        clientCount: true,
        sentAt: true,
        draftedAt: true,
        publishedAt: true,
        lastError: true,
        attempts: true,
        part: { select: { partNo: true, description: true } },
      },
    }),
  ])
  const d = (x: Date | null) => (x ? x.toISOString().slice(0, 10) : null)
  return {
    configured: websiteConfigured(),
    threshold: { ...settings, awaiting: entry?.signoffStatus === 'awaiting' },
    rows: rows.map((r) => ({
      id: r.id,
      partId: r.partId,
      partNo: r.part.partNo,
      description: r.part.description,
      asked: r.askedCount,
      clients: r.clientCount,
      status: r.status as SuggestionStatus,
      when: d(r.publishedAt ?? r.draftedAt ?? r.sentAt),
      lastError: r.lastError,
    })),
    sendable: rows.filter((r) => r.status === 'suggested' && r.attempts < MAX_ATTEMPTS).length,
  }
}
