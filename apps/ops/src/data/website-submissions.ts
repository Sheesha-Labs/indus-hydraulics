import 'server-only'
import { opsDb } from '@indus/ops-db'
import { formatMoney } from '@indus/ops-ui/format'
import type { WebsiteSubmission } from '@indus/intake'

/**
 * Board 233 · a website RFQ in Mail (S19-T03) and the "Website" folder. Reads only. A sell price is client-facing,
 * so the Helper sees "last quoted" too; costs and margins are never read here.
 */
const TIME = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Dubai',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
})
const DAY_TIME = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Dubai',
  day: 'numeric',
  month: 'short',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
})
const MONTH = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Dubai', month: 'short' })
const dayTime = (d: Date) => DAY_TIME.format(d).replace(',', '').replace('Sept', 'Sep').toUpperCase()

export interface WebsiteRow {
  id: string
  receivedLabel: string
  kind: 'website_rfq' | 'callback'
  status: string
  name: string
  company: string | null
  summary: string
  enquiryRef: string | null
}

export interface WebsiteFolder {
  rows: WebsiteRow[]
  spam: WebsiteRow[]
  spamThisWeek: number
}

function summaryOf(p: WebsiteSubmission): string {
  if (p.kind === 'callback') return `Call-back · ${p.callback?.category ?? 'no category'}`
  const first = p.lines[0]?.text ?? p.message ?? ''
  return first.replace(/\s+/g, ' ').trim().slice(0, 140) || 'No message'
}

function row(s: {
  id: string
  receivedAt: Date
  kind: string
  status: string
  payload: unknown
  enquiry: { ref: string } | null
}): WebsiteRow {
  const p = s.payload as WebsiteSubmission
  return {
    id: s.id,
    receivedLabel: dayTime(s.receivedAt),
    kind: s.kind === 'callback' ? 'callback' : 'website_rfq',
    status: s.status,
    name: p.contact?.name ?? 'Visitor',
    company: p.contact?.company ?? null,
    summary: summaryOf(p),
    enquiryRef: s.enquiry?.ref ?? null,
  }
}

const ROW_SELECT = {
  id: true,
  receivedAt: true,
  kind: true,
  status: true,
  payload: true,
  enquiry: { select: { ref: true } },
} as const

/** The folder: the latest 50 (spam kept apart, collapsed), and this week's spam count. */
export async function listWebsiteFolder(now = new Date()): Promise<WebsiteFolder> {
  const week = new Date(now.getTime() - 7 * 86_400_000)
  const [rows, spam] = await Promise.all([
    opsDb.websiteSubmission.findMany({
      where: { status: { notIn: ['spam'] }, isTest: false },
      orderBy: { receivedAt: 'desc' },
      take: 50,
      select: ROW_SELECT,
    }),
    opsDb.websiteSubmission.findMany({
      where: { status: 'spam', receivedAt: { gte: week } },
      orderBy: { receivedAt: 'desc' },
      take: 50,
      select: ROW_SELECT,
    }),
  ])
  return { rows: rows.map(row), spam: spam.map(row), spamThisWeek: spam.length }
}

/** Today's website submissions that are not spam, for the Mail rail's "Website" folder. */
export async function websiteCountToday(now = new Date()): Promise<number> {
  const start = new Date(
    `${new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dubai' }).format(now)}T00:00:00+04:00`
  )
  return opsDb.websiteSubmission.count({
    where: { receivedAt: { gte: start }, status: { not: 'spam' }, isTest: false },
  })
}

export interface WebsiteLineView {
  no: number
  description: string
  qty: string
  sku: string | null
  productUrl: string | null
  history: { quoted: number; last: string | null; tone: 'ok' | 'warn' | 'n' }
}

export interface TimelineEntry {
  time: string
  title: string
  sub: string | null
  state: 'done' | 'current' | 'todo'
  whyRef?: string
}

export interface WebsiteSubmissionView {
  id: string
  title: string
  kind: 'website_rfq' | 'callback'
  status: string
  receivedLabel: string
  source: string
  kv: Array<{ label: string; value: string }>
  message: string | null
  refused: Array<{ filename: string; why: string }>
  enquiry: { id: string; ref: string } | null
  lines: WebsiteLineView[]
  timeline: TimelineEntry[]
  spamReason: string | null
  rejectReason: string | null
  merged: { ref: string | null } | null
  /** Board 238: an RFQ and a call-back from the same visitor minutes apart are one enquiry. */
  callbackMerged: { ref: string } | null
  /** Board 238 "Message, no lines": nothing to quote; the #7 card asking for part numbers, when drafted. */
  noLines: { cardRef: string | null } | null
}

const ACTION_TITLE: Record<string, (state: string, output: Record<string, unknown> | null) => string> = {
  ack_website: (_s, o) =>
    o?.send
      ? 'Sent the RFQ-received email'
      : `Acknowledgement skipped${o?.skipReason ? `: ${String(o.skipReason)}` : ''}`,
  ask_client_questions: () => 'Asked for part numbers or nameplate photos',
  qualify_enquiry: () => 'Quick read (board 167)',
  resolve_extracted_line: () => 'A line to check',
  extract_lines: () => 'Read the message and files',
}

export async function getWebsiteSubmission(id: string): Promise<WebsiteSubmissionView | null> {
  const s = await opsDb.websiteSubmission.findUnique({
    where: { id },
    select: {
      id: true,
      receivedAt: true,
      kind: true,
      status: true,
      payload: true,
      spamReason: true,
      rejectReason: true,
      attachmentsRefused: true,
      duplicateOfEnquiryId: true,
      enquiry: {
        select: {
          id: true,
          ref: true,
          createdAt: true,
          client: { select: { name: true, createdAt: true } },
          lines: {
            where: { status: { not: 'cancelled' } },
            orderBy: { no: 'asc' },
            select: {
              id: true,
              no: true,
              description: true,
              qty: true,
              uom: true,
              partId: true,
              clientPartNo: true,
              catalogueProductId: true,
            },
          },
          intakeBatches: {
            select: { status: true, files: { select: { filename: true, kind: true } } },
          },
          callbacks: { select: { id: true }, take: 1 },
        },
      },
    },
  })
  if (!s) return null
  const p = s.payload as WebsiteSubmission
  const e = s.enquiry

  const productIds = (e?.lines ?? []).map((l) => l.catalogueProductId).filter((x): x is string => !!x)
  const partIds = (e?.lines ?? []).map((l) => l.partId).filter((x): x is string => !!x)
  const [products, quoted, actions] = await Promise.all([
    productIds.length
      ? opsDb.catalogueProduct.findMany({
          where: { id: { in: productIds } },
          select: { id: true, sku: true, url: true },
        })
      : [],
    partIds.length
      ? opsDb.quotationLine.findMany({
          where: {
            enquiryLine: { partId: { in: partIds } },
            quotation: { sentAt: { not: null } },
            rate: { not: null },
          },
          orderBy: { quotation: { sentAt: 'desc' } },
          take: 200,
          select: {
            rate: true,
            uom: true,
            enquiryLine: { select: { partId: true } },
            quotation: { select: { currency: true, sentAt: true } },
          },
        })
      : [],
    e
      ? opsDb.assistantAction.findMany({
          where: { enquiryId: e.id },
          orderBy: { createdAt: 'asc' },
          take: 20,
          select: { ref: true, actionKey: true, state: true, headline: true, output: true, createdAt: true },
        })
      : [],
  ])
  const productById = new Map(products.map((x) => [x.id, x]))

  const lines: WebsiteLineView[] = (e?.lines ?? []).map((l) => {
    const prod = l.catalogueProductId ? productById.get(l.catalogueProductId) : undefined
    const past = l.partId ? quoted.filter((q) => q.enquiryLine?.partId === l.partId) : []
    const last = past[0]
    return {
      no: l.no,
      description: l.description,
      qty: `${l.qty.toString().replace(/\.0+$/, '')}${l.uom && l.uom !== 'EA' ? ` ${l.uom.toLowerCase()}` : ''}`,
      sku: prod?.sku ?? l.clientPartNo ?? null,
      productUrl: prod?.url ?? null,
      history: past.length
        ? {
            quoted: past.length,
            last: last?.rate
              ? `${formatMoney(last.quotation.currency, last.rate.toString()).text}/${last.uom.toLowerCase()} (${MONTH.format(last.quotation.sentAt!)})`
              : null,
            tone: 'ok',
          }
        : { quoted: 0, last: null, tone: 'n' },
    }
  })

  const files = (e?.intakeBatches ?? []).flatMap((b) => b.files).filter((f) => f.kind !== 'paste')
  const refused = Array.isArray(s.attachmentsRefused)
    ? (s.attachmentsRefused as Array<{ filename: string; why: string }>)
    : []
  const attachmentNames = [
    ...files.map((f) => f.filename),
    ...refused.map((r) => `${r.filename} (refused)`),
  ]

  const timeline: TimelineEntry[] = []
  const t0 = s.receivedAt
  if (s.status === 'spam')
    timeline.push({ time: TIME.format(t0), title: 'Closed as spam', sub: s.spamReason, state: 'done' })
  else if (s.status === 'rejected')
    timeline.push({
      time: TIME.format(t0),
      title: 'Refused: the form’s data did not match the contract',
      sub: s.rejectReason,
      state: 'done',
    })
  else if (e) {
    const newClient = e.client && Math.abs(e.client.createdAt.getTime() - e.createdAt.getTime()) < 60_000
    timeline.push({
      time: TIME.format(e.createdAt),
      title: e.client
        ? newClient
          ? `Matched client: new · created ${e.client.name}`
          : `Matched client: ${e.client.name}`
        : 'Client not matched: more than one company fits',
      sub: null,
      state: 'done',
    })
    timeline.push({
      time: TIME.format(e.createdAt),
      title: s.duplicateOfEnquiryId ? `Joined ${e.ref} · website form again` : `Created ${e.ref} · source Website`,
      sub: `${e.lines.length} line${e.lines.length === 1 ? '' : 's'}${files.length ? `, ${files.length} attachment${files.length === 1 ? '' : 's'}` : ''}`,
      state: 'done',
    })
    for (const a of actions) {
      const title = ACTION_TITLE[a.actionKey]?.(a.state, a.output as Record<string, unknown> | null) ?? a.headline
      const pending = a.state === 'proposed' || a.state === 'later' || a.state === 'queued' || a.state === 'running'
      timeline.push({
        time: TIME.format(a.createdAt),
        title,
        sub: a.headline !== title ? a.headline : null,
        state: pending ? 'current' : 'done',
        whyRef: a.ref,
      })
    }
  }

  const callbackMerged =
    e && (s.kind === 'callback' ? s.status === 'merged' : e.callbacks.length > 0) ? { ref: e.ref } : null
  const contact = p.contact ?? { name: 'Visitor', email: '' }
  const source = [
    p.page?.url ? `From ${pathOf(p.page.url)}` : null,
    p.page?.market ? `market page ${p.page.market}` : null,
    `campaign: ${p.campaign?.campaign ?? p.campaign?.source ?? 'none'}`,
  ]
    .filter(Boolean)
    .join(' · ')

  return {
    id: s.id,
    title: s.kind === 'callback' ? 'Call-back from indushydraulics.com' : 'RFQ from indushydraulics.com',
    kind: s.kind === 'callback' ? 'callback' : 'website_rfq',
    status: s.status,
    receivedLabel: dayTime(s.receivedAt),
    source,
    kv: [
      { label: 'Name', value: contact.name },
      { label: 'Company', value: contact.company ?? '—' },
      { label: 'Email', value: contact.email },
      { label: 'Phone', value: contact.phoneE164 ?? '—' },
      { label: 'Country', value: contact.country ?? contact.phoneCountry ?? '—' },
      { label: 'Attachments', value: attachmentNames.join(', ') || 'None' },
    ],
    message: p.message ?? p.callback?.description ?? null,
    refused,
    enquiry: e ? { id: e.id, ref: e.ref } : null,
    lines,
    timeline,
    spamReason: s.spamReason,
    rejectReason: s.rejectReason,
    merged: s.status === 'merged' && s.kind !== 'callback' && !callbackMerged ? { ref: e?.ref ?? null } : null,
    callbackMerged,
    noLines:
      e && s.kind !== 'callback' && s.status !== 'spam' && e.lines.length === 0 && !e.intakeBatches.some((b) => b.status === 'open')
        ? { cardRef: actions.find((a) => a.actionKey === 'ask_client_questions')?.ref ?? null }
        : null,
  }
}

function pathOf(url: string): string {
  try {
    return new URL(url, 'https://example.invalid').pathname
  } catch {
    return url
  }
}
