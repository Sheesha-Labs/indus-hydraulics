import 'server-only'
import {
  allowedKeys,
  fillReason,
  flagsFor,
  rankCandidates,
  reasonProblem,
  type RankedLine,
  type RecommendFlag,
} from '@indus/ops-core'
import { opsDb } from '@indus/ops-db'
import { loadCompare, versionOf } from '../../quotes/compare-load'
import { assistantSelect } from '../../quotes/selection'
import {
  PROMPT_VERSION,
  recommendSchema,
  recommendUser,
  SYSTEM_PARTS,
  type RecommendModelOut,
} from '../prompts/recommend-sources.v1'
import { registerAction } from '../registry'
import type { ActionDefinition, ProposalDraft } from '../types'

/**
 * `recommend_sources` (#18, S16-T04, board 148; Suggest by default). gather lands nothing: it reads Compare's matrix
 * and ranks candidates in code with every figure computed; propose asks Opus to choose and word a reason with
 * placeholders only; a pick outside the candidates, an unknown placeholder or a stray digit gets one retry with the
 * problem, then the code's own reason for that line. At Suggest the picks are shown on Compare (a person accepts
 * them line by line); above Suggest the effect picks every line a person has not.
 */
export interface RecommendIn {
  enquiryId: string
  ref: string
  deadline: string | null
  lines: RankedLine[]
  /** S1 → supplier name; never sent to the model. */
  names: Record<string, string>
  lessons: string[]
}

export interface RecommendLineOut {
  lineId: string
  no: number
  pickKey: string
  supplierId: string
  quoteLineId: string
  template: string
  reason: string
  flags: RecommendFlag[]
  source: 'model' | 'code'
}

export interface RecommendOut {
  lines: RecommendLineOut[]
  summary: string
  fallbackLines: number
}

const DAY = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' })

function decide(
  input: RecommendIn,
  model: RecommendModelOut | null
): { out: RecommendLineOut[]; problems: string[] } {
  const names = new Map(Object.entries(input.names))
  const problems: string[] = []
  const out = input.lines.map((l): RecommendLineOut => {
    const m = l.candidates.length > 1 ? model?.lines.find((x) => x.lineNo === l.no) : undefined
    const cand = m ? l.candidates.find((c) => c.key === m.pick) : undefined
    const problem = !m
      ? l.candidates.length > 1 && model
        ? 'no answer'
        : null
      : !cand
        ? `picks ${m.pick}, which is not a candidate`
        : reasonProblem(m.reason, allowedKeys(l))
    if (m && problem) problems.push(`line ${l.no}: the reason ${problem}`)
    const use = m && cand && !problem
    const pick = use ? cand! : l.candidates.find((c) => c.key === l.deterministic.pick)!
    const template = use ? m!.reason : l.deterministic.reason
    return {
      lineId: l.lineId,
      no: l.no,
      pickKey: pick.key,
      supplierId: pick.supplierId,
      quoteLineId: pick.quoteLineId,
      template,
      reason: fillReason(template, l.figures, names),
      // S37-T05: every flag is a fact about the pick (deadline, quote count, lesson, alternative, validity), so code
      // sets them; a flag the model adds without the fact (the launch eval saw deadline_risk on a pick that meets the
      // deadline) is dropped.
      flags: use ? flagsFor(pick, l.candidates.length) : l.deterministic.flags,
      source: use ? 'model' : 'code',
    }
  })
  return { out, problems }
}

const definition: ActionDefinition<RecommendIn, RecommendOut> = {
  key: 'recommend_sources',
  group: 'quotes',
  aiPurpose: 'compare',
  external: false,
  concurrencyGroup: 'compare',
  surface: 'hint',

  estimate: (i) => ({ chars: 1_500 + i.lines.length * 600, maxTokens: 300 + i.lines.length * 120 }),

  async gather({ request }) {
    const e = await opsDb.enquiry.findUniqueOrThrow({
      where: { id: request.subjectId },
      select: { ref: true },
    })
    const c = await loadCompare(e.ref)
    if (!c) throw new Error('enquiry not found')
    const keyOf = new Map(c.matrix.suppliers.map((s, i) => [s.id, `S${i + 1}`]))
    const names = Object.fromEntries(c.matrix.suppliers.map((s, i) => [`S${i + 1}`, s.name]))
    const lessonRows = await opsDb.lesson.findMany({
      where: {
        active: true,
        OR: [{ scope: 'supplier', companyId: { in: [...keyOf.keys()] } }, { scope: 'general' }],
      },
      orderBy: { createdAt: 'desc' },
      take: 10,
      select: { text: true, companyId: true },
    })
    const lessonSuppliers = new Set(
      lessonRows.map((l) => l.companyId).filter((x): x is string => !!x)
    )
    // Supplier names inside a lesson's text become their keys before the model sees it.
    const lessons = lessonRows.map((l) =>
      Object.entries(names).reduce((t, [k, n]) => t.split(n).join(`{{${k}}}`), l.text)
    )
    const deadlineLabel = c.deadline ? DAY.format(new Date(`${c.deadline}T00:00:00Z`)) : null
    const lines = c.matrix.rows.flatMap((r) => {
      const ranked = rankCandidates(r, keyOf, { deadlineLabel, lessonSuppliers })
      return ranked ? [ranked] : []
    })
    const landed = versionOf(
      lines.flatMap((l) => Object.entries(l.figures).map(([k, v]) => `${k}=${v}`))
    )
    return {
      input: {
        enquiryId: request.subjectId,
        ref: e.ref,
        deadline: c.deadline,
        lines,
        names,
        lessons,
      },
      versions: { landed },
    }
  },

  async propose(input, ai) {
    const multi = input.lines.filter((l) => l.candidates.length > 1)
    const done = (
      model: RecommendModelOut | null,
      cost = '0.000000',
      ids: string[] = [],
      m: string | null = null
    ) => {
      const d = decide(input, model)
      return {
        ok: true as const,
        out: {
          lines: d.out,
          summary:
            model?.summary && !/\d/.test(model.summary)
              ? model.summary.trim()
              : 'landed every price to the delivery point and picked a source per line',
          fallbackLines: d.out.filter(
            (l) =>
              l.source === 'code' &&
              input.lines.find((x) => x.lineId === l.lineId)!.candidates.length > 1
          ).length,
        },
        costUsd: cost,
        model: m,
        promptVersion: m ? PROMPT_VERSION : null,
        callIds: ids,
      }
    }
    if (!multi.length) return done(null)
    const ask = (problems?: string[]) =>
      ai.call({
        route: 'compare',
        effort: 'medium',
        purpose: 'compare',
        system: SYSTEM_PARTS,
        user: recommendUser({
          lines: multi.map((l) => ({
            no: l.no,
            candidates: l.candidates.map((c) => ({ key: c.key, reasons: c.reasons })),
            figures: Object.keys(l.figures),
          })),
          lessons: input.lessons,
          ...(problems ? { problems } : {}),
        }),
        zod: recommendSchema,
        maxTokens: 300 + multi.length * 120,
        promptVersion: PROMPT_VERSION,
      })
    const first = await ask()
    if (!first.ok) return done(null, first.costUsd, first.callIds)
    const check = decide(input, first.value)
    if (!check.problems.length) return done(first.value, first.costUsd, first.callIds, first.model)
    const second = await ask(check.problems)
    const cost = (
      Number(first.costUsd) + (second.ok ? Number(second.costUsd) : Number(second.costUsd))
    ).toFixed(6)
    const ids = [...first.callIds, ...second.callIds]
    return second.ok
      ? done(second.value, cost, ids, second.model)
      : done(first.value, cost, ids, first.model)
  },

  async verify(out) {
    return {
      out,
      checks: [
        { label: 'Picks among the landed quotes', status: 'pass' as const },
        { label: 'Figures filled by code', status: 'pass' as const },
        out.fallbackLines
          ? {
              label: 'Reasons written by the Assistant',
              status: 'warn' as const,
              detail: `${out.fallbackLines} reason${out.fallbackLines === 1 ? '' : 's'} written by code instead`,
            }
          : { label: 'Reasons written by the Assistant', status: 'pass' as const },
      ],
      confidence: 'sure',
    }
  },

  toProposal(v, input): ProposalDraft {
    const n = v.out.lines.length
    const names = new Map(Object.entries(input.names))
    const flagged = v.out.lines.filter((l) => l.flags.length).length
    return {
      headline: `Recommend a source for ${n} line${n === 1 ? '' : 's'}`,
      reasons: [
        { text: v.out.summary },
        ...(flagged
          ? [{ text: `${flagged} line${flagged === 1 ? '' : 's'} need a second look` }]
          : []),
      ],
      preview: {
        text: v.out.lines
          .map((l) => `#${l.no} ${names.get(l.pickKey) ?? ''} · ${l.reason}`)
          .join('\n'),
      },
      checks: v.checks,
      confidence: v.confidence,
      onApproveText: 'Picks these sources on Compare for the lines nobody has picked',
    }
  },

  async effect(tx, v, ctx) {
    const n = await assistantSelect(
      {
        enquiryId: ctx.request.subjectId,
        picks: v.out.lines.map((l) => ({
          enquiryLineId: l.lineId,
          supplierQuoteLineId: l.quoteLineId,
          reason: l.reason,
        })),
        actionId: ctx.actionId,
      },
      tx
    )
    return {
      note: n
        ? `Picked a source for ${n} line${n === 1 ? '' : 's'}`
        : 'Every line already has a person’s pick',
      undoable: false,
    }
  },
}

registerAction(definition)
export default definition
