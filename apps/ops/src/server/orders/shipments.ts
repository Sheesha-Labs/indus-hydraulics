import 'server-only'
import {
  partialShipmentAllowed,
  proposeSplitScenarios,
  readPartialTerm,
  splitDocumentPlan,
  type PartialVerdict,
  type SplitLine,
  type SplitScenarios,
} from '@indus/ops-core'
import { opsDb, Prisma } from '@indus/ops-db'
import { SafeError } from '../../lib/safe-message'
import { TX_OPTIONS } from '../../lib/tx-options'
import { requestAction } from '../assistant/request'
import { setActor, writeTracked } from '../assistant/write-tracked'
import { getSettings } from '../settings/get'
import { orderTerms } from './documents'
import { freightView } from './freight'

/**
 * Board 72 · split shipment (S25-T05). Ship the ready lines first to keep the client's date: the scenarios, the
 * planned shipments (A, B …) with their lines, who pays the extra freight (charge_client is the Owner's: it changes
 * the client's price), the client's consent when the client PO and the OA are silent (client_split_consent from
 * sales@), and "Keep together" until shipment A's collection date. Shipment A is not booked while consent is pending.
 */
type Actor = { id: string; role: 'owner' | 'helper' }
const key = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null)
const OPEN_SPLIT = ['planned'] as const

export interface SplitLineRow extends SplitLine {
  shipment: string | null
}
export interface SplitView {
  ref: string
  orderId: string
  clientDate: string | null
  transitDays: number
  lines: SplitLineRow[]
  scenarios: SplitScenarios
  /** The shipments already planned (a split proposed), A first. */
  planned: Array<{
    id: string
    label: string
    consent: string
    policy: string | null
    extraUsd: string | null
    mergeBackUntil: string | null
  }>
  allowed: ReturnType<typeof partialShipmentAllowed>
  plan: ReturnType<typeof splitDocumentPlan> | null
  recommendedPolicy: 'absorb' | 'charge_client'
  marginAfterSplitPct: number | null
  today: string
}

async function inputs(ref: string) {
  const o = await opsDb.order.findUnique({
    where: { ref },
    select: {
      id: true,
      ref: true,
      enquiryId: true,
      requiredDeliveryDate: true,
      partialShipment: true,
      advancePct: true,
      estimateAed: true,
      plannedFreightDays: true,
      lines: {
        orderBy: { lineNo: 'asc' },
        select: {
          id: true,
          lineNo: true,
          description: true,
          qty: true,
          amount: true,
          readyDate: true,
          supplierPoLines: {
            where: { supplierPo: { status: { not: 'cancelled' } } },
            select: {
              readyDate: true,
              supplierPo: {
                select: {
                  id: true,
                  number: true,
                  inspectionRequired: true,
                  readyDateCurrent: true,
                  readyDatePromised: true,
                  supplier: { select: { name: true } },
                },
              },
            },
          },
          shipmentLines: { select: { shipment: { select: { label: true, status: true } } } },
        },
      },
      shipments: {
        orderBy: { seq: 'asc' },
        select: {
          id: true,
          label: true,
          status: true,
          clientConsent: true,
          extraFreightPolicy: true,
          extraFreightAmount: true,
          mergeBackUntil: true,
        },
      },
    },
  })
  return o
}

export async function splitView(ref: string): Promise<SplitView | null> {
  const o = await inputs(ref)
  if (!o || !o.lines.length) return null
  const [fv, terms, [freight]] = await Promise.all([
    freightView(ref),
    orderTerms(o.id),
    getSettings(['freight'] as const),
  ])
  const selected = fv?.quotes.find((q) => q.status === 'selected') ?? null
  const transitDays =
    selected?.transitDays ?? o.plannedFreightDays ?? freight.defaultTransitDays.sea_lcl ?? 30
  const freightUsd = Number(selected?.comparableUsd ?? fv?.budget.usd ?? 0)
  const lines: SplitLineRow[] = o.lines.map((l) => {
    const pl = l.supplierPoLines[0]
    const ready = key(
      pl?.readyDate ??
        pl?.supplierPo.readyDateCurrent ??
        pl?.supplierPo.readyDatePromised ??
        l.readyDate
    )
    return {
      id: l.id,
      lineNo: l.lineNo,
      description: l.description,
      supplier: pl?.supplierPo.supplier.name ?? '—',
      qty: Number(l.qty),
      readyDate: ready,
      shipment:
        l.shipmentLines.find((s) => s.shipment.status !== 'cancelled')?.shipment.label ?? null,
    }
  })
  const est = (o.estimateAed ?? null) as {
    revenue?: string | number
    marginPct?: string | number
  } | null
  const usd = await opsDb.fxRate.findFirst({
    where: { currency: 'USD', rateDate: { lte: new Date() } },
    orderBy: [{ rateDate: 'desc' }, { fetchedAt: 'desc' }],
    select: { rateToAed: true },
  })
  const scenarios = proposeSplitScenarios({
    lines,
    transitDays,
    freightUsd,
    extraShipmentUsd: Math.round(freightUsd * (freight.extraShipmentPct / 100)),
    requiredDeliveryDate: key(o.requiredDeliveryDate),
    revenueUsd:
      est?.revenue != null && usd
        ? new Prisma.Decimal(est.revenue).div(usd.rateToAed).toNumber()
        : null,
  })
  const planned = o.shipments.filter((s) => s.status === 'planned')
  const pos = new Map<string, { number: string; labels: Set<string>; inspection: boolean }>()
  for (const l of o.lines)
    for (const pl of l.supplierPoLines) {
      const p = pos.get(pl.supplierPo.id) ?? {
        number: pl.supplierPo.number ?? 'PO',
        labels: new Set<string>(),
        inspection: pl.supplierPo.inspectionRequired,
      }
      const lab = lines.find((x) => x.id === l.id)?.shipment
      if (lab) p.labels.add(lab)
      pos.set(pl.supplierPo.id, p)
    }
  const allowed = partialShipmentAllowed({
    clientPo: o.partialShipment,
    oaTerms: readPartialTerm(terms.map((t) => `${t.label} ${t.text}`)),
    supplierPos: [...pos.values()].map((p) => ({
      number: p.number,
      splitsCollection: p.labels.size > 1,
    })),
  })
  const shipments =
    planned.length > 1
      ? planned.map((s) => ({
          label: s.label,
          lineIds: lines.filter((l) => l.shipment === s.label).map((l) => l.id),
          collect: null as string | null,
        }))
      : (scenarios.split?.shipments ?? null)
  const margin =
    est?.marginPct != null && scenarios.split?.marginDeltaPts != null
      ? Number(est.marginPct) + scenarios.split.marginDeltaPts
      : null
  return {
    ref: o.ref,
    orderId: o.id,
    clientDate: key(o.requiredDeliveryDate),
    transitDays,
    lines,
    scenarios,
    planned: planned.map((s) => ({
      id: s.id,
      label: s.label,
      consent: s.clientConsent,
      policy: s.extraFreightPolicy,
      extraUsd: s.extraFreightAmount?.toFixed(2) ?? null,
      mergeBackUntil: key(s.mergeBackUntil),
    })),
    allowed,
    plan: shipments
      ? splitDocumentPlan({
          shipments: shipments.map((s) => ({
            ...s,
            collect:
              scenarios.split?.shipments.find((x) => x.label === s.label)?.collect ?? s.collect,
          })),
          plBase: 'PL',
          dnBase: 'DN',
          inspectionRequired: [...pos.values()].some((p) => p.inspection),
          advancePct: o.advancePct ? Number(o.advancePct) : null,
        })
      : null,
    recommendedPolicy: margin === null || margin >= 12 ? 'absorb' : 'charge_client',
    marginAfterSplitPct: margin,
    today: new Date().toISOString().slice(0, 10),
  }
}

/** "Propose split" (or the #29 slip card's "Ship lines ahead", or every freight quote late): plan A, B … */
export async function proposeSplit(by: Actor | null, ref: string): Promise<number> {
  const v = splitOrRefuse(await splitView(ref))
  const o = await opsDb.order.findUniqueOrThrow({
    where: { id: v.orderId },
    select: { enquiryId: true },
  })
  await opsDb.$transaction(async (tx) => {
    await setActor(tx, by ? { kind: 'user', id: by.id } : { kind: 'assistant' })
    await writeSplit(tx, v, o.enquiryId, by, null)
  }, TX_OPTIONS)
  return v.scenarios.split!.shipments.length
}

/** The refusals before a split is written (read outside any transaction). */
export function splitOrRefuse(v: SplitView | null): SplitView {
  if (!v) throw new SafeError('That order has no lines.')
  if (v.planned.length > 1) throw new SafeError('A split is already proposed.')
  if (!v.scenarios.split)
    throw new SafeError('Nothing to split: every line arrives in time, or none does.')
  if (v.allowed.verdict === 'not_allowed')
    throw new SafeError('A part shipment is not allowed by the client PO or the OA.')
  return v
}

/** Write the planned shipments of a split view, in the caller's transaction (proposeSplit, propose_split_shipment). */
export async function writeSplit(
  tx: Prisma.TransactionClient,
  v: SplitView,
  enquiryId: string,
  by: Actor | null,
  actionId: string | null
): Promise<void> {
  const split = v.scenarios.split!
  const consent: 'pending' | 'not_needed' =
    v.allowed.verdict === 'needs_client_consent' ? 'pending' : 'not_needed'
  {
    const existing = await tx.shipment.findMany({
      where: { orderId: v.orderId },
      select: { id: true, label: true, status: true },
    })
    if (existing.some((s) => s.status !== 'planned'))
      throw new SafeError('A shipment is already booked; split the rest from the Freight tab.')
    await tx.shipment.deleteMany({ where: { id: { in: existing.map((s) => s.id) } } })
    const mergeBackUntil = split.shipments[0]!.collect
    for (const [n, s] of split.shipments.entries()) {
      await tx.shipment.create({
        data: {
          orderId: v.orderId,
          label: s.label,
          seq: n + 1,
          status: 'planned',
          plannedCollectAt: s.collect ? new Date(`${s.collect}T00:00:00Z`) : null,
          eta: s.delivered ? new Date(`${s.delivered}T00:00:00Z`) : null,
          clientConsent: consent,
          mergeBackUntil: mergeBackUntil ? new Date(`${mergeBackUntil}T00:00:00Z`) : null,
          ...(n > 0
            ? {
                extraFreightAmount: new Prisma.Decimal(s.freightUsd),
                extraFreightCcy: 'USD',
                extraFreightPolicy: v.recommendedPolicy,
              }
            : {}),
          lines: {
            create: s.lineIds.map((id) => ({
              orderLineId: id,
              qty: new Prisma.Decimal(v.lines.find((l) => l.id === id)!.qty),
            })),
          },
        },
      })
    }
    await writeTracked(
      tx,
      {
        actor: by ? { kind: 'user', id: by.id } : { kind: 'assistant' },
        actionId,
        enquiryId,
        subjectType: 'order',
        subjectId: v.orderId,
        changes: [
          {
            field: 'split',
            before: null,
            after: split.shipments.map((s) => `${s.label}:${s.lineIds.length}`).join(' '),
            kind: 'decision',
          },
        ],
        note: `Split proposed in ${split.shipments.length}; +USD ${split.deltaUsd} freight${consent === 'pending' ? '; the client is asked first' : ''}`,
      },
      async () => undefined
    )
  }
}

/** Move a line to another planned shipment (the Segmented A | B per row). */
export async function assignLineToShipment(
  by: Actor,
  i: { orderRef: string; orderLineId: string; label: string }
): Promise<void> {
  await opsDb.$transaction(async (tx) => {
    await setActor(tx, { kind: 'user', id: by.id })
    const o = await tx.order.findUnique({
      where: { ref: i.orderRef },
      select: { id: true, enquiryId: true },
    })
    if (!o) throw new SafeError('That order was not found.')
    const ships = await tx.shipment.findMany({
      where: { orderId: o.id, status: { in: [...OPEN_SPLIT] } },
      select: { id: true, label: true },
    })
    const to = ships.find((s) => s.label === i.label)
    if (!to) throw new SafeError('Only a planned shipment takes lines.')
    const line = await tx.orderLine.findFirst({
      where: { id: i.orderLineId, orderId: o.id },
      select: { qty: true },
    })
    if (!line) throw new SafeError('That line is not on this order.')
    const from = await tx.shipmentLine.findFirst({
      where: { orderLineId: i.orderLineId, shipmentId: { in: ships.map((s) => s.id) } },
      select: { shipmentId: true },
    })
    await writeTracked(
      tx,
      {
        actor: { kind: 'user', id: by.id },
        enquiryId: o.enquiryId,
        subjectType: 'order_line',
        subjectId: i.orderLineId,
        changes: [
          {
            field: 'shipment',
            before: ships.find((s) => s.id === from?.shipmentId)?.label ?? null,
            after: i.label,
            kind: 'other',
          },
        ],
      },
      async (t) => {
        if (from)
          await t.shipmentLine.delete({
            where: {
              shipmentId_orderLineId: { shipmentId: from.shipmentId, orderLineId: i.orderLineId },
            },
          })
        await t.shipmentLine.create({
          data: { shipmentId: to.id, orderLineId: i.orderLineId, qty: line.qty },
        })
      }
    )
  }, TX_OPTIONS)
}

/** Who pays the extra freight. Charging the client changes its price: the Owner's alone. */
export async function setExtraFreightPolicy(
  by: Actor,
  i: { shipmentId: string; policy: 'absorb' | 'charge_client' }
): Promise<void> {
  if (i.policy === 'charge_client' && by.role !== 'owner')
    throw new SafeError('Charging the client the extra freight is Krishan’s call.')
  await opsDb.$transaction(async (tx) => {
    await setActor(tx, { kind: 'user', id: by.id })
    const s = await tx.shipment.findUnique({
      where: { id: i.shipmentId },
      select: { extraFreightPolicy: true, status: true, order: { select: { enquiryId: true } } },
    })
    if (!s || s.status !== 'planned') throw new SafeError('Only a planned shipment is changed.')
    await writeTracked(
      tx,
      {
        actor: { kind: 'user', id: by.id },
        enquiryId: s.order.enquiryId,
        subjectType: 'shipment',
        subjectId: i.shipmentId,
        changes: [
          {
            field: 'extraFreightPolicy',
            before: s.extraFreightPolicy,
            after: i.policy,
            kind: 'decision',
          },
        ],
      },
      (t) =>
        t.shipment.update({ where: { id: i.shipmentId }, data: { extraFreightPolicy: i.policy } })
    )
  }, TX_OPTIONS)
}

/** "Send to client": client_split_consent drafts the request from sales@ (Draft and ask). */
export async function sendSplitConsent(by: Actor, ref: string): Promise<void> {
  const o = await opsDb.order.findUnique({
    where: { ref },
    select: {
      id: true,
      enquiryId: true,
      shipments: { where: { status: 'planned' }, select: { clientConsent: true } },
    },
  })
  if (!o) throw new SafeError('That order was not found.')
  if (o.shipments.length < 2) throw new SafeError('Propose the split first.')
  if (!o.shipments.some((s) => s.clientConsent === 'pending'))
    throw new SafeError('The client’s consent is not needed or already recorded.')
  await requestAction({
    actionKey: 'client_split_consent',
    subjectType: 'order',
    subjectId: o.id,
    enquiryId: o.enquiryId,
    trigger: 'person',
    origin: 'live',
    sourceVersion: `consent:${Date.now()}`,
    requestedById: by.id,
  })
}

/** The client's answer, confirmed by a person. A refusal keeps the order together (logged). */
export async function recordClientConsent(
  by: Actor,
  i: { orderRef: string; consent: 'given' | 'refused'; sourceMessageId: string | null }
): Promise<void> {
  const o = await opsDb.order.findUnique({
    where: { ref: i.orderRef },
    select: { id: true, enquiryId: true },
  })
  if (!o) throw new SafeError('That order was not found.')
  await opsDb.$transaction(async (tx) => {
    await setActor(tx, { kind: 'user', id: by.id })
    const { count } = await tx.shipment.updateMany({
      where: { orderId: o.id, status: 'planned', clientConsent: 'pending' },
      data: { clientConsent: i.consent, consentRecordedAt: new Date() },
    })
    if (!count) throw new SafeError('No consent is waiting on this order.')
    await writeTracked(
      tx,
      {
        actor: { kind: 'user', id: by.id },
        enquiryId: o.enquiryId,
        subjectType: 'order',
        subjectId: o.id,
        changes: [
          { field: 'clientConsent', before: 'pending', after: i.consent, kind: 'decision' },
        ],
        note:
          i.consent === 'refused'
            ? 'The client declined the part shipment: kept together'
            : 'The client accepted the part shipment',
      },
      async () => undefined
    )
    if (i.consent === 'refused') await mergeIn(tx, o.id, o.enquiryId, by, true)
  }, TX_OPTIONS)
}

/** "Keep together": B … merged back into A; refused after A's collection date. */
export async function mergeShipments(by: Actor, ref: string): Promise<void> {
  const o = await opsDb.order.findUnique({ where: { ref }, select: { id: true, enquiryId: true } })
  if (!o) throw new SafeError('That order was not found.')
  await opsDb.$transaction(async (tx) => {
    await setActor(tx, { kind: 'user', id: by.id })
    await mergeIn(tx, o.id, o.enquiryId, by, false)
  }, TX_OPTIONS)
}

async function mergeIn(
  tx: Prisma.TransactionClient,
  orderId: string,
  enquiryId: string,
  by: Actor,
  declined: boolean
): Promise<void> {
  const ships = await tx.shipment.findMany({
    where: { orderId },
    orderBy: { seq: 'asc' },
    select: { id: true, label: true, status: true, mergeBackUntil: true },
  })
  const a = ships[0]
  if (!a || ships.length < 2) throw new SafeError('The order ships together already.')
  if (ships.some((s) => s.status !== 'planned'))
    throw new SafeError('A shipment is already booked.')
  const until = key(a.mergeBackUntil)
  if (!declined && until && until < new Date().toISOString().slice(0, 10))
    throw new SafeError(`Shipment B could be merged back until ${until}.`)
  const rest = ships.slice(1).map((s) => s.id)
  const moving = await tx.shipmentLine.findMany({
    where: { shipmentId: { in: rest } },
    select: { orderLineId: true, qty: true },
  })
  await writeTracked(
    tx,
    {
      actor: { kind: 'user', id: by.id },
      enquiryId,
      subjectType: 'order',
      subjectId: orderId,
      changes: [
        {
          field: 'split',
          before: ships.map((s) => s.label).join(' '),
          after: null,
          kind: 'decision',
        },
      ],
      note: declined ? 'Kept together: the client declined' : 'Kept together',
    },
    async (t) => {
      await t.shipment.deleteMany({ where: { id: { in: rest } } })
      if (moving.length)
        await t.shipmentLine.createMany({
          data: moving.map((m) => ({ shipmentId: a.id, orderLineId: m.orderLineId, qty: m.qty })),
          skipDuplicates: true,
        })
      await t.shipment.update({
        where: { id: a.id },
        data: { clientConsent: 'not_needed', mergeBackUntil: null },
      })
      await t.assistantAction.updateMany({
        where: {
          actionKey: 'client_split_consent',
          subjectId: orderId,
          state: { in: ['proposed', 'later'] },
        },
        data: { state: 'cancelled' },
      })
    }
  )
}

/** S25-T04's booking guard: shipment A is not booked while the client's consent to the split is pending. */
export async function consentPending(orderId: string): Promise<boolean> {
  return (
    (await opsDb.shipment.count({
      where: { orderId, status: 'planned', clientConsent: 'pending' },
    })) > 0
  )
}

export type { PartialVerdict }
