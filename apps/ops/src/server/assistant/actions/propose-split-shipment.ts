import 'server-only'
import { opsDb } from '@indus/ops-db'
import { splitOrRefuse, splitView, writeSplit, type SplitView } from '../../orders/shipments'
import { registerAction } from '../registry'
import type { ActionDefinition, ProposalDraft } from '../types'

/**
 * Split shipment (`propose_split_shipment`, S25-T05, board 72; Suggest in every mode). Raised when every freight
 * quote arrives late, or from the #29 slip decision: "Ship lines ahead". Approving it plans shipments A, B … with
 * their lines (computed in code, no model); the client's consent, when the documents are silent, is a separate
 * card (client_split_consent). Request: subject the order; sourceVersion `split:<reason>`.
 */
interface SplitInput {
  view: SplitView
  enquiryId: string
  planned: number
}

const definition: ActionDefinition<SplitInput, SplitInput> = {
  key: 'propose_split_shipment',
  group: 'orders',
  aiPurpose: 'draft',
  external: false,
  concurrencyGroup: 'orders',
  surface: 'review',

  estimate: () => ({ chars: 0, maxTokens: 0 }),

  async gather({ request }) {
    const o = await opsDb.order.findUniqueOrThrow({
      where: { id: request.subjectId },
      select: { ref: true, enquiryId: true },
    })
    const view = splitOrRefuse(await splitView(o.ref))
    return {
      input: { view, enquiryId: o.enquiryId, planned: view.planned.length },
      versions: { planned: String(view.planned.length) },
    }
  },

  async currentVersions(request) {
    const o = await opsDb.order.findUniqueOrThrow({
      where: { id: request.subjectId },
      select: { ref: true },
    })
    return { planned: String((await splitView(o.ref))?.planned.length ?? 0) }
  },

  async propose(input) {
    return {
      ok: true,
      out: input,
      costUsd: '0.000000',
      model: null,
      promptVersion: null,
      callIds: [],
    }
  },

  async verify(out) {
    const s = out.view.scenarios.split!
    return {
      out,
      checks: [
        {
          label: 'Shipment A arrives in time',
          status:
            s.shipments[0]!.delivered &&
            out.view.clientDate &&
            s.shipments[0]!.delivered <= out.view.clientDate
              ? 'pass'
              : 'warn',
        },
        {
          label:
            out.view.allowed.verdict === 'needs_client_consent'
              ? 'The client is asked first'
              : 'A part shipment is allowed',
          status: out.view.allowed.verdict === 'needs_client_consent' ? 'warn' : 'pass',
          detail: out.view.allowed.sentence,
        },
      ],
      confidence: 'likely',
    }
  },

  toProposal(v): ProposalDraft {
    const s = v.out.view.scenarios.split!
    return {
      headline: `Ship ${s.shipments[0]!.lineIds.length} lines ahead on ${v.out.view.ref}: split in ${s.shipments.length}`,
      reasons: [
        {
          text: `Together, the order arrives ${v.out.view.scenarios.together.lateDays ?? '?'} days after the client’s date.`,
        },
        {
          text: `Extra freight about USD ${s.deltaUsd.toLocaleString('en-US')}${s.marginDeltaPts !== null ? `, margin ${s.marginDeltaPts} pt` : ''}.`,
        },
      ],
      preview: null,
      checks: v.checks,
      confidence: v.confidence,
      onApproveText: 'Plans the shipments on the Freight tab; nothing is sent.',
    }
  },

  async effect(tx, verified, ctx) {
    await writeSplit(tx, verified.out.view, verified.out.enquiryId, null, ctx.actionId)
    return { note: 'Split planned', undoable: false }
  },

  outbound() {
    return null
  },
}

registerAction(definition)
export default definition
