import 'server-only'
import {
  AUTOPILOT_LEVEL_WORD,
  compare,
  dearerPct,
  enquiryCoverage,
  formatDecimal,
  isQuoteCell,
  type CellChip,
  type CompareRow,
  type EnquiryCoverage,
  type QuoteCell,
  type ScenarioKey,
} from '@indus/ops-core'
import { opsDb } from '@indus/ops-db'
import type { OpsUser } from '../lib/access-core'
import { loadCompare, type CompareLoad } from '../server/quotes/compare-load'

/**
 * Board 148 · Compare (S16-T02) as view data: scenario cards, the grid in the chosen view, the pick column, the FX
 * tag and the states the page owns (no quotes yet, FX stale). Supplier prices and landed costs are sourcing data,
 * shown to a Helper too; no margin is computed or shown on Compare. Two statements: the enquiry (one include) and
 * the Autopilot level.
 */
export const COMPARE_VIEWS = ['quoted', 'landed_aed', 'landed_quote', 'lead', 'coverage'] as const
export type CompareViewKey = (typeof COMPARE_VIEWS)[number]

export interface ChipView {
  label: string
  tone: 'ok' | 'warn' | 'bad' | 'acc' | 'n'
}

export type CellView =
  | {
      kind: 'quote'
      supplierId: string
      quoteLineId: string
      quoteId: string
      main: string
      sub: string
      lead: string | null
      chips: ChipView[]
      state: 'pick' | 'override' | 'none'
      landed: string | null
      blocked: boolean
      label: string
    }
  | { kind: 'word'; supplierId: string; text: string }

export interface PickView {
  /** "Assistant: " when a person's override differs from the Assistant's pick. */
  prefix: string | null
  supplier: string | null
  reason: string
  spread: string | null
  oneQuote: boolean
  /** The Assistant's suggestion a person can accept (none once a person picked). */
  accept: { quoteLineId: string } | null
}

export interface CompareRowView {
  lineId: string
  no: number
  description: string
  qty: string
  cells: CellView[]
  pick: PickView
}

export interface ScenarioCardView {
  key: ScenarioKey
  label: string
  total: string
  sub: string
  selected: boolean
}

export interface LessonCardView {
  id: string
  eyebrow: string
  text: string
  saved: string
  why: string
}

export interface CompareStateView {
  key: string
  tone: 'bad' | 'warn' | 'info'
  title: string
  body: string
  actions: { label: string; href?: string; keepV2?: { lineId: string } }[]
}

export interface CompareView {
  lessons: LessonCardView[]
  states: CompareStateView[]
  enquiryId: string
  ref: string
  view: CompareViewKey
  quotationCurrency: string
  suppliers: { id: string; header: string; tip: string }[]
  rows: CompareRowView[]
  scenarios: ScenarioCardView[]
  summary: string
  fx: { tag: string; stale: string | null } | null
  footnote: string
  noQuotes: boolean
  notLanded: number
  coverage: EnquiryCoverage
}

const SCENARIO_LABEL: Record<ScenarioKey, string> = {
  lowest_landed: 'Lowest landed',
  fewest_suppliers: 'Fewest suppliers',
  fastest: 'Fastest',
  assistant_pick: 'Assistant’s pick',
}

const CHIP: Record<CellChip, (dl: string) => ChipView> = {
  validity_short: () => ({ label: 'Validity short', tone: 'warn' }),
  late_vs_deadline: (dl) => ({ label: `Late vs ${dl}`, tone: 'bad' }),
  alternative: () => ({ label: 'Alternative', tone: 'warn' }),
  supplementary: () => ({ label: 'Supplementary', tone: 'n' }),
  stale: () => ({ label: 'Validity lapsed', tone: 'warn' }),
  supplier_revised: () => ({ label: 'Supplier revised', tone: 'acc' }),
  lesson: () => ({ label: 'Lesson', tone: 'n' }),
  blocked: () => ({ label: 'Blocked supplier', tone: 'bad' }),
  asked_no_change: () => ({ label: 'Asked · no change', tone: 'n' }),
}

const WORD = { not_asked: 'Not asked', regretted: 'Regretted', no_reply: 'No reply', awaiting: 'Awaiting', none: '—' }

const DAY = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' })
const day = (iso: string) => DAY.format(new Date(`${iso}T00:00:00Z`))

export const aed = (v: string, dp = 0) => `AED ${formatDecimal(v, dp).digits}`
export function money(ccy: string | null, v: string | null): string {
  if (!v) return '—'
  const whole = /^\d+(\.0+)?$/.test(v)
  return `${ccy ?? ''} ${formatDecimal(v, whole ? 0 : 2).digits}`.trim()
}

function cellMain(view: CompareViewKey, c: QuoteCell, quoting: string): { main: string; sub: string } {
  const where = [c.incoterm, c.incotermPlace].filter(Boolean).join(' ')
  const price = money(c.currency, c.supplierUnitPrice)
  const landed = c.landedUnitAed ? aed(c.landedUnitAed) : 'Not landed'
  if (view === 'quoted') return { main: price, sub: [c.landedUnitAed ? `${landed} landed` : landed, where].filter(Boolean).join(' · ') }
  if (view === 'landed_quote')
    return {
      main: c.landedUnitQuote ? money(quoting, c.landedUnitQuote).replace(/\.\d+$/, '') : landed,
      sub: [price, where].filter(Boolean).join(' · '),
    }
  if (view === 'lead')
    return { main: c.leadWeeks != null ? `${c.leadWeeks} wk` : 'Lead time not given', sub: [landed, where].filter(Boolean).join(' · ') }
  return { main: landed, sub: [price, where].filter(Boolean).join(' · ') }
}

/** The deterministic reason (T04's #18 replaces it when the Assistant has written one). */
function reasonFor(row: CompareRow, sid: string, names: Map<string, string>, dl: string | null): string {
  const c = row.cells[sid]
  if (!isQuoteCell(c)) return ''
  const others = Object.entries(row.cells)
    .filter(([s, x]) => s !== sid && isQuoteCell(x) && x.landedUnitAed)
    .map(([s, x]) => ({ s, c: x as QuoteCell }))
    .sort((a, b) => compare(a.c.landedUnitAed!, b.c.landedUnitAed!))
  if (!others.length) return 'only quote'
  const cheaper = others.find((o) => c.landedUnitAed && compare(o.c.landedUnitAed!, c.landedUnitAed) < 0)
  if (cheaper && !cheaper.c.meetsDeadline && dl)
    return `${names.get(cheaper.s)} cheaper but ${cheaper.c.leadWeeks} wk misses ${dl}`
  const parts: string[] = []
  if (!cheaper) parts.push(c.meetsDeadline && dl && c.leadWeeks != null ? `lowest landed, ${c.leadWeeks} wk meets ${dl}` : 'lowest landed')
  else parts.push(c.meetsDeadline && dl ? `meets ${dl}` : 'your choice')
  const next = others.find((o) => !cheaper || o.s !== cheaper.s)
  if (next && c.landedUnitAed && compare(next.c.landedUnitAed!, c.landedUnitAed) >= 0)
    parts.push(`${names.get(next.s)} ${dearerPct(next.c.landedUnitAed!, c.landedUnitAed)}% dearer`)
  return parts.join(' · ')
}

function fxTag(c: CompareLoad, now: Date): CompareView['fx'] {
  const locked = c.live.filter((q) => q.currency && q.currency !== 'AED' && q.fxRateToAed && q.fxLockedAt)
  if (!locked.length) return null
  const byCcy = new Map<string, string>()
  for (const q of locked) if (!byCcy.has(q.currency!)) byCcy.set(q.currency!, q.fxRateToAed!.toFixed(4))
  const dates = locked.map((q) => q.fxRateDate ?? q.fxLockedAt!).sort((a, b) => a.getTime() - b.getTime())
  const first = day(dates[0]!.toISOString().slice(0, 10))
  const last = day(dates.at(-1)!.toISOString().slice(0, 10))
  const ages = locked.map((q) => Math.floor((now.getTime() - q.fxLockedAt!.getTime()) / 3_600_000))
  const oldest = Math.max(...ages)
  const ccys = [...byCcy.keys()]
  const list = ccys.length > 1 ? `${ccys.slice(0, -1).join(', ')} and ${ccys.at(-1)}` : ccys[0]
  return {
    tag: `${[...byCcy].map(([k, v]) => `${k} ${v}`).join(' · ')} · locked ${first === last ? first : `${first}–${last}`} · CBUAE`,
    stale:
      oldest > c.staleness.fxStaleHours
        ? `Quotes in ${list}; rates locked ${Math.min(...ages)}–${oldest} h ago.`
        : null,
  }
}

export async function getCompare(
  ref: string,
  viewer: Pick<OpsUser, 'role'>,
  view: CompareViewKey,
  now = new Date()
): Promise<CompareView | null> {
  const [c, level, rec] = await Promise.all([
    loadCompare(ref, now),
    opsDb.autopilotSetting.findUnique({ where: { actionKey: 'recommend_sources' }, select: { level: true } }),
    // #18's latest picks and reasons (S16-T04); the code's own stand in until it has run.
    opsDb.assistantAction.findFirst({
      where: { actionKey: 'recommend_sources', enquiry: { ref }, state: { in: ['proposed', 'done'] } },
      orderBy: { createdAt: 'desc' },
      select: { output: true },
    }),
  ])
  if (!c) return null
  const recLines = new Map(
    (((rec?.output as { lines?: { lineId: string; supplierId: string; quoteLineId: string; reason: string }[] } | null)?.lines) ?? []).map((l) => [l.lineId, l])
  )
  void viewer
  const names = new Map(c.matrix.suppliers.map((s) => [s.id, s.name]))
  const dl = c.deadline ? day(c.deadline) : null
  const quoting = c.e.client?.clientProfile?.quotingCurrency ?? 'USD'
  const assistant = c.scenarios.find((s) => s.key === 'assistant_pick')!

  const rows: CompareRowView[] = c.matrix.rows.map((row) => {
    const cur = c.current.get(row.line.id)
    const r18 = recLines.get(row.line.id)
    const r18Live = r18 && isQuoteCell(row.cells[r18.supplierId]) && (row.cells[r18.supplierId] as QuoteCell).quoteLineId === r18.quoteLineId
    const suggested = r18Live ? r18.supplierId : (assistant.picks[row.line.id] ?? null)
    const cells: CellView[] = c.matrix.suppliers.map((s) => {
      const cell = row.cells[s.id]!
      if (!isQuoteCell(cell)) return { kind: 'word', supplierId: s.id, text: WORD[cell.word] }
      const m = cellMain(view, cell, quoting)
      const isCur = cur?.quoteLineId === cell.quoteLineId
      const state: 'pick' | 'override' | 'none' = !isCur ? 'none' : cur!.scenario === 'custom' && suggested !== s.id ? 'override' : 'pick'
      const chips = cell.chips.map((k) => CHIP[k](dl ?? 'the date'))
      if (state === 'override') chips.push({ label: 'Your pick', tone: 'acc' })
      return {
        kind: 'quote',
        supplierId: s.id,
        quoteLineId: cell.quoteLineId,
        quoteId: cell.quoteId,
        main: m.main,
        sub: m.sub,
        lead: view === 'lead' ? null : cell.leadWeeks != null ? `${cell.leadWeeks} wk` : null,
        chips,
        state,
        landed: cell.landedUnitAed,
        blocked: cell.chips.includes('blocked'),
        // The cell's visible text comes first in its name (WCAG 2.5.3); the action follows.
        label: `pick ${s.name} for line ${row.line.no}`,
      }
    })
    const pickSupplier = cur?.scenario === 'custom' ? suggested : (cur?.supplierId ?? suggested)
    const suggestedCell = suggested ? row.cells[suggested] : undefined
    const one = row.quoteCount === 1
    return {
      lineId: row.line.id,
      no: row.line.no,
      description: row.line.description,
      qty: formatDecimal(row.line.qty, 0).digits,
      cells,
      pick: {
        prefix: cur?.scenario === 'custom' && suggested && cur.supplierId !== suggested ? 'Assistant: ' : null,
        supplier: pickSupplier ? (names.get(pickSupplier) ?? null) : null,
        reason: pickSupplier
          ? cur && cur.scenario !== 'custom' && cur.scenario !== 'assistant_pick' && cur.reason
            ? cur.reason
            : r18Live && pickSupplier === r18.supplierId
              ? r18.reason
              : reasonFor(row, pickSupplier, names, dl)
          : row.quoteCount
            ? ''
            : 'no quote yet',
        spread: row.spreadPct ? `${row.spreadPct}% · ${row.quoteCount}` : null,
        oneQuote: one,
        accept:
          suggested && isQuoteCell(suggestedCell) && (!cur || cur.by === 'assistant')
            ? { quoteLineId: suggestedCell.quoteLineId }
            : null,
      },
    }
  })

  // The card the current picks follow (most common scenario among non-override picks).
  const counts = new Map<string, number>()
  for (const s of c.current.values()) if (s.scenario !== 'custom') counts.set(s.scenario, (counts.get(s.scenario) ?? 0) + 1)
  const selected = ([...counts].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null) as ScenarioKey | null
  const overrides = [...c.current.entries()].filter(([, s]) => s.scenario === 'custom')
  const noOf = new Map(c.e.lines.map((l) => [l.id, l.no]))

  const scenarios: ScenarioCardView[] = c.scenarios.map((s) => {
    const meet = s.linesMissingDeadline
      ? `${s.linesMissingDeadline} line${s.linesMissingDeadline === 1 ? '' : 's'} miss ${dl}`
      : `all meet ${dl}`
    const delta = s.key === 'lowest_landed' ? null : `${s.deltaPct.startsWith('-') ? '' : '+'}${s.deltaPct}%`
    const allBy =
      s.maxLeadWeeks != null ? day(new Date(Date.parse(`${c.today}T00:00:00Z`) + s.maxLeadWeeks * 7 * 86_400_000).toISOString().slice(0, 10)) : null
    const sub =
      s.key === 'fastest'
        ? [allBy ? `All by ${allBy}` : null, delta].filter(Boolean).join(' · ')
        : s.key === 'fewest_suppliers'
          ? [`${s.suppliers} suppliers`, delta].join(' · ')
          : [`${s.suppliers} suppliers`, dl ? meet : null, delta].filter(Boolean).join(' · ')
    return { key: s.key, label: SCENARIO_LABEL[s.key], total: aed(s.totalAed), sub, selected: s.key === selected }
  })

  const levelLabel = AUTOPILOT_LEVEL_WORD[level?.level ?? 'suggest']
  const summary = c.current.size
    ? `Picked: ${selected ? SCENARIO_LABEL[selected] : 'by hand'}${
        overrides.length
          ? ` + ${overrides.length} override${overrides.length === 1 ? '' : 's'} (${overrides.map(([l]) => `#${noOf.get(l)}`).join(', ')})`
          : ''
      } · Recommend sources: ${levelLabel}`
    : `Nothing picked yet · Recommend sources: ${levelLabel}`

  const anyQuote = c.matrix.rows.some((r) => r.quoteCount > 0)

  // Board 152: the lessons that apply here, with why they are shown.
  const savers = [...new Set(c.lessons.map((l) => l.savedById).filter((x): x is string => !!x))]
  const who = savers.length
    ? new Map((await opsDb.user.findMany({ where: { id: { in: savers } }, select: { id: true, initials: true } })).map((u) => [u.id, u.initials]))
    : new Map<string, string>()
  const lessons: LessonCardView[] = c.lessons.slice(0, 4).map((l) => ({
    id: l.id,
    eyebrow: `Lesson · ${l.scope === 'supplier' ? (l.company?.name ?? 'supplier') : (l.trade?.name ?? 'trade')}`,
    text: `“${l.text}”`,
    saved: `Saved ${DAY.format(l.createdAt)}${l.savedById && who.get(l.savedById) ? ` by ${who.get(l.savedById)}` : ''}`,
    why:
      l.scope === 'supplier'
        ? `Shown because ${l.company?.name ?? 'this supplier'} quoted on this enquiry${l.trade ? ` for ${l.trade.name}` : ''}.`
        : `Shown because lines here are ${l.trade?.name ?? 'in this trade'}.`,
  }))

  // Board 153: the states this page owns, most severe first (one banner, the rest behind "+n more").
  const states: CompareStateView[] = []
  const base = `/enquiries/${c.e.ref}`
  const blocked = c.matrix.rows.some((r) => Object.values(r.cells).some((x) => isQuoteCell(x) && x.chips.includes('blocked')))
  if (blocked)
    states.push({ key: 'blocked', tone: 'bad', title: 'A blocked supplier’s quotes are excluded.', body: 'Its cells are struck through and cannot be picked.', actions: [] })
  for (const [lineId, s] of c.current) {
    if (!s.superseded) continue
    const no = c.e.lines.find((l) => l.id === lineId)?.no
    states.push({
      key: `superseded-${lineId}`,
      tone: 'warn',
      title: `${names.get(s.supplierId) ?? 'The supplier'} sent a revised quote after you picked it (#${no}).`,
      body: 'Keep the revised quote or pick again on the grid.',
      actions: [{ label: 'Keep v2', keepV2: { lineId } }],
    })
  }
  const regrettedAll = c.matrix.rows.filter((r) => {
    if (r.quoteCount) return false
    const words = Object.values(r.cells).flatMap((x) => (x.kind === 'word' && x.word !== 'not_asked' ? [x.word] : []))
    return words.length > 0 && words.every((w) => w === 'regretted')
  })
  for (const r of regrettedAll)
    states.push({
      key: `regretted-${r.line.id}`,
      tone: 'warn',
      title: `Every supplier asked regretted #${r.line.no}.`,
      body: 'Find more suppliers, or choose a way out for the line.',
      actions: [
        { label: 'Ways out', href: `${base}/lines?line=${r.line.no}` },
        { label: 'Find suppliers', href: `${base}/suppliers?gap=all` },
      ],
    })
  const staleQuotes = new Set(
    c.matrix.rows.flatMap((r) => Object.values(r.cells).flatMap((x) => (isQuoteCell(x) && x.chips.includes('stale') ? [x.quoteId] : [])))
  ).size
  if (staleQuotes)
    states.push({
      key: 'stale',
      tone: 'warn',
      title: `${staleQuotes} quote${staleQuotes === 1 ? ' is' : 's are'} past ${staleQuotes === 1 ? 'its' : 'their'} validity.`,
      body: 'Ask the suppliers to extend before you quote on them.',
      actions: [{ label: 'Ask to extend', href: `${base}/compare/validity` }],
    })
  const freightDefaults = c.live.flatMap((q) =>
    q.lines.flatMap((l) => (l.landedCosts[0]?.warnings.includes('missing_freight_data') ? [l.id] : []))
  )
  if (freightDefaults.length) {
    const d = await opsDb.settingsEntry.findUnique({ where: { key: 'landed.defaults' }, select: { value: true } })
    const pct = String((d?.value as { freightPct?: number } | null)?.freightPct ?? 4)
    states.push({
      key: 'freight',
      tone: 'info',
      title: `Freight is a ${pct}% default on ${freightDefaults.length} line${freightDefaults.length === 1 ? '' : 's'}.`,
      body: 'Add a forwarder rate card and the landed costs are worked out from weight and mode.',
      actions: [{ label: 'Add a rate card', href: `${base}/compare?landed=${freightDefaults[0]}` }],
    })
  }
  const notLanded = c.matrix.rows.reduce(
    (n, r) => n + Object.values(r.cells).filter((x) => isQuoteCell(x) && !x.landedUnitAed).length,
    0
  )
  return {
    lessons,
    states,
    enquiryId: c.e.id,
    ref: c.e.ref,
    view,
    quotationCurrency: quoting,
    suppliers: c.matrix.suppliers.map((s) => {
      const asked = c.matrix.rows.filter((r) => { const x = r.cells[s.id]; return x && !(x.kind === 'word' && x.word === 'not_asked') }).length
      const quoted = c.matrix.rows.filter((r) => isQuoteCell(r.cells[s.id])).length
      const rec = c.e.rfqs.flatMap((r) => r.recipients).find((x) => x.supplierId === s.id && x.sentAt && x.repliedAt)
      const days = rec ? Math.max(0, Math.round((rec.repliedAt!.getTime() - rec.sentAt!.getTime()) / 86_400_000)) : null
      return {
        id: s.id,
        header: `${s.name}${s.currency ? ` · ${s.currency}` : ''}`,
        tip: `${quoted} of ${asked} lines quoted${days != null ? ` · responded in ${days} day${days === 1 ? '' : 's'}` : ''}`,
      }
    }),
    rows,
    scenarios,
    summary,
    fx: fxTag(c, now),
    footnote: `${rows.length} line${rows.length === 1 ? '' : 's'} · landed unit cost${c.e.deliveryPoint ? ` to ${c.e.deliveryPoint}` : ''} in AED · green = current pick · blue outline = your override`,
    noQuotes: !anyQuote,
    notLanded,
    coverage: enquiryCoverage(c.matrix, new Set(c.current.keys())),
  }
}

// ── Board 149 · landed cost breakdown (S16-T03) ─────────────────────────────────────────────────────────────────

export interface LandedRowView {
  kind: string
  label: string
  amount: string
  source: string
  basis: 'data' | 'default_pct' | 'override' | 'price'
  tag: string | null
  /** The component's kind for the override form; null for the price rows. */
  editable: string | null
}

export interface LandedBreakdownView {
  landedCostId: string
  enquiryLineId: string
  eyebrow: string
  title: string
  rows: LandedRowView[]
  total: string
  fallbackText: string
  example: { label: string; value: string; note: string } | null
  needsRateCard: boolean
  needsHsCode: boolean
  hsCode: string | null
  deliveryPoint: string | null
  forwarders: { id: string; name: string }[]
  warnings: string[]
}

const KIND_LABEL: Record<string, string> = {
  freight: 'Freight',
  insurance: 'Insurance',
  duty: 'Duty',
  bank_charges: 'Bank charges',
  inspection: 'Inspection',
  packing: 'Packing',
  other: 'Other',
}

const trimNum = (v: string) => (v.includes('.') ? v.replace(/0+$/, '').replace(/\.$/, '') : v)

export async function getLandedBreakdown(ref: string, quoteLineId: string): Promise<LandedBreakdownView | null> {
  const [row, defaults] = await Promise.all([
    opsDb.landedCost.findFirst({
      where: { supplierQuoteLineId: quoteLineId, isCurrent: true, enquiryLine: { enquiry: { ref } } },
      select: {
        id: true,
        enquiryLineId: true,
        supplierUnitPrice: true,
        supplierCurrency: true,
        fxRateToAed: true,
        fxRateDate: true,
        convertedUnitAed: true,
        landedUnitAed: true,
        hsCode: true,
        deliveryPoint: true,
        warnings: true,
        enquiryLine: { select: { no: true, description: true } },
        supplierQuoteLine: {
          select: {
            quote: {
              select: {
                supplierRef: true,
                incoterm: true,
                incotermPlace: true,
                supplier: { select: { name: true } },
              },
            },
          },
        },
        components: {
          orderBy: { id: 'asc' },
          select: { kind: true, basis: true, amountAed: true, sourceText: true, overrideReason: true },
        },
      },
    }),
    opsDb.settingsEntry.findUnique({ where: { key: 'landed.defaults' }, select: { value: true } }),
  ])
  if (!row) return null
  const q = row.supplierQuoteLine.quote
  const needsRateCard = row.components.some((c) => c.kind === 'freight' && c.basis === 'default_pct')
  const forwarders = needsRateCard
    ? await opsDb.company.findMany({
        where: { isSupplier: true, archivedAt: null },
        orderBy: { name: 'asc' },
        take: 200,
        select: { id: true, name: true },
      })
    : []
  const d = (defaults?.value ?? {}) as Record<string, number>
  const pct = (k: string, fb: string) => trimNum(String(d[k] ?? fb))
  const fx = trimNum(row.fxRateToAed.toFixed(4))
  const fxDay = row.fxRateDate ? DAY.format(row.fxRateDate) : null
  const rows: LandedRowView[] = [
    {
      kind: 'price',
      label: 'Supplier price',
      amount: money(row.supplierCurrency, row.supplierUnitPrice.toFixed(2)),
      source: [q.supplierRef, [q.incoterm, q.incotermPlace].filter(Boolean).join(' ')].filter(Boolean).join(' · '),
      basis: 'price',
      tag: null,
      editable: null,
    },
    {
      kind: 'converted',
      label: 'Converted',
      amount: aed(row.convertedUnitAed.toFixed(2)),
      source:
        row.supplierCurrency === 'AED'
          ? 'No conversion'
          : `${row.supplierCurrency} ${fx}${fxDay ? `, locked ${fxDay}` : ''} · CBUAE`,
      basis: 'price',
      tag: null,
      editable: null,
    },
    ...row.components.map((c): LandedRowView => {
      const label =
        c.kind === 'freight' && row.deliveryPoint && q.incotermPlace
          ? `Freight ${q.incotermPlace} → ${row.deliveryPoint}`
          : (KIND_LABEL[c.kind] ?? c.kind)
      return {
        kind: c.kind,
        label,
        amount: aed(c.amountAed.toFixed(2)),
        source: c.basis === 'override' ? (c.overrideReason ?? '') : (c.sourceText ?? ''),
        basis: c.basis,
        tag:
          c.basis === 'default_pct'
            ? 'Default %'
            : c.basis === 'override'
              ? (c.sourceText ?? 'Override').replace(/ · [^·]*$/, '')
              : null,
        editable: c.kind,
      }
    }),
  ]
  const fb = row.components.find((c) => c.basis === 'default_pct')
  return {
    landedCostId: row.id,
    enquiryLineId: row.enquiryLineId,
    eyebrow: `#${row.enquiryLine.no} ${row.enquiryLine.description} · ${q.supplier.name} · per unit`,
    title: `Landed ${aed(row.landedUnitAed.toFixed(2))}`,
    rows,
    total: aed(row.landedUnitAed.toFixed(2)),
    fallbackText: `Freight ${pct('freightPct', '4')}%, insurance ${pct('insurancePct', '0.5')}%, duty ${pct('dutyPct', '5')}%, bank ${pct('bankPct', '1')}% of converted price, each labelled “Default %” in this list.`,
    example: fb
      ? {
          label: `Example · ${(KIND_LABEL[fb.kind] ?? fb.kind).toLowerCase()}`,
          value: fb.sourceText ?? 'Default',
          note:
            fb.kind === 'freight'
              ? `Used here: no rate card${row.deliveryPoint ? ` to ${row.deliveryPoint}` : ''} on file`
              : fb.kind === 'duty'
                ? 'Used here: no HS code on the line'
                : 'Used here: no data on file',
        }
      : null,
    needsRateCard,
    needsHsCode: row.components.some((c) => c.kind === 'duty' && c.basis === 'default_pct'),
    hsCode: row.hsCode,
    deliveryPoint: row.deliveryPoint,
    forwarders,
    warnings: row.warnings,
  }
}

// ── Board 151 · coverage and confidence (S16-T03) ───────────────────────────────────────────────────────────────

export interface CoverageView {
  lines: number
  twoPlus: number
  one: number
  none: number
  /** Whole percents for the bar: 2+ · 1 · none. */
  bar: { ok: number; warn: number; bad: number }
  lowConfidence: { lineId: string; text: string; sub: string }[]
  pastReplyBy: { lineId: string; text: string; sub: string }[]
  marketMoved: { lineId: string; text: string; sub: string; accepted: boolean }[]
}

export async function getCoverage(c: CompareView, ref: string): Promise<CoverageView> {
  const load = await loadCompare(ref)
  if (!load) throw new Error('enquiry vanished')
  const names = new Map(load.matrix.suppliers.map((s) => [s.id, s.name]))
  const cov = c.coverage
  const pct = (n: number) => (cov.lines ? Math.round((n / cov.lines) * 100) : 0)
  const lowConfidence = load.matrix.rows
    .filter((r) => r.quoteCount === 1)
    .map((r) => {
      const s = Object.entries(r.cells).find(([, x]) => isQuoteCell(x))?.[0]
      return { lineId: r.line.id, text: `#${r.line.no} ${r.line.description} · ${s ? names.get(s) : ''} only`, sub: 'Ask more suppliers?' }
    })
  const silent = new Map<string, string[]>()
  for (const r of load.matrix.rows) {
    if (r.quoteCount) continue
    const who = Object.entries(r.cells)
      .filter(([, x]) => x.kind === 'word' && x.word === 'no_reply')
      .map(([s]) => names.get(s) ?? '')
    if (who.length) silent.set(r.line.id, who)
  }
  const rb = load.e.rfqs.map((x) => x.replyBy).filter((d): d is Date => !!d).sort((a, b) => a.getTime() - b.getTime())[0]
  const replyBy = rb ? DAY.format(rb) : null
  const pastReplyBy = [...silent.entries()].map(([lineId, who]) => {
    const r = load.matrix.rows.find((x) => x.line.id === lineId)!
    const list = who.length > 1 ? `${who.slice(0, -1).join(', ')} and ${who.at(-1)}` : who[0]
    return { lineId, text: `#${r.line.no} ${r.line.description}`, sub: `${replyBy ? `Reply-by ${replyBy} · ` : ''}${list} silent` }
  })
  // Market moved: today's lowest landed against the landed cost when we last won the same part.
  const lowest = new Map(
    load.matrix.rows.flatMap((r) => {
      const best = r.cheapest ? r.cells[r.cheapest] : undefined
      return isQuoteCell(best) && best.landedUnitAed ? [[r.line.id, best.landedUnitAed] as const] : []
    })
  )
  const lines = await opsDb.enquiryLine.findMany({
    where: { id: { in: [...lowest.keys()] }, partId: { not: null } },
    select: { id: true, no: true, description: true, partId: true, marketAcceptedAt: true },
  })
  const won = lines.length
    ? await opsDb.quotationLine.findMany({
        where: {
          enquiryLine: { partId: { in: lines.map((l) => l.partId!) }, enquiryId: { not: load.e.id } },
          quotation: { status: 'won' },
          costUnitAed: { not: null },
        },
        orderBy: { quotation: { wonAt: 'desc' } },
        select: {
          costUnitAed: true,
          enquiryLine: { select: { partId: true } },
          quotation: { select: { wonAt: true, enquiry: { select: { ref: true } } } },
        },
      })
    : []
  const MON = new Intl.DateTimeFormat('en-GB', { month: 'short', timeZone: 'UTC' })
  const marketMoved = lines.flatMap((l) => {
    const last = won.find((w) => w.enquiryLine?.partId === l.partId)
    const now = lowest.get(l.id)
    const was = last?.costUnitAed?.toFixed(4)
    if (!last || !was || !now || compare(now, was) <= 0) return []
    const up = dearerPct(now, was)
    return [
      {
        lineId: l.id,
        text: `#${l.no} ${l.description}`,
        sub: `Last won at ${aed(was)} (${last.quotation.wonAt ? MON.format(last.quotation.wonAt) : ''}${last.quotation.enquiry ? `, ${last.quotation.enquiry.ref}` : ''}); now lowest ${aed(now)} · +${up}%`,
        accepted: !!l.marketAcceptedAt,
      },
    ]
  })
  return {
    lines: cov.lines,
    twoPlus: cov.twoPlus,
    one: cov.one,
    none: cov.none,
    bar: { ok: pct(cov.twoPlus), warn: pct(cov.one), bad: Math.max(0, 100 - pct(cov.twoPlus) - pct(cov.one)) },
    lowConfidence,
    pastReplyBy,
    marketMoved,
  }
}

// ── "Ask for better price" (S16-T06) ───────────────────────────────────────────────────────────────────────────────

export interface PriceAskView {
  quoteId: string
  supplier: string
  lines: { id: string; no: number; text: string; landed: string | null }[]
  canAsk: boolean
  why: string | null
}

export async function getPriceAsk(ref: string, quoteId: string): Promise<PriceAskView | null> {
  const q = await opsDb.supplierQuote.findFirst({
    where: { id: quoteId, enquiry: { ref } },
    select: {
      id: true,
      status: true,
      currency: true,
      priceAskOutcome: true,
      supplier: { select: { name: true } },
      sources: { where: { messageId: { not: null } }, select: { id: true }, take: 1 },
      lines: {
        where: { enquiryLineId: { not: null }, unitPrice: { not: null } },
        select: {
          id: true,
          supplierItemNo: true,
          offeredPartNo: true,
          unitPrice: true,
          enquiryLine: { select: { no: true, description: true } },
          landedCosts: { where: { isCurrent: true }, select: { landedUnitAed: true } },
        },
      },
    },
  })
  if (!q) return null
  const why =
    q.status !== 'confirmed'
      ? 'Confirm the quote first.'
      : !q.sources.length
        ? 'This quote came by hand: there is no supplier thread to ask in.'
        : q.priceAskOutcome === 'pending'
          ? 'Already asked; waiting for the supplier.'
          : null
  return {
    quoteId: q.id,
    supplier: q.supplier.name,
    lines: q.lines
      .sort((a, b) => (a.enquiryLine?.no ?? 0) - (b.enquiryLine?.no ?? 0))
      .map((l) => ({
        id: l.id,
        no: l.enquiryLine?.no ?? 0,
        text: `#${l.enquiryLine?.no} ${l.supplierItemNo ?? l.offeredPartNo ?? l.enquiryLine?.description ?? ''} · ${money(q.currency, l.unitPrice!.toFixed(2))}`,
        landed: l.landedCosts[0] ? aed(l.landedCosts[0].landedUnitAed.toFixed(2)) : null,
      })),
    canAsk: !why,
    why,
  }
}
