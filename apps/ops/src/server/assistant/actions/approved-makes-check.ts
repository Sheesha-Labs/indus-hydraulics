import 'server-only'
import { opsDb } from '@indus/ops-db'
import {
  computeChecks,
  loadVendorInput,
  writeChecks,
  type VendorInput,
} from '../../tenders/approved-makes'
import {
  approvedMakesCheckSchema,
  approvedMakesCheckUser,
  PROMPT_VERSION,
  SYSTEM_PARTS,
  type ApprovedMakesCheckOut,
} from '../prompts/approved-makes-check.v1'
import { registerAction } from '../registry'
import type { ActionDefinition, Check, ProposalDraft } from '../types'
import { writeTracked } from '../write-tracked'

/**
 * `approved_makes_check` (S32-T04, board 175; Careful = Do and tell). Every confirmed quote line of a tender checked
 * against the buyer's approved makes for its commodity. Lines are placed on a commodity by their words first; only
 * lines with offers that no list's words place go to one Haiku 5.5 call (commodity names from the lists only). A
 * line the model is unsure about, and an offer with no make, are questions: never written as a result. Remembered
 * lists (the buyer's earlier tenders) are used when this tender extracted none.
 */
interface Mapped {
  lineId: string
  commodity: string | null
  confidence: 'sure' | 'likely' | 'unsure'
}

export interface MakesOut {
  mapped: Mapped[]
  /** Set by verify, for the headline. */
  counts?: { offers: number; notListed: number; excluded: number; unknown: number }
}

const definition: ActionDefinition<VendorInput, MakesOut> = {
  key: 'approved_makes_check',
  group: 'enquiries',
  aiPurpose: 'classify',
  external: false,
  concurrencyGroup: 'tenders',
  surface: 'hint',

  estimate: (i) => ({ chars: i.lines.length * 200 + 1_000, maxTokens: 1_500 }),

  async gather({ request }) {
    const input = await loadVendorInput(opsDb, request.subjectId)
    const offers = input.lines.flatMap((l) => l.offers.map((o) => o.quoteLineId)).sort()
    return {
      input,
      versions: { offers: offers.join(',').slice(0, 2000), lists: input.lists.length },
    }
  },

  async propose(input, ai) {
    const unmapped = input.lines.filter((l) => !l.commodity && l.offers.length)
    if (!input.lists.length || !unmapped.length)
      return {
        ok: true,
        out: { mapped: [] },
        costUsd: '0.000000',
        model: null,
        promptVersion: null,
        callIds: [],
      }
    const r = await ai.call({
      route: 'classify',
      system: SYSTEM_PARTS,
      user: approvedMakesCheckUser(
        input.lists.map((c) => c.commodity),
        unmapped.map((l) => ({ lineId: l.lineId, description: l.description }))
      ),
      zod: approvedMakesCheckSchema,
      maxTokens: 1_500,
      promptVersion: PROMPT_VERSION,
    })
    if (!r.ok)
      return {
        ok: false,
        reason: r.reason,
        detail: r.detail,
        costUsd: r.costUsd,
        callIds: r.callIds,
      }
    const names = new Set(input.lists.map((c) => c.commodity))
    const ids = new Set(unmapped.map((l) => l.lineId))
    const mapped = (r.value as ApprovedMakesCheckOut).lines
      .filter((m) => ids.has(m.lineId))
      .map((m) => ({
        lineId: m.lineId,
        commodity: names.has(m.commodity) ? m.commodity : null,
        confidence: m.confidence,
      }))
    return {
      ok: true,
      out: { mapped },
      costUsd: r.costUsd,
      model: r.model,
      promptVersion: PROMPT_VERSION,
      callIds: r.callIds,
    }
  },

  async verify(out, input) {
    const sure = new Map(
      out.mapped.filter((m) => m.confidence !== 'unsure').map((m) => [m.lineId, m.commodity])
    )
    const unsureLines = out.mapped.filter((m) => m.confidence === 'unsure').map((m) => m.lineId)
    const results = computeChecks(input, sure).filter((r) => !unsureLines.includes(r.lineId))
    const offers = results.flatMap((r) => r.check.offers)
    const unknown = offers.filter((o) => o.result === 'unknown').length
    const notListed = offers.filter((o) => o.result === 'not_listed').length
    const excluded = offers.filter((o) => o.result === 'excluded').length
    const lineNo = (id: string) => input.lines.find((l) => l.lineId === id)?.no
    const checks: Check[] = [
      {
        label: 'Offers checked',
        status: 'pass',
        detail: `${offers.length} on ${results.length} lines`,
      },
      {
        label: 'Not on the buyer’s list',
        status: notListed ? 'warn' : 'pass',
        detail: `${notListed} not listed · ${excluded} excluded automatically`,
      },
    ]
    const unsure = [
      ...unsureLines.map((id) => ({
        field: `line ${lineNo(id)}`,
        why: 'Which approved-make list covers this line?',
      })),
      ...results.flatMap((r) =>
        r.check.offers
          .filter((o) => o.result === 'unknown')
          .map(() => ({
            field: `line ${lineNo(r.lineId)}`,
            why: 'The offer names no make; which make is it?',
          }))
      ),
    ]
    return {
      out: { mapped: out.mapped, counts: { offers: offers.length, notListed, excluded, unknown } },
      checks,
      confidence: unsure.length ? 'unsure' : 'sure',
      ...(unsure.length ? { unsure } : {}),
    }
  },

  toProposal(v): ProposalDraft {
    const c = v.out.counts ?? { offers: 0, notListed: 0, excluded: 0, unknown: 0 }
    return {
      headline: `Checked ${c.offers} offer${c.offers === 1 ? '' : 's'} · ${c.notListed} not on the buyer’s list · ${c.excluded} excluded automatically`,
      reasons: [],
      checks: v.checks,
      confidence: v.confidence,
      unsureAbout: v.unsure?.map((u) => `${u.field}: ${u.why}`).join(' · ') ?? null,
      onApproveText: 'The results are on the Approved makes tab',
    }
  },

  async onProposed(tx, verified, ctx) {
    return save(tx, verified, ctx.request.subjectId, ctx.actionId)
  },

  async effect(tx, verified, ctx) {
    return save(tx, verified, ctx.request.subjectId, ctx.actionId)
  },
}

async function save(
  tx: Parameters<NonNullable<typeof definition.effect>>[0],
  verified: unknown,
  tenderId: string,
  actionId: string
) {
  const input = await loadVendorInput(tx, tenderId)
  const v = verified as { out: MakesOut }
  const sure = new Map(
    v.out.mapped.filter((m) => m.confidence !== 'unsure').map((m) => [m.lineId, m.commodity])
  )
  const unsureLines = new Set(
    v.out.mapped.filter((m) => m.confidence === 'unsure').map((m) => m.lineId)
  )
  const results = computeChecks(input, sure).filter((r) => !unsureLines.has(r.lineId))
  let counts = { offers: 0, notListed: 0, excluded: 0, unknown: 0 }
  await writeTracked(
    tx,
    {
      actor: { kind: 'assistant' },
      actionId,
      subjectType: 'enquiry',
      subjectId: input.enquiryId,
      changes: [
        { field: 'tender.approved_makes', before: null, after: results.length, kind: 'other' },
      ],
      note: 'Approved makes checked',
    },
    async (t) => {
      counts = await writeChecks(t, input, results)
    }
  )
  return {
    note: `Checked ${counts.offers} offers · ${counts.notListed} not on the buyer's list · ${counts.excluded} excluded automatically`,
  }
}

registerAction(definition)

export { definition as approvedMakesCheckDefinition }
