import 'server-only'
import {
  compare,
  fillReason,
  formatDecimal,
  pctLabel,
  reasonProblem,
  type GuardCheck,
} from '@indus/ops-core'
import { opsDb } from '@indus/ops-db'
import { priceCardModeOf, supersedeOlderPriceCards } from '../../pricing/cards'
import type { StoredGuard } from '../../pricing/guard'
import { repriceLineIn } from '../../pricing/reprice-line'
import { getSettingIn, getSettings } from '../../settings/get'
import {
  PROMPT_VERSION,
  priceRationaleSchema,
  priceRationaleUser,
  SYSTEM_PARTS,
  type PriceRationaleOut,
} from '../prompts/price-quotation.v1'
import { registerAction } from '../registry'
import type { ActionDefinition, Check, ProposalDraft, ProposalOption } from '../types'
import { writeTracked } from '../write-tracked'
import {
  judgementEffect,
  judgementGather,
  judgementOptions,
  judgementOut,
  type JudgementIn,
  type JudgementOut,
} from './price-quotation-judgement'
import { fxEffect, fxGather, fxOptions, fxOut, type FxIn, type FxOut } from './price-quotation-fx'

/**
 * `price_quotation` (#19, S17-T02/T06/T07; boards 154, 155, 107, 161; Draft and ask, below the floor always asks,
 * only the Owner decides). One action, one Review family, four cards, chosen by the request's sourceVersion:
 *
 *   price:<version>       the priced quotation: one paragraph and one reason per line (Sonnet, placeholders only);
 *                         when lines sit below the floor, ONE card for the whole quotation whose options are the
 *                         reason, recorded once on every such line, or "Keep the floor" (161)
 *   guard:<hash>          the price guard (155): each check clear or a warning; "Approve with warnings" is logged on
 *                         the quotation; "Lower line n to x (margin m%)" reprices it
 *   fx:<rateDate>         FX moved more than the reprice threshold since the quotation was priced (161)
 *   judge:<kind>:<line>@  a judgement call with computed options (107)
 *
 * Every figure is computed by code (ADR-08). A newer card of the same mode on the same quotation supersedes the
 * open one. Cards carry margins: a Helper without "can see margins" never sees them (Review filters them out).
 */
export type PriceMode = 'price' | 'guard' | 'fx' | 'judge'

export interface PriceLineIn {
  no: number
  enquiryLineId: string
  description: string
  basis: string
  flags: string[]
  figures: Record<string, string>
  rate: string
  marginPct: string
  belowFloor: boolean
}

export interface PriceIn {
  mode: 'price'
  quotationId: string
  version: number
  enquiryRef: string
  number: string | null
  currency: string
  floorPct: number
  lines: PriceLineIn[]
  qFigures: Record<string, string>
}

export interface GuardIn {
  mode: 'guard'
  quotationId: string
  version: number
  enquiryRef: string
  number: string | null
  currency: string
  guard: StoredGuard
}

export type PriceActionIn = PriceIn | GuardIn | FxIn | JudgementIn

export type PriceActionOut =
  | {
      mode: 'price'
      paragraph: string
      reasons: { no: number; enquiryLineId: string; text: string; source: 'model' | 'code' }[]
      belowFloor: { no: number; enquiryLineId: string; marginPct: string; rate: string }[]
      fallback: number
    }
  | { mode: 'guard' }
  | FxOut
  | JudgementOut

export const FLOOR_REASONS: readonly ProposalOption[] = [
  {
    key: 'maker_offer',
    label: 'The client has a lower offer from the maker',
    consequence: 'Recorded once as the floor exception on these lines',
  },
  {
    key: 'strategic',
    label: 'Strategic client or a first order',
    consequence: 'Recorded once as the floor exception on these lines',
  },
  {
    key: 'competition',
    label: 'Matching a competitor’s price',
    consequence: 'Recorded once as the floor exception on these lines',
  },
  {
    key: 'keep_floor',
    label: 'Keep the floor',
    consequence: 'These lines are repriced to the floor margin',
  },
]

const modeOf = priceCardModeOf
const money = (v: string) => formatDecimal(v, 2).digits
const pct = (v: string) => `${pctLabel(v)}%`

function codeReason(l: PriceLineIn): string {
  if (l.belowFloor) return 'below the {{floor}} floor: needs your decision'
  switch (l.basis) {
    case 'client_category_band':
      return '{{avg:N}} average over {{quotes:N}} quotes for this client, won {{won:N}}'.replaceAll(
        'N',
        String(l.no)
      )
    case 'category_band':
      return '{{avg:N}} average over {{quotes:N}} quotes in this category, won {{won:N}}'.replaceAll(
        'N',
        String(l.no)
      )
    case 'person':
      return 'margin set by you'
    case 'slider':
      return 'the quotation’s margin'
    case 'category_default':
      return 'the category’s default margin'
    default:
      return 'the default margin: no comparable history yet'
  }
}

async function gatherPrice(
  quotationId: string
): Promise<{ input: PriceIn; versions: Record<string, number> }> {
  const [defaults] = await getSettings(['pricing.defaults'] as const)
  const q = await opsDb.quotation.findUniqueOrThrow({
    where: { id: quotationId },
    select: {
      id: true,
      version: true,
      number: true,
      currency: true,
      marginPct: true,
      enquiry: { select: { ref: true } },
      lines: {
        where: { status: 'priced' },
        orderBy: { position: 'asc' },
        select: {
          lineNo: true,
          enquiryLineId: true,
          description: true,
          rate: true,
          marginPct: true,
          marginManual: true,
          marginReason: true,
          floorException: true,
          suggestionEvidence: true,
          lastPriceToClient: true,
        },
      },
    },
  })
  const floor = String(defaults.floorPct)
  const lines: PriceLineIn[] = q.lines.map((l) => {
    const ev = (l.suggestionEvidence ?? {}) as {
      basis?: string
      quotes?: number
      won?: number
      avgPct?: string | null
      flags?: string[]
    }
    const last = l.lastPriceToClient as { unitPrice?: string; currency?: string } | null
    const m = l.marginPct!.toDecimalPlaces(4).toString()
    const below = compare(m, floor) < 0 && !l.floorException
    const n = l.lineNo
    return {
      no: n,
      enquiryLineId: l.enquiryLineId!,
      description: l.description,
      basis: l.marginManual
        ? 'person'
        : l.marginReason === 'global margin'
          ? 'slider'
          : (ev.basis ?? 'global_default'),
      flags: [...(ev.flags ?? []), ...(below ? ['below_floor'] : [])].filter(
        (f, i, a) => a.indexOf(f) === i
      ),
      figures: {
        [`margin:${n}`]: pct(m),
        [`rate:${n}`]: `${q.currency} ${money(l.rate!.toString())}`,
        ...(ev.avgPct ? { [`avg:${n}`]: `${pctLabel(ev.avgPct)}%` } : {}),
        ...(ev.quotes ? { [`quotes:${n}`]: String(ev.quotes) } : {}),
        ...(ev.quotes ? { [`won:${n}`]: String(ev.won ?? 0) } : {}),
        ...(last?.unitPrice ? { [`last:${n}`]: `${last.currency} ${money(last.unitPrice)}` } : {}),
      },
      rate: l.rate!.toDecimalPlaces(4).toString(),
      marginPct: m,
      belowFloor: below,
    }
  })
  return {
    input: {
      mode: 'price',
      quotationId: q.id,
      version: q.version,
      enquiryRef: q.enquiry.ref,
      number: q.number,
      currency: q.currency,
      floorPct: defaults.floorPct,
      lines,
      qFigures: {
        floor: `${defaults.floorPct}%`,
        lines: String(lines.length),
        below: String(lines.filter((l) => l.belowFloor).length),
        ...(q.marginPct ? { qmargin: pct(q.marginPct.toDecimalPlaces(4).toString()) } : {}),
      },
    },
    versions: { quotation: q.version },
  }
}

async function gatherGuard(
  quotationId: string
): Promise<{ input: GuardIn; versions: Record<string, string | number> }> {
  const q = await opsDb.quotation.findUniqueOrThrow({
    where: { id: quotationId },
    select: {
      id: true,
      version: true,
      number: true,
      currency: true,
      priceGuard: true,
      enquiry: { select: { ref: true } },
    },
  })
  const guard = q.priceGuard as unknown as StoredGuard | null
  if (!guard) throw new Error('The price guard has not run on this quotation')
  return {
    input: {
      mode: 'guard',
      quotationId: q.id,
      version: q.version,
      enquiryRef: q.enquiry.ref,
      number: q.number,
      currency: q.currency,
      guard,
    },
    versions: { quotation: q.version, guard: guard.hash },
  }
}

function decidePrice(
  input: PriceIn,
  model: PriceRationaleOut | null
): {
  reasons: Extract<PriceActionOut, { mode: 'price' }>['reasons']
  paragraph: string
  problems: string[]
} {
  const problems: string[] = []
  const qKeys = new Set(Object.keys(input.qFigures))
  const reasons = input.lines.map((l) => {
    const m = model?.lines.find((x) => x.lineNo === l.no)
    const allowed = new Set([...Object.keys(l.figures), ...qKeys])
    const problem = m ? reasonProblem(m.reason, allowed, 120) : model ? 'no answer' : null
    if (m && problem) problems.push(`line ${l.no}: the reason ${problem}`)
    const use = m && !problem
    const template = use ? m!.reason : codeReason(l)
    return {
      no: l.no,
      enquiryLineId: l.enquiryLineId,
      text: fillReason(template, { ...l.figures, ...input.qFigures }, new Map()),
      source: (use ? 'model' : 'code') as 'model' | 'code',
    }
  })
  const pProblem = model ? reasonProblem(model.paragraph, qKeys, 300) : 'none'
  if (model && pProblem) problems.push(`the paragraph ${pProblem}`)
  const below = Number(input.qFigures.below)
  const paragraph =
    model && !pProblem
      ? fillReason(model.paragraph, input.qFigures, new Map())
      : below
        ? `Priced every line from your history; ${below} line${below === 1 ? ' sits' : 's sit'} under the ${input.qFigures.floor} floor and need${below === 1 ? 's' : ''} your decision.`
        : 'Priced every line from your history.'
  return { reasons, paragraph, problems }
}

const definition: ActionDefinition<PriceActionIn, PriceActionOut> = {
  key: 'price_quotation',
  group: 'quotes',
  aiPurpose: 'price',
  external: false,
  concurrencyGroup: 'pricing',
  surface: 'review',
  ownerOnly: true,
  alwaysAsk: {
    guardrail: 'fixed_client_prices',
    reason: 'Client prices and the margin floor are yours to decide',
  },

  estimate: (i) =>
    i.mode === 'price'
      ? { chars: 1_500 + i.lines.length * 200, maxTokens: 250 + i.lines.length * 60 }
      : { chars: 0, maxTokens: 0 },

  async gather({ request }) {
    const mode = modeOf(request.sourceVersion)
    if (mode === 'guard') return gatherGuard(request.subjectId)
    if (mode === 'fx') return fxGather(request)
    if (mode === 'judge') return judgementGather(request)
    return gatherPrice(request.subjectId)
  },

  async propose(input, ai) {
    const done = (
      out: PriceActionOut,
      cost = '0.000000',
      ids: string[] = [],
      model: string | null = null
    ) => ({
      ok: true as const,
      out,
      costUsd: cost,
      model,
      promptVersion: model ? PROMPT_VERSION : null,
      callIds: ids,
    })
    if (input.mode === 'judge') return done(judgementOut(input))
    if (input.mode === 'fx') return done(fxOut(input))
    if (input.mode !== 'price') return done({ mode: input.mode })
    const belowFloor = input.lines
      .filter((l) => l.belowFloor)
      .map((l) => ({
        no: l.no,
        enquiryLineId: l.enquiryLineId,
        marginPct: l.marginPct,
        rate: l.rate,
      }))
    const finish = (
      model: PriceRationaleOut | null,
      cost?: string,
      ids?: string[],
      m?: string | null
    ) => {
      const d = decidePrice(input, model)
      return done(
        {
          mode: 'price',
          paragraph: d.paragraph,
          reasons: d.reasons,
          belowFloor,
          fallback: d.reasons.filter((r) => r.source === 'code').length,
        },
        cost,
        ids,
        m ?? null
      )
    }
    if (!input.lines.length) return finish(null)
    const ask = (problems?: string[]) =>
      ai.call({
        route: 'draft',
        effort: 'low',
        purpose: 'price',
        system: SYSTEM_PARTS,
        user: priceRationaleUser({
          lines: input.lines.map((l) => ({
            no: l.no,
            basis: l.basis,
            flags: l.flags,
            figures: Object.keys(l.figures),
          })),
          quotationFigures: Object.keys(input.qFigures),
          ...(problems ? { problems } : {}),
        }),
        zod: priceRationaleSchema,
        maxTokens: 250 + input.lines.length * 60,
        promptVersion: PROMPT_VERSION,
      })
    const first = await ask()
    if (!first.ok) return finish(null, first.costUsd, first.callIds)
    const check = decidePrice(input, first.value)
    if (!check.problems.length)
      return finish(first.value, first.costUsd, first.callIds, first.model)
    const second = await ask(check.problems)
    const cost = (Number(first.costUsd) + Number(second.costUsd)).toFixed(6)
    const ids = [...first.callIds, ...second.callIds]
    return second.ok
      ? finish(second.value, cost, ids, second.model)
      : finish(first.value, cost, ids, first.model)
  },

  async verify(out, input) {
    if (input.mode === 'guard') {
      const checks: Check[] = input.guard.checks.map((c: GuardCheck) => ({
        label: c.text,
        status: c.mark === 'ok' ? ('pass' as const) : ('warn' as const),
        ...(c.evidence.length ? { detail: c.evidence.join(' · ') } : {}),
      }))
      return { out, checks, confidence: 'sure' as const }
    }
    if (input.mode === 'fx') return { out, checks: [], confidence: 'sure' as const }
    if (input.mode === 'judge') return { out, checks: input.checks, confidence: input.confidence }
    const o = out as Extract<PriceActionOut, { mode: 'price' }>
    return {
      out,
      checks: [
        { label: 'Prices, margins and rounding computed by code', status: 'pass' },
        o.belowFloor.length
          ? {
              label: `Below the ${input.floorPct}% floor: line${o.belowFloor.length === 1 ? '' : 's'} ${o.belowFloor.map((b) => b.no).join(', ')}`,
              status: 'warn',
              detail: 'Your decision is recorded once for the whole quotation',
            }
          : { label: `Every line at or above the ${input.floorPct}% floor`, status: 'pass' },
        o.fallback
          ? {
              label: 'Reasons written by the Assistant',
              status: 'warn',
              detail: `${o.fallback} reason${o.fallback === 1 ? '' : 's'} written by code instead`,
            }
          : { label: 'Reasons written by the Assistant', status: 'pass' },
      ],
      confidence: 'sure',
    }
  },

  toProposal(v, input): ProposalDraft {
    const shown = input.number ?? 'INDUS/Q · next free'
    if (input.mode === 'guard') {
      const g = input.guard
      const options: ProposalOption[] = [
        {
          key: 'approve_with_warnings',
          label: 'Approve with warnings',
          consequence: 'Logged on the quotation; the send card shows them. Nothing is sent.',
        },
        ...(g.lower
          ? [
              {
                key: 'lower_line',
                label: `Lower line ${g.lower.lineNo} to ${money(g.lower.rate)} (margin ${pct(g.lower.marginPct)})`,
                consequence: 'Repriced now; the guard runs again',
              },
            ]
          : []),
      ]
      return {
        headline: `Price guard · ${shown} · ${g.warnings} warning${g.warnings === 1 ? '' : 's'}`,
        reasons: [
          { text: 'Warnings never block the quotation; you approve with them visible.' },
          ...(g.checks.some((c) => c.key === 'supplier_validity' && c.mark === 'warn')
            ? [
                {
                  text: `Supplier prices lapse before ours: ask for an extension on Validity and FX (/enquiries/${input.enquiryRef}/compare/validity).`,
                },
              ]
            : []),
        ],
        preview: { mode: 'guard', quotationId: input.quotationId, warnings: g.warnings },
        checks: v.checks,
        confidence: v.confidence,
        options,
        onApproveText: 'Records your decision on the quotation; nothing reaches the client.',
      }
    }
    if (input.mode === 'fx') return fxOptions(v, input)
    if (input.mode === 'judge') return judgementOptions(v, input)
    const o = v.out as Extract<PriceActionOut, { mode: 'price' }>
    const below = o.belowFloor
    const n = input.lines.length
    return {
      headline: below.length
        ? below.length === 1
          ? `Quote line ${below[0]!.no} at ${pct(below[0]!.marginPct)} (floor ${input.floorPct}%)`
          : `${below.length} lines below the ${input.floorPct}% floor on ${shown}`
        : `Price ${shown}: ${n} line${n === 1 ? '' : 's'}${input.qFigures.qmargin ? `, margin ${input.qFigures.qmargin}` : ''}`,
      reasons: [
        { text: o.paragraph },
        ...o.reasons
          .filter((r) => below.length === 0 || below.some((b) => b.no === r.no))
          .slice(0, 12)
          .map((r) => ({ text: `Line ${r.no}: ${r.text}` })),
      ],
      preview: {
        mode: 'price',
        quotationId: input.quotationId,
        lines: o.reasons.map((r) => `#${r.no} · ${r.text}`).join('\n'),
      },
      checks: v.checks,
      confidence: v.confidence,
      ...(below.length ? { options: [...FLOOR_REASONS] } : {}),
      onApproveText: below.length
        ? 'Records your reason once on every line below the floor (or reprices them to the floor). Nothing reaches the client.'
        : 'Keeps these prices and reasons on the draft. Nothing reaches the client.',
    }
  },

  async onProposed(tx, _v, ctx) {
    // A newer card of the same mode on the same quotation replaces the open one.
    await supersedeOlderPriceCards(
      tx,
      ctx.request.subjectId,
      modeOf(ctx.request.sourceVersion),
      ctx.actionId
    )
    return { note: 'Waiting for the Owner' }
  },

  async effect(tx, v, ctx) {
    const input = ctx.request
    const by = ctx.decidedById
    if (!by) throw new Error('Only a person decides pricing')
    const actor = { kind: 'user' as const, id: by }
    const mode = modeOf(input.sourceVersion)
    if (mode === 'fx') return fxEffect(tx, v, ctx)
    if (mode === 'judge') return judgementEffect(tx, v, ctx)
    if (mode === 'guard') {
      const stored = await tx.quotation.findUniqueOrThrow({
        where: { id: input.subjectId },
        select: { priceGuard: true },
      })
      const guard = stored.priceGuard as unknown as StoredGuard
      if (ctx.chosenOption === 'lower_line' && guard.lower) {
        const l = guard.lower
        await repriceLineIn(tx, {
          quotationId: input.subjectId,
          enquiryLineId: l.enquiryLineId,
          rate: l.rate,
          actor,
          actionId: ctx.actionId,
          note: `Lowered to its price history (price guard)`,
        })
        return { note: `Line ${l.lineNo} lowered to ${money(l.rate)}`, undoable: false }
      }
      const q = await tx.quotation.findUniqueOrThrow({
        where: { id: input.subjectId },
        select: { approvedWithWarnings: true, enquiryId: true },
      })
      await writeTracked(
        tx,
        {
          actor,
          actionId: ctx.actionId,
          enquiryId: q.enquiryId,
          subjectType: 'quotation',
          subjectId: input.subjectId,
          changes: [
            {
              field: 'approvedWithWarnings',
              before: q.approvedWithWarnings,
              after: true,
              kind: 'decision',
            },
          ],
          note: `Approved with ${guard.warnings} price guard warning${guard.warnings === 1 ? '' : 's'}`,
        },
        (t) =>
          t.quotation.update({
            where: { id: input.subjectId },
            data: {
              approvedWithWarnings: true,
              approvedWithWarningsById: by,
              approvedWithWarningsAt: new Date(),
            },
          })
      )
      return { note: 'Approved with warnings', undoable: false }
    }

    const o = v.out as Extract<PriceActionOut, { mode: 'price' }>
    const floorPct = String((await getSettingIn(tx, 'pricing.defaults')).floorPct)
    if (o.belowFloor.length && !ctx.chosenOption)
      throw new Error('Choose a reason for the lines below the floor')
    if (ctx.chosenOption === 'keep_floor') {
      for (const b of o.belowFloor)
        await repriceLineIn(tx, {
          quotationId: input.subjectId,
          enquiryLineId: b.enquiryLineId,
          marginPct: floorPct,
          floor: { exception: false },
          actor,
          actionId: ctx.actionId,
          note: `Kept the ${floorPct}% floor`,
        })
      return {
        note: `Repriced ${o.belowFloor.length} line${o.belowFloor.length === 1 ? '' : 's'} to the floor`,
        undoable: false,
      }
    }
    const reason = FLOOR_REASONS.find((r) => r.key === ctx.chosenOption)?.label ?? null
    const lines = await tx.quotationLine.findMany({
      where: { quotationId: input.subjectId },
      select: { id: true, enquiryLineId: true, marginReason: true, floorReason: true },
    })
    const q = await tx.quotation.findUniqueOrThrow({
      where: { id: input.subjectId },
      select: { enquiryId: true },
    })
    await writeTracked(
      tx,
      {
        actor,
        actionId: ctx.actionId,
        enquiryId: q.enquiryId,
        subjectType: 'quotation',
        subjectId: input.subjectId,
        changes: [
          ...(o.belowFloor.length
            ? [
                {
                  field: 'floorException',
                  before: null,
                  after: { lines: o.belowFloor.map((b) => b.no), reason },
                  kind: 'decision' as const,
                  sensitive: true,
                },
              ]
            : []),
          { field: 'marginReason', before: null, after: o.reasons.length, kind: 'other' as const },
        ],
        note: o.belowFloor.length ? `Below the floor: ${reason}` : 'Pricing reasons kept',
      },
      async (t) => {
        for (const l of lines) {
          const r = o.reasons.find((x) => x.enquiryLineId === l.enquiryLineId)
          const below = o.belowFloor.some((b) => b.enquiryLineId === l.enquiryLineId)
          if (!r && !below) continue
          await t.quotationLine.update({
            where: { id: l.id },
            data: {
              ...(r ? { marginReason: r.text.slice(0, 300) } : {}),
              ...(below && reason
                ? { floorException: true, floorReason: reason, floorApprovedById: by }
                : {}),
            },
          })
        }
      }
    )
    return {
      note: o.belowFloor.length
        ? `Floor exception on line${o.belowFloor.length === 1 ? '' : 's'} ${o.belowFloor.map((b) => b.no).join(', ')}: ${reason}`
        : 'Prices kept',
      undoable: false,
    }
  },

  async currentVersions(request) {
    const q = await opsDb.quotation.findUnique({
      where: { id: request.subjectId },
      select: { version: true, priceGuard: true },
    })
    const mode = modeOf(request.sourceVersion)
    if (!q) return { quotation: -1 }
    if (mode === 'guard')
      return { quotation: q.version, guard: (q.priceGuard as { hash?: string } | null)?.hash ?? '' }
    return { quotation: q.version }
  },
}

registerAction(definition)
export default definition
