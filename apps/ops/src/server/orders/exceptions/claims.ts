import 'server-only'
import {
  assertClaimTransition,
  claimNetCost,
  claimNumber,
  insurerBlocked,
  type ClaimStatus,
  type OrderExceptionStatus,
} from '@indus/ops-core'
import { opsDb, Prisma } from '@indus/ops-db'
import { SafeError } from '../../../lib/safe-message'
import { TX_OPTIONS } from '../../../lib/tx-options'
import { requestAction } from '../../assistant/request'
import { setActor, writeTracked } from '../../assistant/write-tracked'
import { clientThread } from '../../enquiry/client-thread'
import { getSettings } from '../../settings/get'
import {
  decideInTx,
  draftExceptionEmail,
  openException,
  resolveException,
  type ExceptionEmailDraft,
} from './service'

/**
 * Board 199 · Claims (S28-T05). A delivery "accepted with remarks" (board 45) leaves structured remarks per line
 * (damage, shortage, other; quantity; the note as written). Each damage or shortage remark becomes a claim
 * (claim_draft, Draft and ask, or opened by a person from the page): "CL-<order>-<nn>", the line, the quantity and
 * the remark quoted as written. Indus takes a position with the client (replace, repair, credit note, reject) and
 * claims back to back from the forwarder, the insurer (refused when the excess is at least the loss) or the
 * supplier (when packing is in question). Closing the claim writes its net cost (ops-core `claimNetCost`) as an
 * order cost "Claim CL-…", so the deal's profit (board 73) moves.
 *
 * Emails go through order_exception_email: to the forwarder or insurer from purchase@ in a new thread, to the
 * supplier in the PO thread (nothing that identifies the client: checked again at proposal and send), and the
 * position letter to the client from sales@ (no supplier or forwarder named).
 *
 * (decision) claim_draft reads the structured remarks in code; the model reading of a client's claim letter is not
 * built (as the S24-S26 document readings): a person adds what the letter says to the description.
 * (decision) A credit-note position is recorded and listed for Money (P21, board 203); no credit note is drafted here.
 */
type By = { id: string; role?: 'owner' | 'helper' }
type Actor = { kind: 'user'; id: string } | { kind: 'assistant' } | { kind: 'system' }
type Tx = Prisma.TransactionClient
export type ClaimPosition = 'accept_replace' | 'repair' | 'credit_note' | 'reject'
export type ClaimPartyKind = 'forwarder' | 'insurer' | 'supplier'

const POSITION_REASON: Record<ClaimPosition, string> = {
  accept_replace: 'Damage noted on the delivery note; replace the affected quantity.',
  repair: 'The damage can be repaired; repair at Indus’s cost and recover it.',
  credit_note: 'The client keeps the goods; credit the affected value.',
  reject: 'The remark does not support a claim.',
}

/* ------------------------------------------------------------------ open ------------------------------------- */

export async function openClaimInTx(
  tx: Tx,
  i: {
    orderId: string
    shipmentId: string | null
    orderLineId: string
    qty: number | null
    description: string
    actor: Actor
  }
): Promise<{ claimId: string; exceptionId: string; number: string }> {
  const o = await tx.order.findUniqueOrThrow({
    where: { id: i.orderId },
    select: { ref: true, enquiryId: true, lines: { select: { id: true, qty: true } } },
  })
  const line = o.lines.find((l) => l.id === i.orderLineId)
  if (!line) throw new SafeError('That line is not on this order.')
  if (i.qty != null && (i.qty <= 0 || line.qty.lt(i.qty)))
    throw new SafeError('The quantity is more than the line holds.')
  const existing = await tx.claim.findFirst({
    where: {
      orderId: i.orderId,
      orderLineId: i.orderLineId,
      shipmentId: i.shipmentId,
      status: { in: ['open', 'with_back_to_back'] },
    },
    select: { id: true, number: true },
  })
  if (existing) {
    const ex = await tx.orderException.findFirst({
      where: { kind: 'claim', subjectId: existing.id },
      select: { id: true },
    })
    return { claimId: existing.id, exceptionId: ex!.id, number: existing.number ?? '' }
  }
  const n = (await tx.claim.count({ where: { orderId: i.orderId } })) + 1
  const number = claimNumber(o.ref, n)
  const claim = await tx.claim.create({
    data: {
      number,
      orderId: i.orderId,
      shipmentId: i.shipmentId,
      orderLineId: i.orderLineId,
      qtyAffected: i.qty != null ? new Prisma.Decimal(i.qty) : null,
      description: i.description.trim(),
    },
    select: { id: true },
  })
  const exceptionId = await openException(tx, {
    orderId: i.orderId,
    kind: 'claim',
    subjectType: 'claim',
    subjectId: claim.id,
    trigger: 'pod_remarks',
    title: `Claim ${number} · ${/short/i.test(i.description) ? 'shortage' : 'transit damage'}`,
    actor: i.actor,
  })
  return { claimId: claim.id, exceptionId, number }
}

export async function openClaim(
  by: By,
  i: {
    orderRef: string
    shipmentId: string | null
    orderLineId: string
    qty: number | null
    description: string
  }
): Promise<string> {
  const o = await opsDb.order.findUnique({ where: { ref: i.orderRef }, select: { id: true } })
  if (!o) throw new SafeError('That order was not found.')
  if (i.description.trim().length < 3) throw new SafeError('Describe the damage or shortage.')
  return opsDb.$transaction(async (tx) => {
    await setActor(tx, { kind: 'user', id: by.id })
    return (
      await openClaimInTx(tx, {
        orderId: o.id,
        shipmentId: i.shipmentId,
        orderLineId: i.orderLineId,
        qty: i.qty,
        description: i.description,
        actor: { kind: 'user', id: by.id },
      })
    ).exceptionId
  }, TX_OPTIONS)
}

/** The remarks of a shipment that a claim can come from (damage or shortage), each once. */
export async function claimableRemarks(orderId: string) {
  const ships = await opsDb.shipment.findMany({
    where: { orderId, deliveryCondition: { not: null } },
    select: { id: true, label: true, deliveryCondition: true, deliveryRemarks: true },
  })
  return ships.flatMap((s) =>
    (
      (s.deliveryRemarks ?? []) as Array<{
        orderLineId: string
        kind: 'damage' | 'shortage' | 'other'
        qty: number | null
        note: string
      }>
    )
      .filter((r) => r.kind !== 'other')
      .map((r) => ({ shipmentId: s.id, shipmentLabel: s.label, ...r }))
  )
}

/* ------------------------------------------------------------------ load ------------------------------------- */

async function loadClaim(exceptionId: string) {
  const e = await opsDb.orderException.findUnique({
    where: { id: exceptionId },
    select: { id: true, kind: true, status: true, subjectId: true, orderId: true, enquiryId: true },
  })
  if (!e || e.kind !== 'claim' || !e.subjectId) throw new SafeError('That claim was not found.')
  const c = await opsDb.claim.findUniqueOrThrow({
    where: { id: e.subjectId },
    select: {
      id: true,
      number: true,
      status: true,
      description: true,
      qtyAffected: true,
      indusPosition: true,
      replacementCost: true,
      replacementCcy: true,
      netCostAed: true,
      shipmentId: true,
      orderLineId: true,
      shipment: {
        select: {
          label: true,
          forwarderId: true,
          forwarder: { select: { name: true } },
          deliveredAt: true,
          podDocumentId: true,
        },
      },
      orderLine: {
        select: {
          id: true,
          lineNo: true,
          description: true,
          clientPartNo: true,
          rate: true,
          supplierPoLines: {
            where: { cancelledAt: null },
            take: 1,
            select: {
              unitPrice: true,
              supplierPo: {
                select: {
                  id: true,
                  number: true,
                  currency: true,
                  supplierId: true,
                  supplier: { select: { name: true } },
                  contact: { select: { firstName: true, email: true } },
                },
              },
            },
          },
        },
      },
      parties: {
        orderBy: { kind: 'asc' },
        select: {
          id: true,
          kind: true,
          companyId: true,
          company: { select: { name: true } },
          amountClaimed: true,
          currency: true,
          status: true,
          note: true,
        },
      },
    },
  })
  return { e, c }
}

async function fxNow(currencies: string[]) {
  const out: Record<string, string> = {}
  for (const ccy of new Set(currencies.filter((x) => x && x !== 'AED'))) {
    const r = await opsDb.fxRate.findFirst({
      where: { currency: ccy },
      orderBy: { rateDate: 'desc' },
      select: { rateToAed: true },
    })
    if (r) out[ccy] = r.rateToAed.toFixed(10)
  }
  return out
}

async function moveClaim(
  tx: Tx,
  claimId: string,
  from: ClaimStatus,
  to: ClaimStatus,
  by: By,
  enquiryId: string,
  ctx: { reason?: string | null; partiesSettled?: boolean } = {},
  data: Prisma.ClaimUncheckedUpdateInput = {}
) {
  assertClaimTransition(from, to, ctx)
  await writeTracked(
    tx,
    {
      actor: { kind: 'user', id: by.id },
      enquiryId,
      subjectType: 'claim',
      subjectId: claimId,
      changes: [{ field: 'status', before: from, after: to, kind: 'status' }],
      note: ctx.reason ?? null,
    },
    (t) => t.claim.update({ where: { id: claimId }, data: { ...data, status: to } })
  )
}

/* ------------------------------------------------------------------ view ------------------------------------- */

export interface ClaimView {
  orderRef: string
  exceptionId: string | null
  status: OrderExceptionStatus | null
  remarks: Awaited<ReturnType<typeof claimableRemarks>>
  claim: {
    id: string
    number: string | null
    status: ClaimStatus
    description: string
    qty: string | null
    position: ClaimPosition | null
    positionReason: string | null
    shipmentLabel: string | null
    deliveredAt: string | null
    line: { lineNo: number; description: string; clientPartNo: string | null } | null
    replacement: { amount: string; currency: string } | null
    netCostAed: string | null
  } | null
  parties: Array<{
    id: string | null
    kind: ClaimPartyKind
    name: string | null
    basis: string
    blocked: string | null
    amount: string | null
    currency: string | null
    status: string | null
  }>
  costs: {
    replacementAed: string | null
    claimedAed: string | null
    netIfAcceptedAed: string | null
  }
  client: { contactName: string | null; contactEmail: string | null; clientPo: string }
  emails: Array<ExceptionEmailDraft & { state: string | null }>
}

export async function claimView(orderRef: string): Promise<ClaimView | null> {
  const o = await opsDb.order.findUnique({
    where: { ref: orderRef },
    select: { id: true, ref: true, enquiryId: true, clientPoNumber: true },
  })
  if (!o) return null
  const [ex, remarks, thread] = await Promise.all([
    opsDb.orderException.findMany({
      where: { orderId: o.id, kind: 'claim' },
      orderBy: { createdAt: 'desc' },
      select: { id: true, status: true, effects: true },
    }),
    claimableRemarks(o.id),
    clientThread(o.enquiryId),
  ])
  const pick = ex.find((x) => ['open', 'decided'].includes(x.status)) ?? ex[0] ?? null
  const base: ClaimView = {
    orderRef: o.ref,
    exceptionId: null,
    status: null,
    remarks,
    claim: null,
    parties: [],
    costs: { replacementAed: null, claimedAed: null, netIfAcceptedAed: null },
    client: {
      contactName: thread.contact?.firstName ?? null,
      contactEmail: thread.contact?.email ?? null,
      clientPo: o.clientPoNumber,
    },
    emails: [],
  }
  if (!pick) return base
  const { c } = await loadClaim(pick.id)
  const [[settings], actions] = await Promise.all([
    getSettings(['exceptions'] as const),
    opsDb.assistantAction.findMany({
      where: { actionKey: 'order_exception_email', subjectId: pick.id },
      orderBy: { createdAt: 'desc' },
      select: { state: true, inputs: true },
    }),
  ])
  const po = c.orderLine?.supplierPoLines[0]?.supplierPo ?? null
  const fx = await fxNow([c.replacementCcy ?? '', ...c.parties.map((p) => p.currency ?? '')])
  const toAed = (amount: Prisma.Decimal | null, ccy: string | null) =>
    amount == null || !ccy
      ? null
      : ccy === 'AED'
        ? amount.toFixed(4)
        : fx[ccy]
          ? amount.mul(fx[ccy]!).toFixed(4)
          : null
  const replacementAed = toAed(c.replacementCost, c.replacementCcy)
  const claimed = c.parties.filter((p) => p.amountClaimed != null)
  const claimedAed = claimed.length
    ? claimed
        .reduce(
          (n, p) => n.add(new Prisma.Decimal(toAed(p.amountClaimed, p.currency) ?? '0')),
          new Prisma.Decimal(0)
        )
        .toFixed(4)
    : null
  const netIf =
    c.replacementCost != null && c.replacementCcy
      ? claimNetCost({
          cost: { amount: c.replacementCost.toFixed(4), currency: c.replacementCcy },
          recoveries: claimed.map((p) => ({
            amount: p.amountClaimed!.toFixed(4),
            currency: p.currency ?? 'AED',
          })),
          excessAed: null,
          fx,
        }).netAed
      : null
  const party = (kind: ClaimPartyKind) => c.parties.find((p) => p.kind === kind) ?? null
  const packing = /pack|crate|box|pallet/i.test(c.description)
  const options: ClaimView['parties'] = []
  const fwd = party('forwarder')
  if (c.shipment?.forwarderId || fwd)
    options.push({
      id: fwd?.id ?? null,
      kind: 'forwarder',
      name: fwd?.company?.name ?? c.shipment?.forwarder?.name ?? null,
      basis: 'Carrier liability; damage noted on the delivery note',
      blocked: null,
      amount: fwd?.amountClaimed?.toFixed(2) ?? null,
      currency: fwd?.currency ?? null,
      status: fwd?.status ?? null,
    })
  const ins = party('insurer')
  options.push({
    id: ins?.id ?? null,
    kind: 'insurer',
    name: ins?.company?.name ?? null,
    basis: `Cargo policy at ${settings.cargoInsurancePct}% of the invoice value`,
    blocked: insurerBlocked(replacementAed, settings.cargoInsuranceExcessAed),
    amount: ins?.amountClaimed?.toFixed(2) ?? null,
    currency: ins?.currency ?? null,
    status: ins?.status ?? null,
  })
  const sup = party('supplier')
  if (packing || sup)
    options.push({
      id: sup?.id ?? null,
      kind: 'supplier',
      name: sup?.company?.name ?? po?.supplier.name ?? null,
      basis: 'Packing in question',
      blocked: po ? null : 'No supplier PO on this line',
      amount: sup?.amountClaimed?.toFixed(2) ?? null,
      currency: sup?.currency ?? null,
      status: sup?.status ?? null,
    })
  const emails =
    ((ex.find((x) => x.id === pick.id)?.effects ?? {}) as { emails?: ExceptionEmailDraft[] })
      .emails ?? []
  return {
    ...base,
    exceptionId: pick.id,
    status: pick.status as OrderExceptionStatus,
    claim: {
      id: c.id,
      number: c.number,
      status: c.status as ClaimStatus,
      description: c.description,
      qty: c.qtyAffected?.toFixed(0) ?? null,
      position: (c.indusPosition as ClaimPosition | null) ?? null,
      positionReason: c.indusPosition ? POSITION_REASON[c.indusPosition as ClaimPosition] : null,
      shipmentLabel: c.shipment?.label ?? null,
      deliveredAt: c.shipment?.deliveredAt?.toISOString().slice(0, 10) ?? null,
      line: c.orderLine
        ? {
            lineNo: c.orderLine.lineNo,
            description: c.orderLine.description,
            clientPartNo: c.orderLine.clientPartNo,
          }
        : null,
      replacement:
        c.replacementCost != null && c.replacementCcy
          ? { amount: c.replacementCost.toFixed(2), currency: c.replacementCcy }
          : null,
      netCostAed: c.netCostAed?.toFixed(2) ?? null,
    },
    parties: options,
    costs: { replacementAed, claimedAed, netIfAcceptedAed: netIf },
    emails: emails.map((d) => ({
      ...d,
      state:
        actions.find((a) => (a.inputs as { purpose?: string } | null)?.purpose === d.purpose)
          ?.state ?? null,
    })),
  }
}

/* ------------------------------------------------------------------ decide ----------------------------------- */

/** Indus's position with the client; accept_replace drafts the replacement supplier PO (#28, the Owner approves). */
export async function setClaimPosition(
  by: By,
  i: {
    exceptionId: string
    position: ClaimPosition
    replacementCost: string | null
    currency: string | null
    reason: string | null
  }
): Promise<void> {
  const { e, c } = await loadClaim(i.exceptionId)
  if (e.status !== 'open') throw new SafeError('The position is already taken.')
  if (i.position === 'reject' && !i.reason?.trim())
    throw new SafeError('Say why the claim is rejected.')
  if (i.replacementCost != null && !/^\d+(?:\.\d{1,4})?$/.test(i.replacementCost))
    throw new SafeError('Enter the cost as a number.')
  const po = c.orderLine?.supplierPoLines[0] ?? null
  let replacementPoId: string | null = null
  await opsDb.$transaction(async (tx) => {
    await setActor(tx, { kind: 'user', id: by.id })
    await writeTracked(
      tx,
      {
        actor: { kind: 'user', id: by.id },
        enquiryId: e.enquiryId,
        subjectType: 'claim',
        subjectId: c.id,
        changes: [{ field: 'indusPosition', before: null, after: i.position, kind: 'decision' }],
        note: i.reason?.trim() || null,
      },
      (t) =>
        t.claim.update({
          where: { id: c.id },
          data: {
            indusPosition: i.position,
            ...(i.replacementCost
              ? {
                  replacementCost: new Prisma.Decimal(i.replacementCost),
                  replacementCcy: (i.currency ?? 'AED').toUpperCase(),
                }
              : {}),
          },
        })
    )
    if (i.position === 'accept_replace' && po && c.qtyAffected) {
      const unit = po.unitPrice
      replacementPoId = (
        await tx.supplierPo.create({
          data: {
            orderId: e.orderId,
            supplierId: po.supplierPo.supplierId,
            contactId: null,
            currency: po.supplierPo.currency,
            total: unit.mul(c.qtyAffected),
            holdUntilClientAdvance: false,
            lines: {
              create: [
                {
                  orderLineId: c.orderLine!.id,
                  position: 1,
                  description: `Replacement · ${c.orderLine!.description}`,
                  qty: c.qtyAffected,
                  unitPrice: unit,
                  amount: unit.mul(c.qtyAffected),
                },
              ],
            },
          },
          select: { id: true },
        })
      ).id
    }
    if (i.position === 'reject')
      await moveClaim(tx, c.id, c.status as ClaimStatus, 'rejected', by, e.enquiryId, {
        reason: i.reason,
      })
    await decideInTx(tx, by, {
      exceptionId: e.id,
      optionKey: i.position,
      inputs: { reason: i.reason?.trim() || null, replacementPoId },
      effects: null,
    })
  }, TX_OPTIONS)
  if (replacementPoId)
    await requestAction({
      actionKey: 'supplier_pos',
      subjectType: 'supplier_po',
      subjectId: replacementPoId,
      enquiryId: e.enquiryId,
      trigger: 'person',
      origin: 'live',
      sourceVersion: 'po:v0',
      requestedById: by.id,
    })
}

/** A back-to-back claim on the forwarder, insurer or supplier: its row, then its email. */
export async function openBackToBack(
  by: By,
  i: {
    exceptionId: string
    kind: ClaimPartyKind
    companyId: string | null
    amount: string
    currency: string
  }
): Promise<string> {
  const { e, c } = await loadClaim(i.exceptionId)
  if (!['open', 'decided'].includes(e.status)) throw new SafeError('That claim is closed.')
  if (!/^\d+(?:\.\d{1,4})?$/.test(i.amount)) throw new SafeError('Enter the amount as a number.')
  if (c.parties.some((p) => p.kind === i.kind)) throw new SafeError('That claim is already open.')
  const [settings] = await getSettings(['exceptions'] as const)
  const fx = await fxNow([c.replacementCcy ?? ''])
  const lossAed =
    c.replacementCost && c.replacementCcy
      ? c.replacementCcy === 'AED'
        ? c.replacementCost.toFixed(4)
        : fx[c.replacementCcy]
          ? c.replacementCost.mul(fx[c.replacementCcy]!).toFixed(4)
          : null
      : null
  if (i.kind === 'insurer') {
    const blocked = insurerBlocked(lossAed, settings.cargoInsuranceExcessAed)
    if (blocked) throw new SafeError(blocked)
  }
  const companyId =
    i.kind === 'forwarder'
      ? (i.companyId ?? c.shipment?.forwarderId ?? null)
      : i.kind === 'supplier'
        ? (c.orderLine?.supplierPoLines[0]?.supplierPo.supplierId ?? null)
        : i.companyId
  return opsDb.$transaction(async (tx) => {
    await setActor(tx, { kind: 'user', id: by.id })
    const row = await tx.claimParty.create({
      data: {
        claimId: c.id,
        kind: i.kind,
        companyId,
        amountClaimed: new Prisma.Decimal(i.amount),
        currency: i.currency.toUpperCase(),
      },
      select: { id: true },
    })
    if (c.status === 'open') await moveClaim(tx, c.id, 'open', 'with_back_to_back', by, e.enquiryId)
    return row.id
  }, TX_OPTIONS)
}

/** Draft the back-to-back email to one party (purchase@; nothing that identifies the client). */
export async function draftClaimEmail(
  by: By,
  i: { exceptionId: string; kind: ClaimPartyKind }
): Promise<void> {
  const { e, c } = await loadClaim(i.exceptionId)
  const p = c.parties.find((x) => x.kind === i.kind)
  if (!p) throw new SafeError('Open that claim first.')
  const po = c.orderLine?.supplierPoLines[0]?.supplierPo ?? null
  let to: string | null = null
  let name: string | null = null
  if (i.kind === 'supplier') {
    to = po?.contact?.email ?? null
    name = po?.contact?.firstName ?? null
  } else if (p.companyId) {
    const contact = await opsDb.contact.findFirst({
      where: { companyId: p.companyId, status: 'active', email: { not: null } },
      orderBy: [{ isPreferred: 'desc' }],
      select: { email: true, firstName: true },
    })
    to = contact?.email ?? null
    name = contact?.firstName ?? null
  }
  if (!to) throw new SafeError('No email for that party on file.')
  const what = `${c.qtyAffected ? `${c.qtyAffected.toFixed(0)} × ` : ''}${c.orderLine?.description ?? 'the goods'}`
  const amount = `${p.currency} ${p.amountClaimed?.toFixed(2) ?? ''}`
  const body = [
    `Dear ${name ?? 'Sir or Madam'},`,
    i.kind === 'supplier'
      ? `Under our PO ${po?.number ?? ''}, ${what} arrived damaged; the packing is in question. The remark on delivery reads: “${c.description}”. We claim ${amount} for the replacement and ask for your packing record.`
      : i.kind === 'forwarder'
        ? `Shipment ${c.shipment?.label ?? ''}${c.shipment?.deliveredAt ? `, delivered ${c.shipment.deliveredAt.toISOString().slice(0, 10)}` : ''}: ${what} arrived damaged. The remark on the delivery note reads: “${c.description}”. We hold you liable and claim ${amount}. The signed delivery note, photos and the commercial invoice follow.`
        : `We notify a cargo claim for ${what}, damaged in transit. The remark on delivery reads: “${c.description}”. We claim ${amount} under the policy; the delivery note, photos and the commercial invoice follow.`,
    `Our reference ${c.number ?? ''}.`,
    'Kind regards,',
  ]
    .join('\n\n')
    .replace(/ {2,}/g, ' ')
  await draftExceptionEmail(
    e.id,
    {
      purpose: `claim:${i.kind}`,
      mailbox: 'purchase',
      supplierPoId: i.kind === 'supplier' ? (po?.id ?? null) : null,
      to: [to],
      subject: `Claim ${c.number ?? ''}`.trim(),
      body,
      kind:
        i.kind === 'forwarder'
          ? 'forwarder_claim'
          : i.kind === 'insurer'
            ? 'insurer_claim'
            : 'supplier_claim',
      statesClientAmount: false,
    },
    by.id ?? null
  )
}

/** The position letter to the client (sales@): no supplier or forwarder named, no costs. */
export async function draftClaimClientLetter(by: By, exceptionId: string): Promise<void> {
  const { e, c } = await loadClaim(exceptionId)
  if (!c.indusPosition) throw new SafeError('Take a position first.')
  const o = await opsDb.order.findUniqueOrThrow({
    where: { id: e.orderId },
    select: { clientPoNumber: true, enquiryId: true },
  })
  const thread = await clientThread(o.enquiryId)
  if (!thread.contact?.email) throw new SafeError('The client has no email on file.')
  const what = `${c.qtyAffected ? `${c.qtyAffected.toFixed(0)} × ` : ''}${c.orderLine?.description.toLowerCase() ?? 'the goods'} on line ${c.orderLine?.lineNo ?? ''}`
  const sentence: Record<ClaimPosition, string> = {
    accept_replace: `We accept your claim on ${what} and will replace the affected quantity; we will confirm the delivery date.`,
    repair: `We accept your claim on ${what} and will arrange the repair at our cost; we will confirm when it is done.`,
    credit_note: `We accept your claim on ${what}; a credit note for the affected value follows.`,
    reject: `We have reviewed your claim on ${what}. The goods were delivered in accordance with the order, and we are unable to accept it.`,
  }
  await draftExceptionEmail(
    e.id,
    {
      purpose: 'client_position',
      mailbox: 'sales',
      supplierPoId: null,
      to: [thread.contact.email],
      subject: `Your claim ${c.number ?? ''} · order ${o.clientPoNumber}`,
      body: [
        `Dear ${thread.contact.firstName ?? 'Sir or Madam'},`,
        sentence[c.indusPosition as ClaimPosition],
        'Kind regards,',
      ].join('\n\n'),
      kind: 'delivery_update',
      statesClientAmount: false,
    },
    by.id
  )
}

/** A party's answer: resolved with the amount agreed, or rejected (offer the insurer next). */
export async function recordPartyOutcome(
  by: By,
  i: {
    exceptionId: string
    partyId: string
    outcome: 'resolved' | 'rejected'
    amountAgreed: string | null
  }
): Promise<void> {
  const { e, c } = await loadClaim(i.exceptionId)
  const p = c.parties.find((x) => x.id === i.partyId)
  if (!p) throw new SafeError('That claim was not found.')
  if (p.status !== 'open') throw new SafeError('That claim already has an outcome.')
  if (i.amountAgreed != null && !/^\d+(?:\.\d{1,4})?$/.test(i.amountAgreed))
    throw new SafeError('Enter the amount as a number.')
  await opsDb.$transaction(async (tx) => {
    await setActor(tx, { kind: 'user', id: by.id })
    await writeTracked(
      tx,
      {
        actor: { kind: 'user', id: by.id },
        enquiryId: e.enquiryId,
        subjectType: 'claim',
        subjectId: c.id,
        changes: [{ field: `party.${p.kind}`, before: 'open', after: i.outcome, kind: 'status' }],
      },
      (t) =>
        t.claimParty.update({
          where: { id: p.id },
          data: {
            status: i.outcome,
            ...(i.outcome === 'resolved' && i.amountAgreed
              ? { amountClaimed: new Prisma.Decimal(i.amountAgreed) }
              : {}),
            ...(i.outcome === 'rejected' ? { amountClaimed: new Prisma.Decimal(0) } : {}),
          },
        })
    )
  }, TX_OPTIONS)
}

/**
 * Close the claim: the net cost (replacement less what was recovered, plus the excess when the insurer paid) is
 * written to the claim and as an order cost "Claim CL-…", so profit (board 73) moves; the exception resolves.
 */
export async function closeClaim(by: By, exceptionId: string): Promise<string> {
  const { e, c } = await loadClaim(exceptionId)
  if (!c.indusPosition) throw new SafeError('Take a position first.')
  if (c.status === 'resolved' || c.status === 'withdrawn')
    throw new SafeError('That claim is closed.')
  const [settings] = await getSettings(['exceptions'] as const)
  const recovered = c.parties.filter((p) => p.status === 'resolved' && p.amountClaimed)
  const insurerPaid = recovered.some((p) => p.kind === 'insurer')
  const fx = await fxNow([c.replacementCcy ?? '', ...recovered.map((p) => p.currency ?? '')])
  const net = claimNetCost({
    cost:
      c.indusPosition !== 'reject' && c.replacementCost && c.replacementCcy
        ? { amount: c.replacementCost.toFixed(4), currency: c.replacementCcy }
        : null,
    recoveries: recovered.map((p) => ({
      amount: p.amountClaimed!.toFixed(4),
      currency: p.currency ?? 'AED',
    })),
    excessAed:
      insurerPaid && settings.cargoInsuranceExcessAed != null
        ? String(settings.cargoInsuranceExcessAed)
        : null,
    fx,
  })
  if (net.missingFx.length)
    throw new SafeError(`No exchange rate for ${net.missingFx.join(', ')} yet.`)
  const settled = c.parties.every((p) => p.status !== 'open')
  await opsDb.$transaction(async (tx) => {
    await setActor(tx, { kind: 'user', id: by.id })
    if (c.status !== 'rejected')
      await moveClaim(
        tx,
        c.id,
        c.status as ClaimStatus,
        'resolved',
        by,
        e.enquiryId,
        { partiesSettled: settled },
        { netCostAed: new Prisma.Decimal(net.netAed), resolvedAt: new Date() }
      )
    else
      await tx.claim.update({
        where: { id: c.id },
        data: { netCostAed: new Prisma.Decimal(net.netAed), resolvedAt: new Date() },
      })
    await tx.orderCost.create({
      data: {
        orderId: e.orderId,
        kind: 'other',
        label: `Claim ${c.number ?? ''}`.trim(),
        actualAmount: new Prisma.Decimal(net.netAed),
        actualCurrency: 'AED',
        actualAed: new Prisma.Decimal(net.netAed),
        bookedAt: new Date(),
      },
    })
    if (e.status === 'open')
      await decideInTx(tx, by, {
        exceptionId: e.id,
        optionKey: c.indusPosition!,
        inputs: {},
        effects: null,
      })
    await resolveException(tx, e.id, { kind: 'user', id: by.id })
  }, TX_OPTIONS)
  return net.netAed
}
