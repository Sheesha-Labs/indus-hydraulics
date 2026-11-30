import 'server-only'
import { opsDb } from '@indus/ops-db'
import { ensurePart, recordPartRelation } from '../../parts/equivalence'
import {
  decideEquivalentSchema,
  decideEquivalentUser,
  PROMPT_VERSION,
  SYSTEM_PARTS,
  type DecideEquivalentOut,
} from '../prompts/decide-equivalent.v1'
import { registerAction } from '../registry'
import { actionRequestEvent } from '../request'
import type { ActionDefinition, Check, EffectEvent, ProposalDraft } from '../types'
import { writeTracked } from '../write-tracked'

/**
 * System action `decide_equivalent` (S13-T06, board 125; seeded, locked at Draft and ask: "Asks you · always"):
 * the client named a brand and part and said nothing about alternatives. The card shows the variants supplier
 * research found that are NOT equivalents, where the exact part is, and possible equivalents; the person chooses
 * "Yes, mark as alternatives", "Exact brand only" or "Ask the client". Code computes the client-history figure and
 * the suggestion. The decision prints on the RFQ and feeds the research brief; not-equivalent variants are stored as
 * part relations (not_equivalent, accepted, source research) and go onto the line's "do not offer" list.
 */
export interface EquivalentInput {
  enquiryId: string
  enquiryRef: string
  lineId: string
  lineNo: number
  wording: string
  make: string | null
  partNo: string | null
  partId: string | null
  notes: Array<{ supplier: string; lists: string; url: string | null; quote: string | null }>
  history: { accepted: number; decided: number }
  rfqSent: boolean
}

export interface EquivalentOut {
  model: DecideEquivalentOut
  input: EquivalentInput
  suggested: 'equivalents' | 'exact'
}

const definition: ActionDefinition<EquivalentInput, EquivalentOut> = {
  key: 'decide_equivalent',
  group: 'sourcing',
  aiPurpose: 'research',
  external: false,
  concurrencyGroup: 'sourcing',
  surface: 'review',
  requestableOn: ['enquiry_line'],

  estimate: (i) => ({ chars: 1_500 + JSON.stringify(i.notes).length, maxTokens: 2_000 }),

  async gather({ request }) {
    const line = await opsDb.enquiryLine.findUniqueOrThrow({
      where: { id: request.subjectId },
      select: {
        id: true,
        no: true,
        description: true,
        requestedMake: true,
        partId: true,
        updatedAt: true,
        equivalentsPolicy: true,
        tradeGroupId: true,
        part: { select: { partNo: true, brand: true } },
        enquiry: { select: { id: true, ref: true, clientId: true } },
        tradeGroup: {
          select: { rfqs: { select: { status: true } } },
        },
      },
    })
    const [notes, past] = await Promise.all([
      line.tradeGroupId
        ? opsDb.researchCandidate.findMany({
            where: { tradeGroupId: line.tradeGroupId, status: { notIn: ['rejected'] } },
            orderBy: { createdAt: 'desc' },
            take: 40,
            select: { name: true, listsText: true, evidence: true },
          })
        : [],
      line.enquiry.clientId
        ? opsDb.enquiryLine.findMany({
            where: {
              enquiry: { clientId: line.enquiry.clientId, id: { not: line.enquiry.id } },
              equivalentsPolicy: { in: ['equivalents_allowed', 'exact_only'] },
            },
            select: { enquiryId: true, equivalentsPolicy: true },
          })
        : [],
    ])
    // Per past enquiry: did the client accept equivalents on any line?
    const byEnquiry = new Map<string, boolean>()
    for (const p of past)
      byEnquiry.set(
        p.enquiryId,
        (byEnquiry.get(p.enquiryId) ?? false) || p.equivalentsPolicy === 'equivalents_allowed'
      )
    const input: EquivalentInput = {
      enquiryId: line.enquiry.id,
      enquiryRef: line.enquiry.ref,
      lineId: line.id,
      lineNo: line.no,
      wording: line.description,
      make: line.requestedMake ?? (line.part?.brand || null),
      partNo: line.part?.partNo ?? null,
      partId: line.partId,
      notes: notes.map((n) => {
        const e = ((n.evidence ?? []) as Array<{ url?: string; quote?: string }>)[0]
        return {
          supplier: n.name,
          lists: n.listsText ?? '',
          url: e?.url ?? null,
          quote: e?.quote ?? null,
        }
      }),
      history: {
        accepted: [...byEnquiry.values()].filter(Boolean).length,
        decided: byEnquiry.size,
      },
      rfqSent: (line.tradeGroup?.rfqs ?? []).some(
        (r) => !['reserved', 'draft', 'awaiting_approval', 'released'].includes(r.status)
      ),
    }
    return {
      input,
      versions: {
        line: line.updatedAt.getTime(),
        policy: line.equivalentsPolicy,
        notes: notes.length,
      },
    }
  },

  async propose(input, ai) {
    const res = await ai.call({
      route: 'extract',
      purpose: 'research',
      system: SYSTEM_PARTS,
      user: decideEquivalentUser(input),
      zod: decideEquivalentSchema,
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
    // Only URLs that came from the research notes survive (the model never invents a page).
    const urls = new Set(input.notes.map((n) => n.url).filter(Boolean))
    const keep = (u: string) => urls.has(u)
    const model: DecideEquivalentOut = {
      notEquivalent: res.value.notEquivalent.filter((v) => keep(v.url) && v.partNo.trim()),
      exact: res.value.exact && keep(res.value.exact.url) ? res.value.exact : null,
      possibleEquivalents: res.value.possibleEquivalents.filter((p) => keep(p.url)),
      reasons: res.value.reasons,
    }
    const { accepted, decided } = input.history
    const suggested = decided > 0 && accepted * 2 >= decided ? 'equivalents' : 'exact'
    return {
      ok: true,
      out: { model, input, suggested },
      costUsd: res.costUsd,
      model: res.model,
      promptVersion: PROMPT_VERSION,
      callIds: res.callIds,
    }
  },

  async verify(out) {
    const checks: Check[] = [
      { label: 'Every variant has the page that shows it', status: 'pass' },
      out.model.exact
        ? { label: 'The exact part was found', status: 'pass', detail: out.model.exact.where }
        : {
            label: 'The exact part was found',
            status: 'warn',
            detail: 'No supplier page shows it yet',
          },
    ]
    if (out.input.rfqSent)
      checks.push({
        label: 'No RFQ sent for this line yet',
        status: 'warn',
        detail: 'The decision applies to new RFQs only',
      })
    return { out, checks, confidence: out.input.history.decided ? 'likely' : 'unsure' }
  },

  toProposal(v): ProposalDraft {
    const o = v.out
    const named =
      [o.input.make, o.input.partNo].filter(Boolean).join(' ') || `line ${o.input.lineNo}`
    const h = o.input.history
    const reasons = [
      ...o.model.reasons.slice(0, 2).map((text) => ({ text })),
      ...(h.decided
        ? [
            {
              text: `This client accepted equivalents on ${h.accepted} of ${h.decided} past enquir${h.decided === 1 ? 'y' : 'ies'}.`,
            },
          ]
        : [{ text: 'No past decision from this client on equivalents.' }]),
    ]
    const host = (u: string) => {
      try {
        return new URL(u).hostname.replace(/^www\./, '')
      } catch {
        return null
      }
    }
    return {
      headline: `Client asked for ${named}. Look for equivalents too?`,
      reasons,
      preview: {
        type: 'equivalence',
        equivalence: {
          lineId: o.input.lineId,
          lineNo: o.input.lineNo,
          enquiryRef: o.input.enquiryRef,
          wording: o.input.wording,
          sourceHref: `/enquiries/${o.input.enquiryRef}/files`,
          sourceLabel: 'Client RFQ',
          exact: o.model.exact
            ? {
                text: `${o.input.partNo ?? named} · same code`,
                where: o.model.exact.where,
                url: o.model.exact.url,
              }
            : null,
          variants: o.model.notEquivalent.map((x) => ({
            partNo: x.partNo,
            reason: x.reason,
            url: x.url,
            label: host(x.url),
          })),
          possible: o.model.possibleEquivalents.map((p) => ({
            text: p.description,
            where: p.where,
            url: p.url,
          })),
        },
      } as never,
      checks: v.checks,
      confidence: v.confidence,
      unsureAbout: null,
      options: [
        {
          key: 'equivalents',
          label: 'Yes, mark as alternatives',
          consequence:
            'Suppliers are asked for the named part and may offer equivalents; equivalents print as “Alternative” lines',
        },
        {
          key: 'exact',
          label: 'Exact brand only',
          consequence: `Only ${o.input.partNo ?? 'the named part'} is asked for; the RFQ says “no alternatives”`,
        },
        {
          key: 'ask_client',
          label: 'Ask the client',
          consequence: `Drafts a one-line question in the client’s thread. Only line ${o.input.lineNo} waits`,
        },
      ],
      onApproveText:
        'the decision is saved on the line and printed in the supplier RFQ brief. The NOT-equivalent variants go into the RFQ as “do not offer”.',
    }
  },

  async effect(tx, v, ctx) {
    const o = v.out
    const choice = (ctx.chosenOption ?? o.suggested) as 'equivalents' | 'exact' | 'ask_client'
    if (choice === 'ask_client') {
      const ev = actionRequestEvent({
        actionKey: 'ask_client_questions',
        subjectType: 'enquiry',
        subjectId: o.input.enquiryId,
        enquiryId: o.input.enquiryId,
        trigger: 'decide_equivalent',
        origin: 'live',
        sourceVersion: `equivalents:${o.input.lineId}:${ctx.actionId}`,
        hint: `Ask whether equivalents to ${o.input.make ?? ''} ${o.input.partNo ?? ''} are acceptable for line ${o.input.lineNo}; only that line waits.`.replace(
          /\s+/g,
          ' '
        ),
      })
      return {
        note: `Asking the client about equivalents for line ${o.input.lineNo}`,
        undoable: false,
        emit: [
          {
            name: ev.name,
            id: ev.id,
            data: JSON.parse(JSON.stringify(ev.data)) as EffectEvent['data'],
          },
        ],
      }
    }
    const policy = choice === 'equivalents' ? 'equivalents_allowed' : 'exact_only'
    const doNotOffer = [...new Set(o.model.notEquivalent.map((x) => x.partNo.trim()))]
    const before = await tx.enquiryLine.findUniqueOrThrow({
      where: { id: o.input.lineId },
      select: { equivalentsPolicy: true, doNotOfferPartNos: true },
    })
    await writeTracked(
      tx,
      {
        actor: ctx.decidedById ? { kind: 'user', id: ctx.decidedById } : { kind: 'assistant' },
        actionId: ctx.actionId,
        enquiryId: o.input.enquiryId,
        subjectType: 'enquiry_line',
        subjectId: o.input.lineId,
        changes: [
          {
            field: 'equivalentsPolicy',
            before: before.equivalentsPolicy,
            after: policy,
            kind: 'decision',
          },
          {
            field: 'doNotOfferPartNos',
            before: before.doNotOfferPartNos,
            after: doNotOffer,
            kind: 'decision',
          },
        ],
      },
      (t) =>
        t.enquiryLine.update({
          where: { id: o.input.lineId },
          data: {
            equivalentsPolicy: policy,
            doNotOfferPartNos: doNotOffer,
            equivalentsDecidedById: ctx.decidedById ?? null,
            equivalentsDecidedAt: new Date(),
          },
        })
    )
    // Part memory: each not-equivalent variant is a relation of the named part (stored once per pair, A < B).
    if (o.input.partNo) {
      const brand = o.input.make ?? ''
      const named = o.input.partId ?? (await ensurePart(tx, o.input.partNo, brand))
      for (const x of o.model.notEquivalent)
        await recordPartRelation(tx, {
          namedPartId: named,
          otherPartNo: x.partNo,
          brand,
          relation: 'not_equivalent',
          status: 'accepted',
          source: 'research',
          evidence: { reason: x.reason, url: x.url },
          decidedById: ctx.decidedById ?? null,
          actionId: ctx.actionId,
          enquiryId: o.input.enquiryId,
        })
    }
    return {
      note:
        policy === 'exact_only'
          ? `Line ${o.input.lineNo}: exact brand only`
          : `Line ${o.input.lineNo}: equivalents allowed as alternatives`,
      undoable: !o.input.rfqSent,
    }
  },

  async undo(tx, action) {
    const o = action.output
    await writeTracked(
      tx,
      {
        actor: { kind: 'assistant' },
        actionId: action.id,
        enquiryId: o.input.enquiryId,
        subjectType: 'enquiry_line',
        subjectId: o.input.lineId,
        changes: [
          { field: 'equivalentsPolicy', before: 'decided', after: 'unknown', kind: 'decision' },
        ],
      },
      (t) =>
        t.enquiryLine.update({
          where: { id: o.input.lineId },
          data: {
            equivalentsPolicy: 'unknown',
            doNotOfferPartNos: [],
            equivalentsDecidedById: null,
            equivalentsDecidedAt: null,
          },
        })
    )
  },
}

registerAction(definition)
export default definition
