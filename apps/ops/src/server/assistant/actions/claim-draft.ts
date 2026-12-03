import 'server-only'
import { opsDb } from '@indus/ops-db'
import { openClaimInTx } from '../../orders/exceptions/claims'
import { registerAction } from '../registry'
import type { ActionDefinition, Check, ProposalDraft } from '../types'

/**
 * #… claim draft (`claim_draft`, S28-T05, board 199; Careful: Draft and ask). A delivery accepted with remarks
 * (board 45) carries structured remarks per line: damage or shortage, a quantity and the note as written. Each
 * becomes one claim proposal: the line, the quantity and the note quoted verbatim (its source is the remark itself,
 * so nothing is paraphrased and nothing is Unsure), a suggested position (replace) and the back-to-back parties
 * that apply. No model and no amounts: costs are entered by a person on the claim page. Request: subject the
 * shipment; sourceVersion `<orderLineId>:<kind>`.
 */
interface Remark {
  orderLineId: string
  kind: 'damage' | 'shortage' | 'other'
  qty: number | null
  note: string
}
interface In {
  shipmentId: string
  shipmentLabel: string
  orderId: string
  orderRef: string
  enquiryId: string
  condition: string | null
  remark: Remark | null
  line: { lineNo: number; description: string; shippedQty: number | null } | null
  forwarder: string | null
  existing: string | null
}

async function gather(shipmentId: string, version: string): Promise<In> {
  const [orderLineId = '', kind = ''] = version.split(':')
  const s = await opsDb.shipment.findUniqueOrThrow({
    where: { id: shipmentId },
    select: {
      id: true,
      label: true,
      orderId: true,
      deliveryCondition: true,
      deliveryRemarks: true,
      forwarder: { select: { name: true } },
      order: { select: { ref: true, enquiryId: true } },
      lines: {
        where: { orderLineId },
        select: { qty: true, orderLine: { select: { lineNo: true, description: true } } },
      },
    },
  })
  const remark =
    ((s.deliveryRemarks ?? []) as unknown as Remark[]).find(
      (r) => r.orderLineId === orderLineId && r.kind === kind
    ) ?? null
  const line = s.lines[0] ?? null
  const existing = await opsDb.claim.findFirst({
    where: { shipmentId, orderLineId, status: { in: ['open', 'with_back_to_back'] } },
    select: { number: true },
  })
  return {
    shipmentId: s.id,
    shipmentLabel: s.label,
    orderId: s.orderId,
    orderRef: s.order.ref,
    enquiryId: s.order.enquiryId,
    condition: s.deliveryCondition,
    remark,
    line: line
      ? {
          lineNo: line.orderLine.lineNo,
          description: line.orderLine.description,
          shippedQty: Number(line.qty.toFixed(4)),
        }
      : null,
    forwarder: s.forwarder?.name ?? null,
    existing: existing?.number ?? null,
  }
}

const definition: ActionDefinition<In, In> = {
  key: 'claim_draft',
  group: 'orders',
  aiPurpose: 'draft',
  external: false,
  concurrencyGroup: 'orders',
  surface: 'review',

  estimate: () => ({ chars: 0, maxTokens: 0 }),

  async gather({ request }) {
    const input = await gather(request.subjectId, String(request.sourceVersion))
    return {
      input,
      versions: { condition: input.condition ?? '', existing: input.existing ?? '' },
    }
  },

  async currentVersions(request) {
    return (await this.gather({ request })).versions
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
    const r = out.remark
    const checks: Check[] = [
      r && out.line
        ? { label: 'The line is on the delivery note', status: 'pass' }
        : {
            label: 'The line is on the delivery note',
            status: 'fail',
            detail: 'Not on this shipment',
          },
      r?.qty != null && out.line?.shippedQty != null && r.qty > out.line.shippedQty
        ? {
            label: 'Quantity within what was shipped',
            status: 'fail',
            detail: `${r.qty} of ${out.line.shippedQty}`,
          }
        : { label: 'Quantity within what was shipped', status: 'pass' },
      out.existing
        ? { label: 'Not claimed already', status: 'fail', detail: out.existing }
        : { label: 'Not claimed already', status: 'pass' },
    ]
    const ok = checks.every((c) => c.status === 'pass')
    return {
      out,
      checks,
      confidence: ok ? 'sure' : 'unsure',
      ...(ok
        ? {}
        : { unsure: [{ field: 'claim', why: 'The remark cannot become a claim as it is' }] }),
    }
  },

  toProposal(v, input): ProposalDraft {
    const r = input.remark
    return {
      headline:
        `Open a claim on ${input.orderRef} line ${input.line?.lineNo ?? '?'}: ${r?.qty ?? ''} ${r?.kind ?? ''}`.replace(
          / {2,}/g,
          ' '
        ),
      reasons: [
        { text: `Shipment ${input.shipmentLabel} was accepted with a remark: “${r?.note ?? ''}”.` },
        { text: 'Suggested position: replace the affected quantity.' },
        ...(input.forwarder
          ? [{ text: `Back to back: the forwarder (${input.forwarder}), carrier liability.` }]
          : []),
      ],
      preview: null,
      checks: v.checks,
      confidence: v.confidence,
      onApproveText: 'Opens the claim on the order; nothing is sent.',
    }
  },

  async effect(tx, verified) {
    const i = verified.out
    if (!i.remark) return { note: 'Nothing to claim', undoable: false }
    const r = await openClaimInTx(tx, {
      orderId: i.orderId,
      shipmentId: i.shipmentId,
      orderLineId: i.remark.orderLineId,
      qty: i.remark.qty,
      description: i.remark.note,
      actor: { kind: 'assistant' },
    })
    return { note: `Claim ${r.number} opened`, undoable: false }
  },
}

registerAction(definition)
export default definition
