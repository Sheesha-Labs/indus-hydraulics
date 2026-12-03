import { isActionLabel, type ActionLabel } from './feed'

/**
 * The morning brief and evening summary (S30-T04, board 179): what needs the person, what came in, what the
 * Assistant did, what is late. Built from refs, fixed kind labels and counts ONLY: no client, supplier or contact
 * name, no price, margin or amount can reach the email, because no field here can carry free text.
 */

/** Refs the console prints: ENQ-2026-0001, INDUS/Q261155, SO-0001, PO-…, IH-RFQ-…, CLM-…. */
const REF =
  /\b(?:ENQ-\d{4}-\d{3,}|INDUS\/[A-Z]+\d+(?:-R\d+)?|SO-\d{3,}|PO-[A-Z0-9-]{3,}|IH-RFQ-[A-Z0-9-]{3,}|CLM-\d{4}-\d+)\b/

export function refIn(...texts: Array<string | null | undefined>): string | null {
  for (const t of texts) {
    const m = t ? REF.exec(t) : null
    if (m) return m[0]
  }
  return null
}

/** Fixed kind labels by row key (the part before ':'); anything else is "Other". */
const KIND: Readonly<Record<string, string>> = {
  'mail.client': 'Client emails',
  'mail.supplier': 'Supplier emails',
  'enquiry.created': 'New enquiries',
  'enquiry.acknowledged': 'Enquiries acknowledged',
  'review.waiting': 'Waiting in Review',
  'review.later': 'Back from Later',
  'outbound.stuck': 'Emails not sent',
  'outbound.unknown': 'Emails not confirmed',
  'outbound.mailbox': 'Emails waiting for a mailbox',
  'outbound.held': 'Emails held',
  task: 'Tasks overdue',
  'tasks.overdue': 'Tasks overdue',
  'mailbox.behind': 'Mailbox behind',
  'assistant.done': 'Done by the Assistant',
  'supplier.bank_change': 'Supplier bank-detail change',
  'supplier.rescreen': 'Supplier re-screen due',
  'company-doc': 'Company documents expiring',
  'company.documents': 'Company documents expiring',
  'supplier.documents_received': 'Supplier documents received',
}

export function kindOf(key: string): string {
  return KIND[key] ?? KIND[key.split(':')[0] ?? ''] ?? 'Other'
}

/** "3 enquiries created" counts 3; a row without a leading number counts 1. */
export function countOf(title: string): number {
  const m = /^(\d{1,4})\b/.exec(title.trim())
  return m ? Number(m[1]) : 1
}

export interface BriefRowIn {
  key: string
  title: string
  sub?: string | undefined
  href?: string | undefined
}

export interface BriefCardIn {
  id: string
  ref: string
  /** A fixed family label (Review's families). */
  family: string
}

export interface BriefItem {
  kind: string
  ref: string | null
  action: ActionLabel
  path: string
}

export interface BriefCount {
  kind: string
  count: number
}

export interface BriefModel {
  needsYou: { count: number; items: BriefItem[] }
  cameIn: BriefCount[]
  doneForYou: BriefCount[]
  late: { count: number; items: BriefItem[] }
}

const MAX = 5

function counts(rows: readonly BriefRowIn[]): BriefCount[] {
  const by = new Map<string, number>()
  for (const r of rows) by.set(kindOf(r.key), (by.get(kindOf(r.key)) ?? 0) + countOf(r.title))
  return [...by.entries()].map(([kind, count]) => ({ kind, count }))
}

/** A console path, never an absolute URL. */
function pathOf(href: string | undefined, fallback: string): string {
  return href && href.startsWith('/') && !href.startsWith('//') ? href : fallback
}

export function buildBriefModel(input: {
  needsTotal: number
  cards: readonly BriefCardIn[]
  cameIn: readonly BriefRowIn[]
  done: readonly BriefRowIn[]
  /** The Helper's cards arrive supplier-side first (Today's order), so the brief leads with sourcing. */
  late: readonly BriefRowIn[]
}): BriefModel {
  return {
    needsYou: {
      count: input.needsTotal,
      items: input.cards.slice(0, MAX).map((c) => ({
        kind: c.family,
        ref: refIn(c.ref),
        action: 'Review',
        path: `/review?card=${encodeURIComponent(c.id)}`,
      })),
    },
    cameIn: counts(input.cameIn),
    doneForYou: counts(input.done),
    late: {
      count: input.late.reduce((n, r) => n + countOf(r.title), 0),
      items: input.late.slice(0, MAX).map((r) => ({
        kind: kindOf(r.key),
        ref: refIn(r.title, r.sub, r.href),
        action: 'Open',
        path: pathOf(r.href, '/today'),
      })),
    },
  }
}

const WEEKDAY = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']

/** "Thursday brief · 3 things need you" / "· 1 thing needs you" / "· nothing needs you". Counts only. */
export function briefSubject(weekday: number, needs: number, kind: 'morning' | 'evening'): string {
  const head = kind === 'morning' ? `${WEEKDAY[weekday]} brief` : `${WEEKDAY[weekday]} summary`
  return `${head} · ${briefNeedsPhrase(needs)}`
}

export function briefNeedsPhrase(needs: number): string {
  if (needs <= 0) return 'nothing needs you'
  return needs === 1 ? '1 thing needs you' : `${needs} things need you`
}

/** Guard for callers: an action label from data is one of the five, else Open. */
export function briefAction(value: string): ActionLabel {
  return isActionLabel(value) ? value : 'Open'
}
