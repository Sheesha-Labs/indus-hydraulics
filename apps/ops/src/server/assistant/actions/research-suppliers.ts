import 'server-only'
import { estimateRunCost, formatEstimate } from '@indus/ops-core'
import { opsDb } from '@indus/ops-db'
import { getSettings } from '../../settings/get'
import { getCoverageGroups } from '../../sourcing/coverage'
import {
  buildGroupBriefs,
  createResearchRun,
  researchRequestedEvent,
  researchRunSettings,
  type GroupBrief,
  type RunSettings,
} from '../../sourcing/research'
import { registerAction } from '../registry'
import type { ActionDefinition, Check, ProposalDraft } from '../types'

/**
 * Action #11 `research_suppliers` (S13-T02, board 122; seeded key — the plan's `research_new_suppliers` is stale):
 * find new suppliers on the web for trade groups no known supplier covers (and widen thin ones). No model call to
 * propose; the run itself spends (capped per enquiry, research.cap). Under Careful it is a Review card "Find
 * suppliers for n groups"; approving creates the run and sends ops/research.requested. A person clicking Find
 * suppliers on board 122 starts a run directly (the click is the approval) and does not come through here.
 *
 * Asked for automatically after pick_suppliers when a group has no eligible known supplier. New suppliers always
 * ask before the first email: that is enforced at RFQ send (S12-T05), not here.
 */
export interface ResearchInput {
  enquiryId: string
  groups: Array<{ groupId: string; name: string; coverage: 'uncovered' | 'thin' | 'covered' }>
  estimate: string
  capUsd: string
  running: boolean
  /** Built in gather (identifier-checked), so the effect's transaction only writes. Null when a brief names the client. */
  briefs: GroupBrief[] | null
  briefError: string | null
  settings: RunSettings
}

export interface ResearchOut {
  enquiryId: string
  groupIds: string[]
  uncovered: string[]
  thin: string[]
  estimate: string
  capUsd: string
  briefs: GroupBrief[]
  settings: RunSettings
}

const definition: ActionDefinition<ResearchInput, ResearchOut> = {
  key: 'research_suppliers',
  group: 'sourcing',
  aiPurpose: 'research',
  external: false,
  concurrencyGroup: 'sourcing',
  surface: 'review',
  requestableOn: ['enquiry'],

  estimate: () => ({ chars: 0, maxTokens: 0 }),

  async gather({ request }) {
    const enquiryId = request.enquiryId ?? request.subjectId
    const [groups, [cap, regions], running, measured, e] = await Promise.all([
      getCoverageGroups(enquiryId),
      getSettings(['research.cap', 'research.regions'] as const),
      opsDb.researchRun.count({ where: { enquiryId, status: { in: ['queued', 'running'] } } }),
      opsDb.researchSweep.findMany({
        where: { status: 'done' },
        orderBy: { endedAt: 'desc' },
        take: 200,
        select: { costUsd: true },
      }),
      opsDb.enquiry.findUniqueOrThrow({ where: { id: enquiryId }, select: { version: true } }),
    ])
    const todo = groups.filter((g) => g.coverage !== 'covered')
    const settings = await researchRunSettings()
    let briefs: GroupBrief[] | null = null
    let briefError: string | null = null
    try {
      briefs = todo.length
        ? await buildGroupBriefs(
            enquiryId,
            todo.map((g) => g.groupId)
          )
        : []
    } catch (err) {
      briefError = err instanceof Error ? err.message : 'The brief could not be built'
    }
    const est = estimateRunCost({
      groups: todo.length,
      regions: regions.order.length,
      capUsd: cap.perEnquiryUsd.toFixed(6),
      measuredSweepCosts: measured.map((m) => m.costUsd.toFixed(6)),
    })
    return {
      input: {
        enquiryId,
        groups: groups.map((g) => ({ groupId: g.groupId, name: g.name, coverage: g.coverage })),
        estimate: formatEstimate(est.lowUsd, est.highUsd),
        capUsd: cap.perEnquiryUsd.toFixed(2),
        running: running > 0,
        briefs,
        briefError,
        settings,
      },
      versions: {
        enquiry: e.version,
        groups: groups.map((g) => `${g.groupId}:${g.coverage}`).join(','),
      },
    }
  },

  async propose(input) {
    const uncovered = input.groups.filter((g) => g.coverage === 'uncovered')
    const thin = input.groups.filter((g) => g.coverage === 'thin')
    return {
      ok: true,
      out: {
        enquiryId: input.enquiryId,
        groupIds: [...uncovered, ...thin].map((g) => g.groupId),
        uncovered: uncovered.map((g) => g.name),
        thin: thin.map((g) => g.name),
        estimate: input.estimate,
        capUsd: input.capUsd,
        briefs: input.briefs ?? [],
        settings: input.settings,
      },
      costUsd: '0.000000',
      model: null,
      promptVersion: null,
      callIds: [],
    }
  },

  async verify(out, input) {
    const checks: Check[] = [
      out.groupIds.length
        ? {
            label: `${out.groupIds.length} group${out.groupIds.length === 1 ? '' : 's'} to research`,
            status: 'pass',
          }
        : {
            label: 'A group to research',
            status: 'fail',
            detail: 'Every group has two or more known suppliers',
          },
      {
        label: `Cap USD ${out.capUsd} per enquiry`,
        status: 'pass',
        detail: `Estimated ${out.estimate}`,
      },
      { label: 'Search text: the part spec only', status: 'pass' },
    ]
    if (input.running)
      checks.push({
        label: 'No search already running',
        status: 'fail',
        detail: 'A search is running for this enquiry',
      })
    if (input.briefError)
      checks.push({ label: 'The brief names no client', status: 'fail', detail: input.briefError })
    const blocked = !out.groupIds.length || input.running || !!input.briefError
    return {
      out,
      checks,
      confidence: blocked ? 'unsure' : 'sure',
      ...(blocked ? { unsure: [{ field: 'groups', why: 'Nothing to research now' }] } : {}),
    }
  },

  toProposal(v): ProposalDraft {
    const o = v.out
    const parts = [
      o.uncovered.length
        ? `${o.uncovered.length} uncovered group${o.uncovered.length === 1 ? '' : 's'}`
        : null,
      o.thin.length ? `widen ${o.thin.length} thin one${o.thin.length === 1 ? '' : 's'}` : null,
    ].filter(Boolean)
    return {
      headline: `Find suppliers for ${parts.join(' and ')}`,
      reasons: [
        ...o.uncovered.map((n) => ({ text: `${n}: no known supplier` })),
        ...o.thin.map((n) => ({ text: `${n}: only one known supplier` })),
        {
          text: `Estimated ${o.estimate}; stops at the USD ${o.capUsd} cap and asks before going on`,
        },
      ],
      preview: { estimate: o.estimate, capUsd: o.capUsd, uncovered: o.uncovered, thin: o.thin },
      checks: v.checks,
      confidence: v.confidence,
      unsureAbout: v.unsure?.[0]?.why ?? null,
      onApproveText:
        'Searches UAE → GCC → India → OEM and authorised channels → China for these groups. Nothing is added to an RFQ without you; the client’s name is never part of a search.',
    }
  },

  async effect(tx, v, ctx) {
    const { runId } = await createResearchRun(tx, {
      enquiryId: v.out.enquiryId,
      briefs: v.out.briefs,
      settings: v.out.settings,
      startedById: ctx.decidedById ?? null,
      actionId: ctx.actionId,
      actor: ctx.decidedById ? { kind: 'user', id: ctx.decidedById } : { kind: 'assistant' },
    })
    const ev = researchRequestedEvent(runId, v.out.enquiryId)
    return {
      note: `Research started for ${v.out.groupIds.length} group${v.out.groupIds.length === 1 ? '' : 's'}`,
      undoable: false,
      emit: [{ name: ev.name, id: ev.id, data: ev.data }],
    }
  },
}

registerAction(definition)
export default definition
