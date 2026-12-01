import 'server-only'
import {
  AUTOPILOT_LEVEL_WORD,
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

export interface CompareView {
  enquiryId: string
  ref: string
  view: CompareViewKey
  quotationCurrency: string
  suppliers: { id: string; header: string }[]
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
    .sort((a, b) => Number(a.c.landedUnitAed) - Number(b.c.landedUnitAed))
  if (!others.length) return 'only quote'
  const cheaper = others.find((o) => c.landedUnitAed && Number(o.c.landedUnitAed) < Number(c.landedUnitAed))
  if (cheaper && !cheaper.c.meetsDeadline && dl)
    return `${names.get(cheaper.s)} cheaper but ${cheaper.c.leadWeeks} wk misses ${dl}`
  const parts: string[] = []
  if (!cheaper) parts.push(c.meetsDeadline && dl && c.leadWeeks != null ? `lowest landed, ${c.leadWeeks} wk meets ${dl}` : 'lowest landed')
  else parts.push(c.meetsDeadline && dl ? `meets ${dl}` : 'your choice')
  const next = others.find((o) => !cheaper || o.s !== cheaper.s)
  if (next && c.landedUnitAed && Number(next.c.landedUnitAed) >= Number(c.landedUnitAed))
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
  const [c, level] = await Promise.all([
    loadCompare(ref, now),
    opsDb.autopilotSetting.findUnique({ where: { actionKey: 'recommend_sources' }, select: { level: true } }),
  ])
  if (!c) return null
  void viewer
  const names = new Map(c.matrix.suppliers.map((s) => [s.id, s.name]))
  const dl = c.deadline ? day(c.deadline) : null
  const quoting = c.e.client?.clientProfile?.quotingCurrency ?? 'USD'
  const assistant = c.scenarios.find((s) => s.key === 'assistant_pick')!

  const rows: CompareRowView[] = c.matrix.rows.map((row) => {
    const cur = c.current.get(row.line.id)
    const suggested = assistant.picks[row.line.id] ?? null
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
  const notLanded = c.matrix.rows.reduce(
    (n, r) => n + Object.values(r.cells).filter((x) => isQuoteCell(x) && !x.landedUnitAed).length,
    0
  )
  return {
    enquiryId: c.e.id,
    ref: c.e.ref,
    view,
    quotationCurrency: quoting,
    suppliers: c.matrix.suppliers.map((s) => ({ id: s.id, header: `${s.name}${s.currency ? ` · ${s.currency}` : ''}` })),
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
