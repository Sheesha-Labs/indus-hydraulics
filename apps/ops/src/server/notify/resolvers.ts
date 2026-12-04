import 'server-only'
import { monthKey } from '@indus/ops-ai'
import { opsDb, type Prisma } from '@indus/ops-db'

/**
 * The self-resolving notifications (S30-T01, board 180). Each entry owns one dedupe-key family: the key builder
 * every raise and resolve call uses (so the strings cannot drift), and the predicate that says the thing the
 * notification reported has been dealt with. Domain services resolve inline with `resolveByKey`; the sweep
 * (`ops.notify.resolve.sweep`) re-asks the predicate for anything a call site missed.
 *
 * A key outside every family (a one-off notice, "Draft kept", a sign-off reminder) resolves only when a person
 * dismisses it (resolvedReason 'dismissed').
 */
export type NotifyDb = Prisma.TransactionClient | typeof opsDb

export interface Resolver {
  /** The key family: the exact key when `exact`, otherwise the prefix before the subject id. */
  readonly prefix: string
  readonly exact?: boolean
  /** Recorded as `resolvedReason` when the sweep or a call site closes the notification. */
  readonly reason: string
  isResolved(db: NotifyDb, subject: string, now: Date): Promise<boolean>
}

const OUTBOUND_SETTLED = [
  'sent',
  'cancelled',
  'undone',
  'superseded',
  'suppressed_preview',
] as const
const QUOTATION_DECIDED = ['won', 'lost', 'superseded', 'cancelled'] as const
const CALLBACK_OPEN = ['new', 'calling', 'no_answer'] as const

/** The first segment of a subject (`<id>:<threshold>` → `<id>`). */
const head = (subject: string) => subject.split(':')[0] ?? ''
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const isId = (s: string) => UUID.test(s)

async function outboundSettled(db: NotifyDb, subject: string): Promise<boolean> {
  if (!isId(subject)) return false
  const row = await db.outboundEmail.findUnique({
    where: { id: subject },
    select: { status: true },
  })
  return !row || (OUTBOUND_SETTLED as readonly string[]).includes(row.status)
}

async function quotationDecided(db: NotifyDb, subject: string): Promise<boolean> {
  if (!isId(subject)) return false
  const q = await db.quotation.findUnique({ where: { id: subject }, select: { status: true } })
  return !q || (QUOTATION_DECIDED as readonly string[]).includes(q.status)
}

async function submissionHandled(db: NotifyDb, subject: string): Promise<boolean> {
  if (!isId(subject)) return false
  const s = await db.clientPortalSubmission.findUnique({
    where: { id: subject },
    select: { status: true },
  })
  return !s || s.status !== 'received'
}

async function enquiryTakenUp(db: NotifyDb, subject: string): Promise<boolean> {
  if (!isId(subject)) return false
  const e = await db.enquiry.findUnique({ where: { id: subject }, select: { stage: true } })
  return !e || e.stage !== 'new'
}

export const RESOLVERS = {
  assistant_paused: {
    prefix: 'assistant_paused',
    exact: true,
    reason: 'resumed',
    isResolved: async (db) => {
      const s = await db.assistantState.findUnique({ where: { id: 1 }, select: { pausedAt: true } })
      return !s?.pausedAt
    },
  },
  mailbox_disconnected: {
    prefix: 'mailbox_disconnected:',
    reason: 'mailbox_live',
    isResolved: async (db, subject) => {
      if (!isId(subject)) return false
      const m = await db.mailbox.findUnique({ where: { id: subject }, select: { status: true } })
      return !m || m.status === 'live'
    },
  },
  callback: {
    prefix: 'callback:',
    reason: 'called',
    isResolved: async (db, subject) => {
      const id = head(subject)
      if (!isId(id)) return false
      const c = await db.callbackRequest.findUnique({ where: { id }, select: { status: true } })
      return !c || !(CALLBACK_OPEN as readonly string[]).includes(c.status)
    },
  },
  callback_requested: {
    prefix: 'callback-new:',
    reason: 'called',
    isResolved: async (db, subject) => {
      if (!isId(subject)) return false
      const c = await db.callbackRequest.findUnique({
        where: { id: subject },
        select: { status: true },
      })
      return !c || c.status !== 'new'
    },
  },
  po_received: {
    prefix: 'po:',
    reason: 'po_check_decided',
    isResolved: async (db, subject) => {
      if (!isId(subject)) return false
      const c = await db.poCheck.findUnique({ where: { id: subject }, select: { status: true } })
      return !c || c.status === 'order_created' || c.status === 'abandoned'
    },
  },
  fresh_link_requested: {
    prefix: 'fresh_link:',
    reason: 'link_sent',
    isResolved: submissionHandled,
  },
  payment_advice_uploaded: {
    prefix: 'payment-advice:',
    reason: 'advice_handled',
    isResolved: submissionHandled,
  },
  fx_moved: { prefix: 'fx_moved:', reason: 'quotation_decided', isResolved: quotationDecided },
  quotation_viewed: {
    prefix: 'quotation_viewed:',
    reason: 'quotation_decided',
    isResolved: quotationDecided,
  },
  budget_80: {
    prefix: 'budget80:',
    reason: 'month_rolled',
    isResolved: async (_db, subject, now) => subject !== monthKey(now),
  },
  budget_100: {
    prefix: 'budget100:',
    reason: 'month_rolled',
    isResolved: async (_db, subject, now) => subject !== monthKey(now),
  },
  company_document: {
    prefix: 'company-doc:',
    reason: 'document_replaced',
    isResolved: async (db, subject) => {
      const id = head(subject)
      if (!isId(id)) return false
      const d = await db.complianceDocument.findUnique({
        where: { id },
        select: { archivedAt: true },
      })
      return !d || d.archivedAt !== null
    },
  },
  outbound_unknown: {
    prefix: 'outbound_unknown:',
    reason: 'reconciled',
    isResolved: async (db, subject) => {
      if (!isId(subject)) return false
      const row = await db.outboundEmail.findUnique({
        where: { id: subject },
        select: { status: true },
      })
      return !row || row.status !== 'unknown'
    },
  },
  identifier_gate: {
    prefix: 'identifier_gate:',
    reason: 'send_settled',
    isResolved: outboundSettled,
  },
  contact_not_verified: {
    prefix: 'contact_not_verified:',
    reason: 'send_settled',
    isResolved: outboundSettled,
  },
  zoho_disconnected: {
    prefix: 'zoho-disconnected',
    exact: true,
    reason: 'next_sync',
    isResolved: async (db) => {
      const c = await db.integrationConnection.findUnique({
        where: { provider: 'zoho_books' },
        select: { status: true },
      })
      return c?.status === 'connected'
    },
  },
  fx_source: {
    prefix: 'fx-source:',
    reason: 'next_sync',
    isResolved: async (db, subject) => {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(subject)) return false
      return (
        (await db.fxRate.count({
          where: { rateDate: new Date(`${subject}T00:00:00Z`), stale: false },
        })) > 0
      )
    },
  },
  new_enquiry: { prefix: 'enquiry-new:', reason: 'opened', isResolved: enquiryTakenUp },
  high_value_enquiry: { prefix: 'enquiry-high:', reason: 'opened', isResolved: enquiryTakenUp },
  quote_captured: {
    prefix: 'quote-captured:',
    reason: 'quote_decided',
    isResolved: async (db, subject) => {
      if (!isId(subject)) return false
      const q = await db.supplierQuote.findUnique({
        where: { id: subject },
        select: { status: true },
      })
      return !q || (q.status !== 'capturing' && q.status !== 'needs_review')
    },
  },
  task_due: {
    prefix: 'task:',
    reason: 'task_done',
    isResolved: async (db, subject) => {
      if (!isId(subject)) return false
      const t = await db.task.findUnique({ where: { id: subject }, select: { status: true } })
      return !t || t.status !== 'open'
    },
  },
} as const satisfies Record<string, Resolver>

export type ResolverName = keyof typeof RESOLVERS

/** The dedupe key for a family and its subject: the only way a call site should spell one. */
export function notifyKey(name: ResolverName, subject = ''): string {
  const r: Resolver = RESOLVERS[name]
  return r.exact ? r.prefix : `${r.prefix}${subject}`
}

/** The family a stored key belongs to, and its subject; null for a key only a person resolves. */
export function resolverFor(
  dedupeKey: string
): { name: ResolverName; resolver: Resolver; subject: string } | null {
  let best: { name: ResolverName; resolver: Resolver; subject: string } | null = null
  for (const [name, r] of Object.entries(RESOLVERS) as Array<[ResolverName, Resolver]>) {
    const hit = r.exact ? dedupeKey === r.prefix : dedupeKey.startsWith(r.prefix)
    if (hit && (!best || r.prefix.length > best.resolver.prefix.length))
      best = { name, resolver: r, subject: r.exact ? '' : dedupeKey.slice(r.prefix.length) }
  }
  return best
}
