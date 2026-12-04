import 'server-only'
import {
  fileSpanContexts,
  type FileSpanContext,
  type PageGeometry,
  type SheetWindow,
  type SpanRow,
} from '../server/intake/span-view'
import { cache } from 'react'
import { opsDb, type $Enums } from '@indus/ops-db'
import {
  encodeEvidenceId,
  parseEvidenceId,
  parseProposal,
  sourceWindow,
  type EvidenceRef,
  type StoredCheck,
} from '@indus/ops-core'
import type { OpsUser } from '../lib/access-core'
import { env } from '../lib/env'
import { evidenceFixture } from './why-fixture'
import { correctableFor, type CorrectionChoice } from '../server/assistant/actions/override-value'
import { LEVEL_LABEL } from './proposal-mapper'
import '../server/assistant/actions'

/**
 * The Why? read (S06-T05, board 112, ADR-12): what an action decided, its reasons with the exact source text
 * highlighted, the alternatives and why they lost, the code checks, the confidence, the value's history, and
 * what a person may change it to.
 *
 * Two round trips: the action (or the history row and its action), then in parallel its spans, the source
 * message, the subject's history and the team's initials. (decision) That is more than the two queries of
 * CLAUDE.md §6.1, which counts round trips for list pages; a drawer that names its sources needs the sources.
 *
 * A Helper without "can see margins" gets sensitive history rows as "Hidden" and no cost line: masked here,
 * never sent.
 */
export type WhyTab = 'reasons' | 'sources' | 'history'
export type SourceFileType = 'MAIL' | 'PDF' | 'XLS' | 'DOC' | 'IMG'

export interface WhySpan {
  key: string
  /** The reason this span backs, when known. */
  reasonIndex: number | null
  sourceKind: string
  fileType: SourceFileType
  doc: string
  meta: string
  text: string
  match: string
  matchAt?: number
  location: string
  openHref: string
  /** The source text no longer hashes to what was read: the offsets may be off. */
  changed: boolean
  /** A scanned page with no text layer: the page frame only. */
  pageOnly: boolean
  /** S08: a PDF span's page, drawn with its box. */
  page?: PageGeometry
  /** S08: a sheet span's rows around the cited cell. */
  sheet?: SheetWindow
  /** S08: an image span's file. */
  imageUrl?: string
}

export interface WhyHistoryRow {
  key: string
  time: string
  who: string
  field: string
  before: string
  after: string
  note: string | null
  /** This row's own evidence id (ae_<id>), or the action's when the Assistant made it. */
  evidenceId: string
}

export interface WhyCorrection {
  /** The action ref the correction is made against. */
  actionRef: string
  label: string
  valueType: 'class' | 'option' | 'text'
  current: string | null
  choices: CorrectionChoice[]
  consequence: string
  /** The value can also be searched for (a linked record: Link to…'s search for this message). */
  search: { kind: 'link'; messageId: string } | null
}

export interface WhyView {
  id: string
  /** "Why? · Mail". */
  eyebrow: string
  /** The decision statement. */
  title: string
  initialTab: WhyTab
  /** The span the link pointed at (a reason's), highlighted as active. */
  activeSpan: string | null
  reasons: Array<{ text: string; evidence?: { label: string; evidenceId: string } }>
  alternatives: Array<{ key: string; label: string; why: string }>
  checks: Array<{ key: string; mark: 'ok' | 'warn' | 'bad'; text: string; right: string }>
  confidence: { level: 'Sure' | 'Likely' | 'Unsure'; reason?: string } | null
  /** "Do quietly · claude-haiku-5-5 · classify-mail.v1 · $0.0012" (cost for the Owner only). */
  footnote: string | null
  spans: WhySpan[]
  /** When there is nothing to highlight, why ("Found by the mail checks; no quoted text"). */
  noQuote: string | null
  history: WhyHistoryRow[]
  correction: WhyCorrection | null
  /** The action was reverted or corrected later. */
  overridden: string | null
}

type Viewer = Pick<OpsUser, 'role' | 'canSeeMargins'>

const AREA: Record<string, string> = {
  mail: 'Mail',
  classify_mail: 'Mail',
  link_mail: 'Mail',
  ooo_facts: 'Mail',
}

const DAY = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Dubai',
  day: 'numeric',
  month: 'short',
})
const CLOCK = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Dubai',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
})
/** "24 Sep 10:02" (Dubai). */
const TIME = { format: (d: Date) => `${DAY.format(d)} ${CLOCK.format(d)}` }

const MARK: Record<StoredCheck['status'], 'ok' | 'warn' | 'bad'> = {
  pass: 'ok',
  warn: 'warn',
  fail: 'bad',
}

const CONFIDENCE: Record<$Enums.Confidence, 'Sure' | 'Likely' | 'Unsure'> = {
  sure: 'Sure',
  likely: 'Likely',
  unsure: 'Unsure',
}

function shown(v: unknown): string {
  if (v === null || v === undefined || v === '') return '—'
  if (typeof v === 'string') return v.replace(/_/g, ' ')
  return JSON.stringify(v)
}

/** A quoted phrase inside a reason's text: “…”. */
function quoteIn(text: string): string | null {
  const m = /“([^”]{2,})”/.exec(text)
  return m?.[1] ?? null
}

const ACTION_SELECT = {
  id: true,
  ref: true,
  actionKey: true,
  surface: true,
  state: true,
  levelAtTime: true,
  headline: true,
  reasons: true,
  preview: true,
  checks: true,
  confidence: true,
  unsureAbout: true,
  options: true,
  onApproveText: true,
  subjectType: true,
  subjectId: true,
  model: true,
  promptVersion: true,
  costUsd: true,
  createdAt: true,
  def: { select: { label: true, group: true } },
} as const

async function loadAction(e: EvidenceRef) {
  if (e.kind === 'span' || e.kind === 'insight') return null
  if (e.kind === 'event') {
    const ev = await opsDb.activityEvent.findUnique({ where: { id: e.eventId } })
    if (!ev) return null
    const action = ev.actionId
      ? await opsDb.assistantAction.findUnique({
          where: { id: ev.actionId },
          select: ACTION_SELECT,
        })
      : null
    return { action, event: ev }
  }
  if (e.kind === 'fixture') return null
  const action = await opsDb.assistantAction.findUnique({
    where: { ref: e.ref },
    select: ACTION_SELECT,
  })
  return action ? { action, event: null } : null
}

type LoadedAction = NonNullable<NonNullable<Awaited<ReturnType<typeof loadAction>>>['action']>
type LoadedEvent = NonNullable<Awaited<ReturnType<typeof loadAction>>>['event']

function historyRows(
  rows: Array<{
    id: string
    at: Date
    actorKind: $Enums.ActorKind
    actorId: string | null
    actionId: string | null
    field: string | null
    before: unknown
    after: unknown
    note: string | null
    sensitive: boolean
  }>,
  initials: Map<string, string>,
  refs: Map<string, string>,
  masked: boolean
): WhyHistoryRow[] {
  return rows.map((r) => {
    const hide = masked && r.sensitive
    const ref = r.actionId ? refs.get(r.actionId) : undefined
    return {
      key: r.id,
      time: TIME.format(r.at),
      who:
        r.actorKind === 'assistant'
          ? `Assistant${ref ? ` · ${ref}` : ''}`
          : r.actorKind === 'user'
            ? (initials.get(r.actorId ?? '') ?? 'Someone')
            : 'System',
      field: r.field ?? '—',
      before: hide ? 'Hidden' : shown(r.before),
      after: hide ? 'Hidden' : shown(r.after),
      note: r.note,
      evidenceId:
        r.actorKind === 'assistant' && ref
          ? encodeEvidenceId({ kind: 'field', ref, field: r.field ?? 'value' })
          : encodeEvidenceId({ kind: 'event', eventId: r.id }),
    }
  })
}

async function build(
  e: EvidenceRef,
  action: LoadedAction | null,
  event: LoadedEvent,
  viewer: Viewer
): Promise<WhyView | null> {
  const masked = viewer.role !== 'owner' && !viewer.canSeeMargins
  const subjectType = action?.subjectType ?? event?.subjectType ?? null
  const subjectId = action?.subjectId ?? event?.subjectId ?? null
  if (!action && !event) return null

  const parsed = action
    ? parseProposal(action.actionKey, {
        headline: action.headline,
        reasons: (action.reasons as never) ?? [],
        checks: (action.checks as never) ?? [],
        confidence: action.confidence,
        unsureAbout: action.unsureAbout,
        options: (action.options as never) ?? null,
        onApproveText: action.onApproveText,
        preview: action.preview,
        surface: action.surface,
      })
    : null
  const p = parsed?.ok ? parsed.proposal : null
  const reasons = p?.reasons ?? []
  const spanIds = reasons.flatMap((r) => r.spanIds ?? [])
  const isMail = subjectType === 'mail_message' && !!subjectId

  const [spans, message, history, team, revertedBy] = await Promise.all([
    action && (spanIds.length || isMail)
      ? opsDb.sourceSpan.findMany({
          where: {
            OR: [
              ...(spanIds.length ? [{ id: { in: spanIds } }] : []),
              ...(isMail ? [{ sourceKind: 'email', sourceId: subjectId! }] : []),
            ],
            resolved: { not: 'unresolved' },
          },
          orderBy: { createdAt: 'desc' },
          take: 40,
        })
      : Promise.resolve([]),
    isMail
      ? opsDb.mailMessage.findUnique({
          where: { id: subjectId! },
          select: {
            id: true,
            threadId: true,
            subject: true,
            bodyText: true,
            bodyTextHash: true,
            fromAddress: true,
            sentAt: true,
            classification: true,
          },
        })
      : Promise.resolve(null),
    subjectType && subjectId
      ? opsDb.activityEvent.findMany({
          where: {
            subjectType: subjectType as $Enums.RecordType,
            subjectId,
            ...(e.kind === 'field' ? { field: e.field } : {}),
            ...(event?.field ? { field: event.field } : {}),
          },
          orderBy: { at: 'desc' },
          take: 30,
        })
      : Promise.resolve([]),
    opsDb.user.findMany({ select: { id: true, initials: true } }),
    action
      ? opsDb.assistantAction.findMany({
          where: { revertOfId: action.id },
          select: { id: true, ref: true, headline: true },
          take: 1,
        })
      : Promise.resolve([]),
  ])

  const initials = new Map(team.map((u) => [u.id, u.initials]))
  const refs = new Map<string, string>(action ? [[action.id, action.ref]] : [])
  // An action's history: the fields it set (or the one the link named), newest first.
  const own = action ? correctableFor(action.actionKey)?.field : undefined
  const fields = new Set(
    own ? [own] : history.filter((h) => action && h.actionId === action.id).map((h) => h.field)
  )
  const relevant =
    e.kind === 'field' || event?.field || fields.size === 0
      ? history
      : history.filter((h) => fields.has(h.field))
  const historyView = historyRows(relevant, initials, refs, masked)

  // Spans: the stored ids first, else the subject's email spans matched to a reason by its quote.
  const sourceText = message ? `${message.subject ?? ''}\n${message.bodyText ?? ''}` : ''
  const byQuote = new Map<string, (typeof spans)[number]>()
  for (const s of spans) if (!byQuote.has(s.quote)) byQuote.set(s.quote, s)
  const picked: Array<{ span: (typeof spans)[number]; reasonIndex: number | null }> = []
  reasons.forEach((r, i) => {
    const ids = r.spanIds ?? []
    const stored = spans.filter((s) => ids.includes(s.id))
    if (stored.length) for (const s of stored) picked.push({ span: s, reasonIndex: i })
    else {
      const q = quoteIn(r.text)
      const s = q ? byQuote.get(q) : undefined
      if (s && !picked.some((x) => x.span.id === s.id)) picked.push({ span: s, reasonIndex: i })
    }
  })

  const fileCtx = await fileSpanContexts(picked.map((x) => x.span))
  const spanViews = picked.flatMap(({ span, reasonIndex }): WhySpan[] => {
    if (span.sourceKind === 'email' && message) {
      const changed = !!span.textHash && span.textHash !== message.bodyTextHash
      const w =
        span.charStart !== null && span.charEnd !== null
          ? sourceWindow(sourceText, span.charStart, span.charEnd)
          : null
      const usable = w && !changed && w.match === span.quote ? w : null
      return [
        {
          key: span.id,
          reasonIndex,
          sourceKind: 'email',
          fileType: 'MAIL' as const,
          doc: message.subject || '(no subject)',
          meta: `Email · ${TIME.format(message.sentAt)} · ${message.fromAddress}`,
          text: usable ? usable.text : `“${span.quote}”`,
          match: usable ? usable.match : span.quote,
          ...(usable ? { matchAt: usable.matchAt } : {}),
          location: usable ? `Paragraph ${usable.paragraph}` : 'As quoted when it was read',
          openHref: `/mail/all/${message.threadId}`,
          changed,
          pageOnly: false,
        },
      ]
    }
    return [fileSpanView(span, fileCtx.get(span.id) ?? null, reasonIndex)]
  })

  const focusReason = e.kind === 'reason' ? e.index : null
  const activeSpan =
    focusReason !== null
      ? (spanViews.find((s) => s.reasonIndex === focusReason)?.key ?? null)
      : null
  const initialTab: WhyTab =
    e.kind === 'reason' && activeSpan
      ? 'sources'
      : e.kind === 'field' || e.kind === 'event'
        ? 'history'
        : 'reasons'

  const correctable = action ? correctableFor(action.actionKey) : null
  const correction: WhyCorrection | null =
    action && correctable && action.state !== 'reverted' && !revertedBy.length
      ? {
          actionRef: action.ref,
          label: correctable.label,
          valueType: correctable.valueType,
          current:
            correctable.field === 'classification' ? (message?.classification ?? null) : null,
          choices: correctable
            .choices(action)
            .filter((c) =>
              correctable.field === 'classification' ? c.key !== message?.classification : true
            ),
          consequence: correctable.consequence,
          search: correctable.search?.(action) ?? null,
        }
      : null

  const alternatives = (p?.options ?? []).map((o) => ({
    key: o.key,
    label: o.label,
    why: o.consequence,
  }))
  const checks = (p?.checks ?? [])
    .filter((c) => !(masked && c.sensitive))
    .map((c, i) => ({ key: `c${i}`, mark: MARK[c.status], text: c.label, right: c.detail ?? '' }))

  const cost =
    action && viewer.role === 'owner' && Number(action.costUsd) > 0
      ? `$${Number(action.costUsd).toFixed(4)}`
      : null
  const footnote = action
    ? [LEVEL_LABEL[action.levelAtTime], action.model, action.promptVersion, cost]
        .filter(Boolean)
        .join(' · ')
    : null

  const area = action ? (AREA[action.actionKey] ?? action.def.label) : 'History'
  const title = action
    ? action.headline
    : `${event!.actorKind === 'user' ? (initials.get(event!.actorId ?? '') ?? 'Someone') : 'The system'} changed ${event!.field ?? 'this record'}`

  return {
    id: encodeEvidenceId(e),
    eyebrow: `Why? · ${area}`,
    title,
    initialTab,
    activeSpan,
    reasons: reasons.map((r, i) => {
      const span = spanViews.find((s) => s.reasonIndex === i)
      return {
        text: r.text,
        ...(action && span
          ? {
              evidence: {
                label: r.evidenceLabel ?? 'Source',
                evidenceId: encodeEvidenceId({ kind: 'reason', ref: action.ref, index: i }),
              },
            }
          : {}),
      }
    }),
    alternatives,
    checks,
    confidence: action?.confidence
      ? {
          level: CONFIDENCE[action.confidence],
          ...(action.unsureAbout ? { reason: action.unsureAbout } : {}),
        }
      : null,
    footnote,
    spans: spanViews,
    noQuote:
      action && spanViews.length === 0
        ? reasons.length
          ? 'No quoted text: these reasons come from code checks on the sender and the thread.'
          : 'Found by the mail checks; there is no quoted text.'
        : null,
    history: historyView,
    correction,
    overridden:
      action?.state === 'reverted' || revertedBy.length
        ? `Reverted${revertedBy[0] ? ` · ${revertedBy[0].headline}` : ''}`
        : null,
  }
}

const FILE_TYPE: Record<string, SourceFileType> = {
  pdf: 'PDF',
  sheet: 'XLS',
  docx: 'DOC',
  image: 'IMG',
}

/** A span in a stored file (S08): its page box, sheet cell, text window or image; else the quote as cited. */
function fileSpanView(
  span: SpanRow,
  ctx: FileSpanContext | null,
  reasonIndex: number | null
): WhySpan {
  const pageOnly = span.resolved === 'page_only'
  const where =
    span.sourceKind === 'sheet'
      ? [span.sheet, span.cellRef].filter(Boolean).join(' · ') || 'As quoted'
      : span.page
        ? `Page ${span.page}${pageOnly ? ' · scanned' : ''}`
        : 'As quoted'
  return {
    key: span.id,
    reasonIndex,
    sourceKind: span.sourceKind,
    fileType: FILE_TYPE[span.sourceKind] ?? 'PDF',
    doc: ctx?.fileName ?? (span.sourceKind === 'image' ? 'Scanned page' : 'Document'),
    meta: span.sourceKind === 'sheet' ? (span.sheet ?? '') : span.page ? `Page ${span.page}` : '',
    text: ctx?.text?.text ?? `“${span.quote}”`,
    match: ctx?.text?.match ?? span.quote,
    ...(ctx?.text ? { matchAt: ctx.text.matchAt } : {}),
    location: pageOnly ? 'Read from a scanned page' : where,
    openHref: `/api/files/${span.sourceId}`,
    changed: false,
    pageOnly: pageOnly && !ctx?.imageUrl,
    ...(ctx?.page ? { page: ctx.page } : {}),
    ...(ctx?.sheet ? { sheet: ctx.sheet } : {}),
    ...(ctx?.imageUrl ? { imageUrl: ctx.imageUrl } : {}),
  }
}

/** `sp_<uuid>` (S08): one span on its own, e.g. a value on an extracted line; the Sources tab only. */
async function buildSpanView(e: Extract<EvidenceRef, { kind: 'span' }>): Promise<WhyView | null> {
  const span = await opsDb.sourceSpan.findUnique({ where: { id: e.spanId } })
  if (!span) return null
  let view: WhySpan
  if (span.sourceKind === 'email') {
    const m = await opsDb.mailMessage.findUnique({
      where: { id: span.sourceId },
      select: {
        threadId: true,
        subject: true,
        bodyText: true,
        bodyTextHash: true,
        fromAddress: true,
        sentAt: true,
      },
    })
    const changed = !!span.textHash && !!m && span.textHash !== m.bodyTextHash
    const w =
      m?.bodyText && span.charStart !== null && span.charEnd !== null && !changed
        ? sourceWindow(m.bodyText, span.charStart, span.charEnd)
        : null
    view = {
      key: span.id,
      reasonIndex: null,
      sourceKind: 'email',
      fileType: 'MAIL',
      doc: m?.subject || '(no subject)',
      meta: m ? `Email · ${TIME.format(m.sentAt)} · ${m.fromAddress}` : 'Email',
      text: w ? w.text : `“${span.quote}”`,
      match: w ? w.match : span.quote,
      ...(w ? { matchAt: w.matchAt } : {}),
      location: w ? `Paragraph ${w.paragraph}` : 'As quoted when it was read',
      openHref: m ? `/mail/all/${m.threadId}` : '/mail',
      changed,
      pageOnly: false,
    }
  } else {
    const ctx = await fileSpanContexts([span])
    view = fileSpanView(span, ctx.get(span.id) ?? null, null)
  }
  return {
    id: encodeEvidenceId(e),
    eyebrow: 'Why? · Extracted value',
    title: `Read as “${span.quote.length > 80 ? `${span.quote.slice(0, 80)}…` : span.quote}”`,
    initialTab: 'sources',
    activeSpan: span.id,
    reasons: [],
    alternatives: [],
    checks: [
      {
        key: 'c0',
        mark: span.resolved === 'unresolved' ? 'bad' : span.resolved === 'exact' ? 'ok' : 'warn',
        text:
          span.resolved === 'exact'
            ? 'Found word for word in the source'
            : span.resolved === 'fuzzy'
              ? 'Found with small differences'
              : span.resolved === 'page_only'
                ? 'Read from a scanned page'
                : 'Not found in the source',
        right: '',
      },
    ],
    confidence: null,
    footnote: null,
    spans: [view],
    noQuote: null,
    history: [],
    correction: null,
    overridden: null,
  }
}

interface StoredFact {
  id: string
  text: string
  values: Array<{ key: string; value: number; display: string }>
  drill?: { label: string; href: string }
}

const REPORT_PAGE: Record<string, string> = {
  winloss: '/reports/winloss',
  pipeline: '/reports/pipeline',
  overdue: '/reports/overdue',
}

/**
 * `ri_<uuid>~i<n>` (S33): one insight of a stored report note. Reasons are the facts it cites (computed by code,
 * with their figures); Sources open each fact's records; History says when it was written and with which prompt.
 * A note made for a viewer who may see margins is not shown to one who may not.
 */
async function buildInsightView(
  e: Extract<EvidenceRef, { kind: 'insight' }>,
  viewer: Viewer
): Promise<WhyView | null> {
  const r = await opsDb.reportInsight.findUnique({
    where: { id: e.insightId },
    select: { report: true, scopeKey: true, facts: true, insights: true, promptVersion: true, createdAt: true },
  })
  if (!r) return null
  const canSeeMargins = viewer.role === 'owner' || viewer.canSeeMargins
  if (r.scopeKey.includes(':margins') && !canSeeMargins) return null
  const insight = (r.insights as Array<{ text: string; factIds: string[] }>)[e.index - 1]
  if (!insight) return null
  const facts = r.facts as unknown as StoredFact[]
  const cited = insight.factIds.flatMap((id) => facts.filter((f) => f.id === id))
  const id = encodeEvidenceId(e)
  const page = REPORT_PAGE[r.report] ?? '/reports'
  return {
    id,
    eyebrow: 'Why? · Report insight',
    title: insight.text,
    initialTab: 'reasons',
    activeSpan: null,
    reasons: cited.map((f) => ({ text: `${f.text}.` })),
    alternatives: [],
    checks: [
      { key: 'c0', mark: 'ok', text: 'Every number is in a fact computed from the records', right: '' },
      { key: 'c1', mark: 'ok', text: 'No stock claims', right: '' },
    ],
    confidence: null,
    footnote: r.promptVersion,
    spans: cited.map((f, k) => ({
      key: f.id,
      reasonIndex: k,
      sourceKind: 'report',
      fileType: 'DOC' as const,
      doc: f.drill?.label ?? 'Report',
      meta: f.values.map((x) => x.display).join(' · '),
      text: `${f.text}.`,
      match: '',
      location: 'Computed from the records',
      openHref: f.drill?.href ?? page,
      changed: false,
      pageOnly: false,
    })),
    noQuote: cited.length ? null : 'The insight cites no stored fact',
    history: [
      {
        key: 'generated',
        time: TIME.format(r.createdAt),
        who: 'Assistant',
        field: 'insight',
        before: '',
        after: insight.text,
        note: `Written with ${r.promptVersion} from ${facts.length} facts`,
        evidenceId: id,
      },
    ],
    correction: null,
    overridden: null,
  }
}

/** Null for a malformed or unknown id: the drawer's not-found state. */
export const getWhy = cache(async (evidenceId: string, viewer: Viewer): Promise<WhyView | null> => {
  const e = parseEvidenceId(evidenceId)
  if (!e) return null
  if (e.kind === 'fixture') return evidenceFixture(e.id, env().APP_ENV)
  if (e.kind === 'span') return buildSpanView(e)
  if (e.kind === 'insight') return buildInsightView(e, viewer)
  const loaded = await loadAction(e)
  if (!loaded) return null
  return build(e, loaded.action, loaded.event, viewer)
})
