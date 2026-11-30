import 'server-only'
import { proposeGroups, shortRfqRef, UNSORTED_KEY, type ProposedGroup } from '@indus/ops-core'
import { opsDb } from '@indus/ops-db'
import { applyGrouping, undoGrouping } from '../../sourcing/groups'
import { NOT_SEEDED, precheckSentRefs, rfqSeriesSeeded } from '../../sourcing/refs'
import {
  groupLinesSchema,
  groupLinesUser,
  PROMPT_VERSION,
  SYSTEM_PARTS,
} from '../prompts/group-lines.v1'
import { registerAction } from '../registry'
import { actionRequestEvent } from '../request'
import type { ActionDefinition, Check, ProposalDraft } from '../types'

/**
 * Action #9 `group_lines` (S12-T02, board 134): the enquiry's open lines in trade groups, one IH-RFQ ref per
 * group. Lines take their trade from the linked part; when more than a fifth have none, Sonnet suggests a trade
 * for those lines from the existing list (group_lines@1) and code keeps only a listed trade with a quote found in
 * the line. Anything still unknown waits in "Unsorted" — never guessed into a group.
 *
 * gather also searches both mailboxes' Sent mail for the next refs (outside any transaction), so a ref already
 * used by hand is skipped and recorded void · seen in Sent. The level comes from resolveLevel (seeded Draft and
 * ask). Undo while nothing was sent releases every ref.
 */
export interface GroupLinesInput {
  enquiryId: string
  ref: string
  lines: Array<{
    id: string
    no: number
    tradeId: string | null
    partNo: string | null
    description: string
    make: string | null
  }>
  trades: Array<{ id: string; name: string }>
  alreadyGrouped: boolean
  seriesSeeded: boolean
  sentSkipped: string[]
  gmailFailed: boolean
}

export interface GroupLinesOut {
  groups: ProposedGroup[]
  suggested: Array<{ lineNo: number; trade: string; quote: string }>
}

export const MODEL_SHARE = 0.2

/** The request for action #10 after a grouping (or a group edit), sent once the effect commits. */
export function pickSuppliersRequest(enquiryId: string, cause: string) {
  const e = actionRequestEvent({
    actionKey: 'pick_suppliers',
    subjectType: 'enquiry',
    subjectId: enquiryId,
    enquiryId,
    trigger: 'sourcing.grouped',
    origin: 'live',
    sourceVersion: `grouped:${cause}`,
  })
  return {
    name: e.name,
    ...(e.id ? { id: e.id } : {}),
    data: JSON.parse(JSON.stringify(e.data)) as Record<string, string | number | boolean | null>,
  }
}

const definition: ActionDefinition<GroupLinesInput, GroupLinesOut> = {
  key: 'group_lines',
  group: 'sourcing',
  aiPurpose: 'classify',
  external: false,
  concurrencyGroup: 'sourcing',
  surface: 'review',
  requestableOn: ['enquiry'],

  estimate: (input) => ({ chars: input.lines.length * 200, maxTokens: 2_000 }),

  async gather({ request }) {
    const enquiryId = request.enquiryId ?? request.subjectId
    const [e, trades] = await Promise.all([
      opsDb.enquiry.findUniqueOrThrow({
        where: { id: enquiryId },
        select: {
          id: true,
          ref: true,
          version: true,
          tradeGroups: { select: { id: true } },
          lines: {
            where: { cancelledAt: null, status: { notIn: ['regretted', 'not_quoted'] } },
            orderBy: { no: 'asc' },
            select: {
              id: true,
              no: true,
              description: true,
              requestedMake: true,
              clientPartNo: true,
              part: { select: { partNo: true, brand: true, tradeId: true } },
            },
          },
        },
      }),
      opsDb.trade.findMany({
        where: { archivedAt: null },
        orderBy: { position: 'asc' },
        select: { id: true, name: true },
      }),
    ])
    const seriesSeeded = await rfqSeriesSeeded()
    const tradeCount = new Set(e.lines.map((l) => l.part?.tradeId ?? 'none')).size
    const pre = seriesSeeded ? await precheckSentRefs(tradeCount) : { seen: [], gmailFailed: false }
    return {
      input: {
        enquiryId: e.id,
        ref: e.ref,
        lines: e.lines.map((l) => ({
          id: l.id,
          no: l.no,
          tradeId: l.part?.tradeId ?? null,
          partNo: l.part?.partNo ?? l.clientPartNo ?? null,
          description: l.description,
          make: l.requestedMake ?? (l.part?.brand || null),
        })),
        trades,
        alreadyGrouped: e.tradeGroups.length > 0,
        seriesSeeded,
        sentSkipped: pre.seen,
        gmailFailed: pre.gmailFailed,
      },
      versions: { enquiry: e.version, lines: e.lines.map((l) => l.id).join(',') },
    }
  },

  async propose(input, ai) {
    const unknown = input.lines.filter((l) => !l.tradeId)
    const free = { costUsd: '0.000000', model: null, promptVersion: null, callIds: [] as string[] }
    if (
      !input.lines.length ||
      unknown.length <= input.lines.length * MODEL_SHARE ||
      !input.trades.length
    )
      return {
        ok: true,
        out: { groups: proposeGroups(input.lines, input.trades), suggested: [] },
        ...free,
      }
    const res = await ai.call({
      route: 'extract',
      purpose: 'classify',
      effort: 'low',
      system: SYSTEM_PARTS,
      user: groupLinesUser({ trades: input.trades.map((t) => t.name), lines: unknown }),
      zod: groupLinesSchema,
      maxTokens: 2_000,
      promptVersion: PROMPT_VERSION,
    })
    if (!res.ok)
      return {
        ok: false,
        reason: res.reason,
        detail: res.detail,
        costUsd: res.costUsd,
        callIds: res.callIds,
      }
    const byName = new Map(input.trades.map((t) => [t.name.toLowerCase(), t]))
    const byNo = new Map(unknown.map((l) => [l.no, l]))
    const suggested: GroupLinesOut['suggested'] = []
    const lines = input.lines.map((l) => ({ ...l }))
    for (const s of res.value.lines) {
      const line = byNo.get(s.lineNo)
      const trade = s.trade ? byName.get(s.trade.trim().toLowerCase()) : undefined
      const where = `${line?.description ?? ''} ${line?.partNo ?? ''}`.toLowerCase()
      if (!line || !trade || !s.quote.trim() || !where.includes(s.quote.trim().toLowerCase()))
        continue
      lines.find((x) => x.id === line.id)!.tradeId = trade.id
      suggested.push({ lineNo: line.no, trade: trade.name, quote: s.quote.trim() })
    }
    return {
      ok: true,
      out: { groups: proposeGroups(lines, input.trades), suggested },
      costUsd: res.costUsd,
      model: res.model,
      promptVersion: PROMPT_VERSION,
      callIds: res.callIds,
    }
  },

  async verify(out, input) {
    const unsorted = out.groups.find((g) => g.key === UNSORTED_KEY)?.lineIds.length ?? 0
    const checks: Check[] = [
      input.alreadyGrouped
        ? {
            label: 'Not grouped yet',
            status: 'fail',
            detail: 'The enquiry already has trade groups',
          }
        : { label: 'Not grouped yet', status: 'pass' },
      unsorted
        ? {
            label: 'Every line has a trade',
            status: 'warn',
            detail: `${unsorted} line${unsorted === 1 ? '' : 's'} wait in Unsorted`,
          }
        : { label: 'Every line has a trade', status: 'pass' },
      input.seriesSeeded
        ? { label: 'IH-RFQ series set up', status: 'pass' }
        : { label: 'IH-RFQ series set up', status: 'warn', detail: NOT_SEEDED },
    ]
    if (input.sentSkipped.length)
      checks.push({
        label: 'Refs already in Sent mail skipped',
        status: 'pass',
        detail: input.sentSkipped.map(shortRfqRef).join(', '),
      })
    if (input.gmailFailed)
      checks.push({
        label: 'Sent mail searched',
        status: 'warn',
        detail: 'Gmail could not be read; only refs recorded earlier are skipped',
      })
    const unsure = input.alreadyGrouped
      ? [{ field: 'groups', why: 'The enquiry already has trade groups' }]
      : !input.lines.length
        ? [{ field: 'lines', why: 'No open lines to group' }]
        : []
    return {
      out,
      checks,
      confidence: unsure.length ? 'unsure' : unsorted || out.suggested.length ? 'likely' : 'sure',
      ...(unsure.length ? { unsure } : {}),
    }
  },

  toProposal(v, input): ProposalDraft {
    const groups = v.out.groups.filter((g) => g.key !== UNSORTED_KEY)
    const lines = v.out.groups.reduce((n, g) => n + g.lineIds.length, 0)
    return {
      headline: `Group ${lines} line${lines === 1 ? '' : 's'} into ${groups.length} trade group${groups.length === 1 ? '' : 's'}${input.seriesSeeded ? ' and reserve refs' : ''}`,
      reasons: [
        ...v.out.groups.map((g) => ({ text: `${g.name}: ${g.reasons.join('; ')}` })),
        ...v.out.suggested.map((s) => ({ text: `Line ${s.lineNo} → ${s.trade} (“${s.quote}”)` })),
      ],
      preview: {
        groups: v.out.groups.map((g) => ({ name: g.name, lines: g.lineIds.length })),
      },
      checks: v.checks,
      confidence: v.confidence,
      unsureAbout: v.unsure?.[0]?.why ?? null,
      onApproveText: input.seriesSeeded
        ? 'Creates the groups on the Suppliers tab and reserves one IH-RFQ ref for each.'
        : 'Creates the groups on the Suppliers tab; refs are reserved once the series is set up.',
    }
  },

  async effect(tx, v, ctx) {
    const enquiryId = ctx.request.enquiryId ?? ctx.request.subjectId
    const out = await applyGrouping(tx, {
      enquiryId,
      groups: v.out.groups,
      actor: { kind: 'assistant', actionId: ctx.actionId },
    })
    const refs = out.groups.map((g) => g.ref).filter((r): r is string => !!r)
    return {
      note: `Grouped into ${out.groups.length} trade groups${refs.length ? `; refs ${refs.map(shortRfqRef).join(', ')}` : ''}`,
      undoable: true,
      // Action #10 shortlists known suppliers for the new groups (its own proposal, at its own level).
      emit: refs.length ? [pickSuppliersRequest(enquiryId, ctx.actionId)] : [],
    }
  },

  async undo(tx, action) {
    const row = await tx.assistantAction.findUniqueOrThrow({
      where: { id: action.id },
      select: { enquiryId: true, subjectId: true },
    })
    const enquiryId = row.enquiryId ?? row.subjectId
    if (enquiryId) await undoGrouping(tx, enquiryId, action.id)
  },
}

registerAction(definition)
export default definition
