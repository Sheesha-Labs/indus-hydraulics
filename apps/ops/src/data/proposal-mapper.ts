import 'server-only'
import {
  parseProposal,
  type EmailEdit,
  type EmailPreview,
  type StoredCheck,
  type RfqSendPlan,
  type RfqSendProposal,
  type EquivalenceProposal,
  type EquivalencePreview,
  type RfqMessagesPreview,
  type RfqMessagesProposal,
} from '@indus/ops-core'
import type { $Enums } from '@indus/ops-db'
import type { OpsUser } from '../lib/access-core'

/**
 * A stored action → plain data for the ProposalCard (S06-T01). Plain JSON (no ReactNode, no functions): the
 * Review page binds the verbs. It applies a person's edit (effectivePayload) over the immutable proposal, turns
 * reasons into Why? links (`/why/<ref>~r<i>`), names the level as the card says it, and removes money (cost,
 * margin, landed, sell, or a check marked sensitive) for a Helper without "can see margins".
 */
export interface ActionRowForCard {
  id: string
  ref: string
  actionKey: string
  surface: string
  state: $Enums.ActionState
  levelAtTime: $Enums.AutopilotLevel
  /** S07-T01: the resolver's reasons; "Asked because: …" entries name the guardrail that asked. */
  levelReasons?: unknown
  headline: string
  reasons: unknown
  preview: unknown
  checks: unknown
  confidence: $Enums.Confidence | null
  unsureAbout: string | null
  options: unknown
  onApproveText: string | null
  effectivePayload: unknown
  editDiff: unknown
  staleAt: Date | null
  staleReason: string | null
  rejectReason: string | null
  chosenOption: string | null
  decidedAt: Date | null
  undoUntil: Date | null
  version: number
  createdAt: Date
  subjectType: string | null
  subjectId: string | null
  def: { label: string; lockedLevel: $Enums.AutopilotLevel | null }
  decidedBy: { initials: string; name: string } | null
}

export interface CardCheck {
  key: string
  mark: 'ok' | 'warn' | 'bad' | 'n'
  text: string
  right?: string
}
export interface CardEmail {
  mailbox: string | null
  to: string[]
  cc: string[]
  subject: string
  /** Plain text of the body, for the preview and the editor. */
  body: string
  /** Sanitised HTML when the proposal carried it (manual_reply). */
  html: string | null
  /** S08-T07: how a date in the email was worked out (board 93 "Why 26 Sep"). */
  whyDate?: {
    title: string
    steps: Array<{ label: string; value: string; note?: string | undefined }>
  } | null
  /** S09-T06 (board 168): a required choice (the regret reason), the suggestion preselected. */
  reasonChips?: {
    label: string
    options: Array<{ value: string; label: string }>
    value?: string | undefined
  } | null
  /** S09-T06: a switch on the body ("glad to quote on"); off sends `textOff`. */
  toggle?: { name: string; label: string; defaultOn: boolean } | null
  /** S14-T06 (board 108): the relay's rewrite table, source emails and open questions. */
  relay?: NonNullable<EmailPreview['relay']> | null
}
export interface QuoteCapturePreview {
  kind: 'quote_exceptions' | 'quote_confirm'
  quoteId: string
  enquiryRef: string
  exceptions: number
}

/** S18-T03: a client-portal card ("PO arrives", "Client reply") and its facts, from the notice's detail. */
export interface ClientPortalPreview {
  label: string
  href: string
  facts: { label: string; value: string }[]
  message: string | null
}

function clientPortalOf(actionKey: string, detail: unknown): ClientPortalPreview | null {
  if (actionKey !== 'recognise_client_po' || !detail || typeof detail !== 'object') return null
  const d = detail as Partial<ClientPortalPreview> & { kind?: string }
  if (d.kind !== 'client_portal' || !d.label || !d.href) return null
  return {
    label: d.label,
    href: d.href,
    facts: Array.isArray(d.facts) ? d.facts : [],
    message: typeof d.message === 'string' ? d.message : null,
  }
}

function quoteCaptureOf(actionKey: string, detail: unknown): QuoteCapturePreview | null {
  if (actionKey !== 'capture_supplier_quotes' || !detail || typeof detail !== 'object') return null
  const d = detail as { kind?: string; quoteId?: string; enquiryRef?: string; exceptions?: unknown[] }
  if (!d.quoteId || !d.enquiryRef) return null
  return {
    kind: d.kind === 'quote_exceptions' ? 'quote_exceptions' : 'quote_confirm',
    quoteId: d.quoteId,
    enquiryRef: d.enquiryRef,
    exceptions: Array.isArray(d.exceptions) ? d.exceptions.length : 0,
  }
}

export interface ProposalCardData {
  id: string
  ref: string
  actionKey: string
  kind: string
  type: string
  level: { label: string; locked: boolean }
  createdAt: string
  headline: string
  why: Array<{ text: string; evidenceId: string }>
  checks: CardCheck[]
  confidence: { level: 'Sure' | 'Likely' | 'Unsure'; reason?: string } | null
  unsureAbout: string | null
  options: Array<{ value: string; title: string; sub?: string }> | null
  onApproveText: string | null
  email: CardEmail | null
  /** S12-T05: the send plan of a Send supplier RFQs card (boards 136, 105). */
  rfqPlan: RfqSendPlan | null
  /** S13-T06 (board 125): the equivalents question's line, variants and possible equivalents. */
  equivalence: EquivalencePreview | null
  /** S14: follow-ups to an RFQ's suppliers (chasers, escalation, change, withdrawal, answer share). */
  messages: RfqMessagesPreview | null
  /** S15 (#17): the captured quote behind the card, and its open exceptions (board 143). */
  quoteCapture: QuoteCapturePreview | null
  /** S18-T03: an online acceptance or change request (board 229). */
  portal: ClientPortalPreview | null
  editable: readonly string[]
  edited: { by: string | null; fields: string[] } | null
  state: 'open' | 'approved' | 'rejected' | 'collapsed'
  rawState: $Enums.ActionState
  decided: { by: string; at: string; note?: string; undoRemainingMs?: number } | null
  stale: { reason: string } | null
  version: number
  /** The proposal did not fit its schema: shown as a failure, never approvable. */
  invalid: string | null
  /** S07-T01: what sent the card to Review ("Value above AED 200,000"). */
  askedBecause: string[]
  readOnly: boolean
}

export const LEVEL_LABEL: Readonly<Record<$Enums.AutopilotLevel, string>> = {
  off: 'Off',
  never: 'Never',
  suggest: 'Suggests',
  draft_and_ask: 'Asks you',
  do_and_tell: 'Does it, tells you',
  do_quietly: 'Does it quietly',
}

const MONEY = /\b(cost|margin|landed|sell|selling|price)\b/i

/** S17: cards only the Owner decides (client prices); a Helper sees them read-only. Mirrors ActionDefinition.ownerOnly. */
export const OWNER_ONLY_KEYS: ReadonlySet<string> = new Set(['price_quotation'])
/** S17: cards that carry margins in their headline and reasons; hidden from a Helper without "can see margins". */
export const MARGIN_CARD_KEYS: ReadonlySet<string> = new Set(['price_quotation'])

function isSensitive(c: StoredCheck): boolean {
  return c.sensitive === true || MONEY.test(c.label) || MONEY.test(c.detail ?? '')
}

const MARK: Record<StoredCheck['status'], CardCheck['mark']> = { pass: 'ok', warn: 'warn', fail: 'bad' }

function textOfHtml(html: string): string {
  return html
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/p>\s*<p[^>]*>/gi, '\n\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .trim()
}

function cardState(s: $Enums.ActionState): ProposalCardData['state'] {
  if (s === 'proposed' || s === 'later') return 'open'
  if (s === 'rejected' || s === 'undone' || s === 'cancelled' || s === 'reverted') return 'rejected'
  if (s === 'failed') return 'collapsed'
  return 'approved'
}

const ASKED = 'Asked because: '

/** The "Asked because: …" reasons the resolver stored, without the prefix (money masked for a Helper). */
export function askedBecauseOf(levelReasons: unknown, masked = false): string[] {
  if (!Array.isArray(levelReasons)) return []
  return levelReasons
    .filter((r): r is string => typeof r === 'string' && r.startsWith(ASKED))
    .map((r) => r.slice(ASKED.length))
    .filter((r) => !(masked && /margin|AED|USD/i.test(r)))
}

export function toProposalCardData(
  row: ActionRowForCard,
  user: Pick<OpsUser, 'role' | 'canSeeMargins'>,
  now = new Date()
): ProposalCardData {
  const parsed = parseProposal(row.actionKey, {
    headline: row.headline,
    reasons: (row.reasons as never) ?? [],
    checks: (row.checks as never) ?? [],
    confidence: row.confidence,
    unsureAbout: row.unsureAbout,
    options: (row.options as never) ?? null,
    onApproveText: row.onApproveText,
    preview: row.preview,
    surface: row.surface,
  })
  const masked = user.role !== 'owner' && !user.canSeeMargins
  const p = parsed.ok ? parsed.proposal : null
  const checks = (p?.checks ?? [])
    .filter((c) => !(masked && isSensitive(c)))
    .map((c, i) => ({
      key: `c${i}`,
      mark: MARK[c.status],
      text: c.label,
      ...(c.detail ? { right: c.detail } : {}),
    }))

  let email: CardEmail | null = null
  if (p && p.kind === 'email') {
    const e: EmailPreview = p.email
    const edit = (row.effectivePayload as EmailEdit | null) ?? {}
    email = {
      mailbox: e.mailbox,
      to: edit.to ?? e.to,
      cc: edit.cc ?? e.cc ?? [],
      subject: edit.subject ?? e.subject,
      body: edit.body ?? (e.text ?? textOfHtml(e.html ?? '')),
      html: edit.body === undefined ? (e.html ?? null) : null,
      whyDate: e.whyDate ?? null,
      reasonChips: e.reasonChips ?? null,
      relay: e.relay ?? null,
      // The switch is shown only while the body is the drafted one (an edit replaces both versions).
      toggle:
        e.toggle && edit.body === undefined
          ? { name: e.toggle.name, label: e.toggle.label, defaultOn: e.toggle.defaultOn }
          : null,
    }
  }

  const diff = row.editDiff as { by?: string; fields?: string[] } | null
  const undoRemainingMs = row.undoUntil ? Math.max(0, row.undoUntil.getTime() - now.getTime()) : 0
  const state = cardState(row.state)
  const locked = row.def.lockedLevel !== null && row.def.lockedLevel !== 'never'
  return {
    id: row.id,
    ref: row.ref,
    actionKey: row.actionKey,
    kind: parsed.kind,
    type:
      clientPortalOf(row.actionKey, p && p.kind === 'notice' ? (p as { detail?: unknown }).detail : null)
        ?.label ?? row.def.label,
    level: {
      label: locked ? 'Locked · you send' : LEVEL_LABEL[row.levelAtTime],
      locked,
    },
    createdAt: row.createdAt.toISOString(),
    headline: row.headline,
    why: (p?.reasons ?? []).map((r, i) => ({ text: r.text, evidenceId: `${row.ref}~r${i}` })),
    checks,
    confidence: row.confidence
      ? {
          level: row.confidence === 'sure' ? 'Sure' : row.confidence === 'likely' ? 'Likely' : 'Unsure',
          ...(row.confidence !== 'sure' && row.unsureAbout ? { reason: row.unsureAbout } : {}),
        }
      : null,
    unsureAbout: row.unsureAbout,
    options:
      (p?.options ?? null)?.map((o) => ({
        value: o.key,
        title: o.label,
        ...(o.consequence ? { sub: o.consequence } : {}),
      })) ?? null,
    onApproveText: row.onApproveText,
    email,
    rfqPlan: p && p.kind === 'rfq_send' ? (p as RfqSendProposal).plan : null,
    equivalence: p && p.kind === 'equivalence' ? (p as EquivalenceProposal).equivalence : null,
    messages: p && p.kind === 'rfq_messages' ? (p as RfqMessagesProposal).messages : null,
    quoteCapture: quoteCaptureOf(row.actionKey, p && p.kind === 'notice' ? (p as { detail?: unknown }).detail : null),    portal: clientPortalOf(
      row.actionKey,
      p && p.kind === 'notice' ? (p as { detail?: unknown }).detail : null
    ),

    editable: parsed.ok ? parsed.editable : [],
    edited: diff?.fields?.length ? { by: diff.by ?? null, fields: diff.fields } : null,
    state,
    rawState: row.state,
    decided:
      row.decidedAt && row.decidedBy
        ? {
            by: row.decidedBy.initials,
            at: row.decidedAt.toISOString(),
            ...(row.rejectReason ? { note: row.rejectReason } : {}),
            ...(undoRemainingMs > 0 ? { undoRemainingMs } : {}),
          }
        : null,
    stale: row.staleAt ? { reason: row.staleReason ?? 'The record changed since this was drafted.' } : null,
    version: row.version,
    invalid: parsed.ok ? null : parsed.error,
    askedBecause: askedBecauseOf(row.levelReasons, masked),
    // A Helper never approves a locked action (#20 quotation, #28 supplier POs) or a client-mailbox reply.
    readOnly:
      (user.role !== 'owner' &&
        (locked || row.actionKey === 'manual_reply' || OWNER_ONLY_KEYS.has(row.actionKey))) ||
      // S06-T08: an instruction the Assistant could not turn into an action has nothing to approve.
      (row.actionKey === 'instruction' && row.onApproveText === null),
  }
}
