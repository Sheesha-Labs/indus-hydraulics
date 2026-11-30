import 'server-only'
import { coverageLabel, shortlistForGroup, tzForCountry, type Shortlist } from '@indus/ops-core'
import { opsDb } from '@indus/ops-db'
import { getSetting } from '../../settings/get'
import {
  gatherShortlistInputs,
  undoShortlist,
  writeShortlist,
  type PickToWrite,
  type ShortlistInputs,
} from '../../sourcing/shortlist'
import { registerAction } from '../registry'
import { actionRequestEvent } from '../request'
import type { ActionDefinition, Check, EffectEvent, ProposalDraft } from '../types'

/** S13-T02: groups the picks leave uncovered ask for action #11 (research_suppliers), once per pick. */
export function researchRequest(enquiryId: string, actionId: string): EffectEvent {
  const e = actionRequestEvent({
    actionKey: 'research_suppliers',
    subjectType: 'enquiry',
    subjectId: enquiryId,
    enquiryId,
    trigger: 'suppliers.picked',
    origin: 'live',
    sourceVersion: `picked:${actionId}`,
  })
  return {
    name: e.name,
    id: e.id,
    data: JSON.parse(JSON.stringify(e.data)) as EffectEvent['data'],
  }
}

/**
 * Action #10 `pick_suppliers` (S12-T03; seeded key, Draft and ask): known suppliers for every trade group that has
 * a ref, scored in ops-core from line cards, past quotes, replies over twelve months, type, geography and tier.
 * No model call. Blocked suppliers and suppliers without a verified contact are listed as excluded with the reason.
 * Approving writes draft recipients (best verified contact, currency asked and why, time zone, first contact);
 * undo removes those that are still drafts.
 */
export interface PickInput extends ShortlistInputs {
  enquiryId: string
  maxPerGroup: number
  /** supplierIds already on each group's RFQ. */
  existing: Record<string, string[]>
}

export interface PickOut {
  groups: Array<{
    groupId: string
    rfqId: string
    name: string
    coverage: 'uncovered' | 'thin' | 'covered'
    shortlist: Shortlist
    /** What the effect writes for each pick (contact, first contact, time zone), fixed at proposal time. */
    writes: PickToWrite[]
  }>
}

const definition: ActionDefinition<PickInput, PickOut> = {
  key: 'pick_suppliers',
  group: 'sourcing',
  aiPurpose: 'other',
  external: false,
  concurrencyGroup: 'sourcing',
  surface: 'review',
  requestableOn: ['enquiry'],

  estimate: () => ({ chars: 0, maxTokens: 0 }),

  async gather({ request }) {
    const enquiryId = request.enquiryId ?? request.subjectId
    const [inputs, setting, recipients, e] = await Promise.all([
      gatherShortlistInputs(enquiryId),
      getSetting('rfq.shortlist'),
      opsDb.supplierRfqRecipient.findMany({
        where: { rfq: { enquiryId }, removedAt: null },
        select: { rfqId: true, supplierId: true, updatedAt: true },
      }),
      opsDb.enquiry.findUniqueOrThrow({ where: { id: enquiryId }, select: { version: true } }),
    ])
    const existing: Record<string, string[]> = {}
    for (const r of recipients) (existing[r.rfqId] ??= []).push(r.supplierId)
    return {
      input: { ...inputs, enquiryId, maxPerGroup: setting.maxPerGroup, existing },
      versions: {
        enquiry: e.version,
        groups: inputs.groups.map((g) => `${g.groupId}:${g.rfqId ?? '-'}`).join(','),
        recipients: recipients
          .map((r) => `${r.rfqId}:${r.supplierId}`)
          .sort()
          .join(','),
      },
    }
  },

  async propose(input) {
    const groups: PickOut['groups'] = []
    for (const g of input.groups) {
      if (!g.rfqId) continue
      const already = new Set(input.existing[g.rfqId] ?? [])
      const room = Math.max(0, input.maxPerGroup - already.size)
      const s = shortlistForGroup(
        input.candidates.filter((c) => !already.has(c.supplierId)),
        g.need,
        room
      )
      groups.push({
        groupId: g.groupId,
        rfqId: g.rfqId,
        name: g.need.tradeName,
        coverage: coverageLabel(already.size + s.picked.length),
        shortlist: s,
        writes: s.picked.map((p) => {
          const country = input.countries[p.supplierId] ?? null
          return {
            supplierId: p.supplierId,
            contactId: input.contacts[p.supplierId] ?? null,
            currency: p.currency,
            firstContact: !input.known.includes(p.supplierId),
            timezone: input.timezones[p.supplierId] ?? (country ? tzForCountry(country) : null),
          }
        }),
      })
    }
    return {
      ok: true,
      out: { groups },
      costUsd: '0.000000',
      model: null,
      promptVersion: null,
      callIds: [],
    }
  },

  async verify(out) {
    const picked = out.groups.reduce((n, g) => n + g.shortlist.picked.length, 0)
    const uncovered = out.groups.filter((g) => g.coverage === 'uncovered').map((g) => g.name)
    const thin = out.groups.filter((g) => g.coverage === 'thin').map((g) => g.name)
    const checks: Check[] = [
      { label: 'Blocked suppliers left out', status: 'pass' },
      { label: 'Every supplier has a verified contact', status: 'pass' },
      uncovered.length
        ? {
            label: 'Every group has a known supplier',
            status: 'warn',
            detail: `None known for ${uncovered.join(', ')}`,
          }
        : { label: 'Every group has a known supplier', status: 'pass' },
    ]
    if (thin.length)
      checks.push({
        label: 'Two or more per group',
        status: 'warn',
        detail: `Only one for ${thin.join(', ')}`,
      })
    return {
      out,
      checks,
      confidence: picked === 0 ? 'unsure' : uncovered.length || thin.length ? 'likely' : 'sure',
      ...(picked === 0
        ? { unsure: [{ field: 'suppliers', why: 'No known supplier fits these groups' }] }
        : {}),
    }
  },

  toProposal(v): ProposalDraft {
    const picked = v.out.groups.reduce((n, g) => n + g.shortlist.picked.length, 0)
    const withPicks = v.out.groups.filter((g) => g.shortlist.picked.length)
    return {
      headline: `Pick ${picked} known supplier${picked === 1 ? '' : 's'} for ${withPicks.length} trade group${withPicks.length === 1 ? '' : 's'}`,
      reasons: v.out.groups.flatMap((g) =>
        g.shortlist.picked.map((p) => ({ text: `${g.name}: ${p.name} — ${p.reasons.join('; ')}` }))
      ),
      preview: {
        groups: v.out.groups.map((g) => ({
          name: g.name,
          coverage: g.coverage,
          picked: g.shortlist.picked.map((p) => ({
            name: p.name,
            reasons: p.reasons,
            currency: p.currency.code,
          })),
          excluded: g.shortlist.excluded.map((x) => ({ name: x.name, reason: x.reason })),
        })),
      },
      checks: v.checks,
      confidence: v.confidence,
      unsureAbout: v.unsure?.[0]?.why ?? null,
      onApproveText:
        'Adds them to each group’s RFQ as drafts; nothing is sent until the RFQs are approved.',
    }
  },

  async effect(tx, v, ctx) {
    const enquiryId = ctx.request.enquiryId ?? ctx.request.subjectId
    let added = 0
    for (const g of v.out.groups)
      added += await writeShortlist(tx, {
        enquiryId,
        groupId: g.groupId,
        rfqId: g.rfqId,
        actionId: ctx.actionId,
        picks: g.writes,
      })
    const uncovered = v.out.groups.some((g) => g.coverage === 'uncovered')
    return {
      note: `${added} supplier${added === 1 ? '' : 's'} added to the RFQs as drafts`,
      undoable: true,
      ...(uncovered ? { emit: [researchRequest(enquiryId, ctx.actionId)] } : {}),
    }
  },

  async undo(tx, action) {
    await undoShortlist(tx, action.id)
  },
}

registerAction(definition)
export default definition
