import 'server-only'
import {
  arrivalVsClient,
  cargoFacts,
  freightBudget,
  latestReadyDate,
  marginAfterFreight,
  normaliseFreightQuote,
  recommendFreight,
  usdPerUnit,
  convertAt,
  type CargoFacts,
  type CargoPickupInput,
  type FreightComponent,
  type FreightIncludes,
} from '@indus/ops-core'
import { opsDb, Prisma } from '@indus/ops-db'
import { SafeError } from '../../lib/safe-message'
import { TX_OPTIONS } from '../../lib/tx-options'
import { requestAction } from '../assistant/request'
import { setActor, writeTracked } from '../assistant/write-tracked'
import { getSettings } from '../settings/get'

/**
 * Freight (S25-T03, T04; boards 43). Forwarders are asked from purchase@, one new thread each (#request_freight_quotes,
 * forwarder_request identifier mode); what they quote is recorded per forwarder, converted to USD at the CBUAE rate of
 * the quote's date and made comparable (missing insurance at freight.missingInsurancePct of the cargo value, other
 * gaps from a rate card or "not priced"); each is judged on arrival against the client's date, on cost against the
 * budget and on the margin after freight against the 12% floor. Booking is an approved email (book_freight), refused
 * while an inspection hold pauses freight and, below the floor, the Owner's alone.
 *
 * (decision) As with the S24 acknowledgements and S25 certificates, the model reading of forwarder quotes
 * (capture_freight_quote's extractor) is not built in this sprint: a person enters the quote; every figure is
 * computed here.
 */
const key = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null)
const today = () => new Date().toISOString().slice(0, 10)
const MODES = ['sea_lcl', 'sea_fcl', 'air_consolidation', 'air_express', 'road', 'courier'] as const
export type QuoteMode = (typeof MODES)[number]
export const MODE_WORD: Record<QuoteMode | 'client_collection', string> = {
  sea_lcl: 'Sea LCL',
  sea_fcl: 'Sea FCL',
  air_consolidation: 'Air consol',
  air_express: 'Air express',
  road: 'Road',
  courier: 'Courier',
  client_collection: 'Client collects',
}

async function rateOn(
  currency: string,
  date: string
): Promise<{ aedPerUnit: string; rateDate: string } | null> {
  if (currency === 'AED') return { aedPerUnit: '1.0000000000', rateDate: date }
  const r = await opsDb.fxRate.findFirst({
    where: { currency, rateDate: { lte: new Date(`${date}T00:00:00Z`) } },
    orderBy: [{ rateDate: 'desc' }, { fetchedAt: 'desc' }],
    select: { rateToAed: true, rateDate: true },
  })
  return r ? { aedPerUnit: r.rateToAed.toFixed(10), rateDate: key(r.rateDate)! } : null
}

async function cargoFor(orderId: string): Promise<{ facts: CargoFacts; valueUsd: string | null }> {
  const pos = await opsDb.supplierPo.findMany({
    where: { orderId, status: { notIn: ['draft', 'awaiting_approval', 'cancelled'] } },
    orderBy: { createdAt: 'asc' },
    select: {
      id: true,
      currency: true,
      total: true,
      readyDateCurrent: true,
      readyDatePromised: true,
      supplier: { select: { city: true, country: true } },
    },
  })
  const lists = pos.length
    ? await opsDb.document.findMany({
        where: {
          kind: 'supplier_packing_list',
          direction: 'received',
          subjectType: 'supplier_po',
          subjectId: { in: pos.map((p) => p.id) },
        },
        orderBy: { createdAt: 'desc' },
        select: { subjectId: true, extractedFields: true },
      })
    : []
  const usd = await rateOn('USD', today())
  const pickups: CargoPickupInput[] = []
  let valueOk = !!usd
  let value = new Prisma.Decimal(0)
  for (const [n, p] of pos.entries()) {
    const pl = lists.find((l) => l.subjectId === p.id)?.extractedFields as
      | {
          cases?: number
          grossKg?: number
          volumeM3?: number
          hsCodes?: string[]
          dangerousGoods?: boolean
        }
      | undefined
    const r = await rateOn(p.currency, today())
    const v =
      r && usd
        ? convertAt(
            p.total.toFixed(4),
            usdPerUnit(p.currency, { aedPerUnit: r.aedPerUnit, quoteUnit: 1 }, usd.aedPerUnit)
          )
        : null
    if (v === null) valueOk = false
    else value = value.add(v)
    pickups.push({
      label: String.fromCharCode(65 + n),
      origin: { city: p.supplier.city, country: p.supplier.country },
      readyDate: key(p.readyDateCurrent ?? p.readyDatePromised),
      cases: pl?.cases ?? null,
      grossKg: pl?.grossKg ?? null,
      volumeM3: pl?.volumeM3 ?? null,
      hsCodes: pl?.hsCodes ?? [],
      valueUsd: v === null ? null : Number(v), // display only; the insurance figure uses the exact total below
      source: pl ? 'packing_list' : null,
      dangerousGoods: pl?.dangerousGoods ?? null,
    })
  }
  return { facts: cargoFacts(pickups), valueUsd: valueOk && pos.length ? value.toFixed(2) : null }
}

export interface FreightQuoteRow {
  id: string
  forwarderId: string
  forwarder: string
  forwarderRef: string | null
  mode: string
  route: string | null
  transitDays: number | null
  arrives: string | null
  spareDays: number | null
  amount: string
  currency: string
  amountUsd: string | null
  comparableUsd: string | null
  vsBudgetUsd: string | null
  includes: FreightIncludes
  added: Array<{ component: FreightComponent; usd: string | null; basis: string }>
  incomplete: boolean
  validUntil: string | null
  expired: boolean
  fx: { aedPerUnit: string; rateDate: string } | null
  status: string
  bookedAt: string | null
  margin: { pct: string; deltaPct: string | null; floorBreach: boolean } | null
}

export interface FreightView {
  ref: string
  orderId: string
  incoterm: string | null
  deliveryPoint: string | null
  clientDate: string | null
  pausedReason: string | null
  cargo: CargoFacts
  cargoValueUsd: string | null
  budget: { usd: string | null; basis: string | null; pct: string | null }
  quotes: FreightQuoteRow[]
  recommended: { id: string | null; reasons: string[] }
  requests: Array<{ id: string; forwarder: string; status: string; replyBy: string | null }>
  today: string
}

interface EstimateAed {
  revenue?: string | number
  supplier?: string | number
  freight?: string | number
  duty?: string | number
  inspection?: string | number
  bank?: string | number
  marginPct?: string | number
}

export async function freightView(ref: string): Promise<FreightView | null> {
  const o = await opsDb.order.findUnique({
    where: { ref },
    select: {
      id: true,
      ref: true,
      incoterm: true,
      deliveryPoint: true,
      requiredDeliveryDate: true,
      estimateAed: true,
      freightBookingPausedAt: true,
      freightBookingPausedReason: true,
      freightQuotes: {
        where: { status: { not: 'rejected' } },
        orderBy: { createdAt: 'asc' },
        include: { forwarder: { select: { name: true } } },
      },
    },
  })
  if (!o) return null
  const [{ facts, valueUsd }, usd, requests] = await Promise.all([
    cargoFor(o.id),
    rateOn('USD', today()),
    opsDb.freightRequest.findMany({ where: { orderId: o.id }, orderBy: { createdAt: 'asc' } }),
  ])
  const names = requests.length
    ? new Map(
        (
          await opsDb.company.findMany({
            where: { id: { in: requests.map((r) => r.forwarderId) } },
            select: { id: true, name: true },
          })
        ).map((c) => [c.id, c.name])
      )
    : new Map<string, string>()
  const est = (o.estimateAed ?? null) as EstimateAed | null
  const s = (v: string | number | undefined) => (v === undefined || v === null ? null : String(v))
  const usdRate = usd?.aedPerUnit ?? null
  const budget = usdRate
    ? freightBudget({
        estimateFreightAed: s(est?.freight),
        supplierCostAed: s(est?.supplier),
        usdAedPerUnit: usdRate,
      })
    : { usd: null, basis: null }
  const D = (v: string | number | undefined | null) => new Prisma.Decimal(v ?? 0)
  const supplierUsd = usdRate && est?.supplier != null ? D(est.supplier).div(usdRate) : null
  const clientDate = key(o.requiredDeliveryDate)
  const readyDates = facts.pickups
    .map((p) => p.readyDate)
    .filter((d): d is string => !!d)
    .sort()
  const ready = readyDates.at(-1) ?? null
  const now = today()
  const quotes: FreightQuoteRow[] = o.freightQuotes.map((q) => {
    const a = arrivalVsClient({
      readyDate: ready,
      transitDays: q.transitDays,
      etaDate: key(q.etaDate),
      requiredDeliveryDate: clientDate,
    })
    const validUntil = key(q.validUntil)
    const comparable = q.comparableUsd?.toFixed(2) ?? null
    const landedEx =
      est?.revenue != null
        ? (['supplier', 'duty', 'inspection', 'bank'] as const).reduce(
            (sum, k) => sum.add(D(est[k])),
            D(0)
          )
        : null
    const margin =
      est?.revenue != null && comparable && usdRate && landedEx !== null
        ? marginAfterFreight({
            revenueAed: D(est.revenue).toFixed(4),
            landedExFreightAed: landedEx.toFixed(4),
            freightAed: D(comparable).mul(usdRate).toFixed(4),
            estimateMarginPct: s(est.marginPct),
          })
        : null
    return {
      id: q.id,
      forwarderId: q.forwarderId,
      forwarder: q.forwarder.name,
      forwarderRef: q.forwarderRef,
      mode: q.mode,
      route: q.route,
      transitDays: q.transitDays,
      arrives: a.arrives,
      spareDays: a.spareDays,
      amount: q.amount.toFixed(2),
      currency: q.currency,
      amountUsd: q.amountUsd?.toFixed(2) ?? null,
      comparableUsd: comparable,
      vsBudgetUsd: comparable && budget.usd ? D(comparable).sub(budget.usd).toFixed(2) : null,
      includes: (q.includes ?? {}) as FreightIncludes,
      added: (q.addedComponents ?? []) as FreightQuoteRow['added'],
      incomplete: ((q.addedComponents ?? []) as FreightQuoteRow['added']).some(
        (x) => x.basis === 'not_priced'
      ),
      validUntil,
      expired: !!validUntil && validUntil < now,
      fx:
        q.fxAedPerUnit && q.fxRateDate
          ? { aedPerUnit: q.fxAedPerUnit.toFixed(10), rateDate: key(q.fxRateDate)! }
          : null,
      status: q.status,
      bookedAt: q.bookedAt?.toISOString() ?? null,
      margin,
    }
  })
  return {
    ref: o.ref,
    orderId: o.id,
    incoterm: o.incoterm,
    deliveryPoint: o.deliveryPoint,
    clientDate,
    pausedReason: o.freightBookingPausedAt
      ? (o.freightBookingPausedReason ?? 'Inspection hold')
      : null,
    cargo: facts,
    cargoValueUsd: valueUsd,
    budget: {
      ...budget,
      pct:
        budget.basis === 'fallback_4pct'
          ? '4'
          : budget.usd && supplierUsd
            ? D(budget.usd).div(supplierUsd).mul(100).toFixed(1)
            : null,
    },
    quotes,
    recommended: recommendFreight(
      quotes
        .filter((q) => q.comparableUsd)
        .map((q) => ({
          id: q.id,
          comparableUsd: q.comparableUsd!,
          spareDays: q.spareDays,
          validUntil: q.validUntil,
          transitDays: q.transitDays,
          incomplete: q.incomplete,
        })),
      now
    ),
    requests: requests.map((r) => ({
      id: r.id,
      forwarder: names.get(r.forwarderId) ?? 'Forwarder',
      status: r.status,
      replyBy: key(r.replyBy),
    })),
    today: now,
  }
}

/** Board 43 "Request quotes from n forwarders": one freight_request and one #request_freight_quotes draft each. */
export async function requestFreightQuotes(
  by: { id: string },
  i: { orderRef: string; forwarderIds: string[] }
): Promise<number> {
  const o = await opsDb.order.findUnique({
    where: { ref: i.orderRef },
    select: { id: true, enquiryId: true, stage: true },
  })
  if (!o) throw new SafeError('That order was not found.')
  if (['cancelled', 'shipped', 'delivered', 'invoiced', 'paid', 'closed'].includes(o.stage))
    throw new SafeError('Freight is requested before the order ships.')
  const fwd = await opsDb.company.findMany({
    where: { id: { in: i.forwarderIds }, isForwarder: true, archivedAt: null },
    select: {
      id: true,
      contacts: {
        where: { email: { not: null }, archivedAt: null },
        orderBy: { createdAt: 'asc' },
        take: 1,
        select: { id: true },
      },
    },
  })
  if (fwd.length !== i.forwarderIds.length)
    throw new SafeError('Pick forwarders from the directory.')
  const ids = await opsDb.$transaction(async (tx) => {
    await setActor(tx, { kind: 'user', id: by.id })
    const out: string[] = []
    for (const f of fwd) {
      const existing = await tx.freightRequest.findFirst({
        where: { orderId: o.id, forwarderId: f.id, shipmentId: null },
        select: { id: true, status: true },
      })
      if (existing && ['draft', 'sent'].includes(existing.status)) {
        out.push(existing.id)
        continue
      }
      const row = existing
        ? await tx.freightRequest.update({
            where: { id: existing.id },
            data: { status: 'draft', replyBy: null, contactId: f.contacts[0]?.id ?? null },
            select: { id: true },
          })
        : await tx.freightRequest.create({
            data: { orderId: o.id, forwarderId: f.id, contactId: f.contacts[0]?.id ?? null },
            select: { id: true },
          })
      out.push(row.id)
    }
    return out
  }, TX_OPTIONS)
  for (const id of ids)
    await requestAction({
      actionKey: 'request_freight_quotes',
      subjectType: 'order',
      subjectId: o.id,
      enquiryId: o.enquiryId,
      trigger: 'person',
      origin: 'live',
      sourceVersion: `request:${id}`,
      requestedById: by.id,
    })
  return ids.length
}

export interface CaptureInput {
  orderRef: string
  forwarderId: string
  forwarderRef: string | null
  mode: QuoteMode
  route: string | null
  transitDays: number | null
  etaDate: string | null
  amount: string
  currency: string
  includes: FreightIncludes
  validUntil: string | null
  quoteDate: string
}

/** Record what a forwarder quoted (a person enters it): the FX of its date locked, made comparable in USD. */
export async function captureFreightQuote(by: { id: string }, i: CaptureInput): Promise<string> {
  const o = await opsDb.order.findUnique({
    where: { ref: i.orderRef },
    select: { id: true, enquiryId: true },
  })
  if (!o) throw new SafeError('That order was not found.')
  const fwd = await opsDb.company.findUnique({
    where: { id: i.forwarderId },
    select: { isForwarder: true },
  })
  if (!fwd?.isForwarder) throw new SafeError('Mark the company as a forwarder first.')
  if (!/^\d+(?:\.\d{1,4})?$/.test(i.amount)) throw new SafeError('Enter the amount as a number.')
  const currency = i.currency.toUpperCase()
  const [rate, usd, [freight], { valueUsd }] = await Promise.all([
    rateOn(currency, i.quoteDate),
    rateOn('USD', i.quoteDate),
    getSettings(['freight'] as const),
    cargoFor(o.id),
  ])
  if (!rate || !usd)
    throw new SafeError(`No ${!rate ? currency : 'USD'} rate on or before ${i.quoteDate}.`)
  const n = normaliseFreightQuote({
    amount: i.amount,
    currency,
    rate:
      currency === 'AED' || currency === 'USD'
        ? null
        : { aedPerUnit: rate.aedPerUnit, quoteUnit: 1 },
    usdAedPerUnit: usd.aedPerUnit,
    includes: i.includes,
    cargoValueUsd: valueUsd,
    insurancePct: String(freight.missingInsurancePct),
  })
  return opsDb.$transaction(async (tx) => {
    await setActor(tx, { kind: 'user', id: by.id })
    const req = await tx.freightRequest.findFirst({
      where: {
        orderId: o.id,
        forwarderId: i.forwarderId,
        status: { in: ['sent', 'no_reply', 'draft'] },
      },
      select: { id: true },
    })
    const q = await tx.freightQuote.create({
      data: {
        orderId: o.id,
        forwarderId: i.forwarderId,
        forwarderRef: i.forwarderRef?.trim() || null,
        mode: i.mode,
        route: i.route?.trim() || null,
        transitDays: i.transitDays,
        etaDate: i.etaDate ? new Date(`${i.etaDate}T00:00:00Z`) : null,
        amount: new Prisma.Decimal(i.amount),
        currency,
        amountUsd: new Prisma.Decimal(n.amountUsd),
        includes: i.includes as Prisma.InputJsonValue,
        validUntil: i.validUntil ? new Date(`${i.validUntil}T00:00:00Z`) : null,
        status: 'received',
        requestId: req?.id ?? null,
        fxRateDate: new Date(`${rate.rateDate}T00:00:00Z`),
        fxAedPerUnit: new Prisma.Decimal(rate.aedPerUnit),
        addedComponents: n.added as unknown as Prisma.InputJsonValue,
        comparableUsd: new Prisma.Decimal(n.comparableUsd),
      },
      select: { id: true },
    })
    if (req) await tx.freightRequest.update({ where: { id: req.id }, data: { status: 'quoted' } })
    await writeTracked(
      tx,
      {
        actor: { kind: 'user', id: by.id },
        enquiryId: o.enquiryId,
        subjectType: 'order',
        subjectId: o.id,
        changes: [
          {
            field: 'freight_quote',
            before: null,
            after: `${currency} ${i.amount} · USD ${n.comparableUsd} comparable`,
            kind: 'other',
          },
        ],
        note: `Freight quote recorded; ${currency} at AED ${rate.aedPerUnit} on ${rate.rateDate}`,
      },
      async () => undefined
    )
    return q.id
  }, TX_OPTIONS)
}

/** A forwarder declined to quote. */
export async function declineFreightRequest(by: { id: string }, requestId: string): Promise<void> {
  await opsDb.$transaction(async (tx) => {
    await setActor(tx, { kind: 'user', id: by.id })
    const { count } = await tx.freightRequest.updateMany({
      where: { id: requestId, status: { in: ['draft', 'sent', 'no_reply'] } },
      data: { status: 'declined' },
    })
    if (!count) throw new SafeError('That request is already closed.')
  }, TX_OPTIONS)
}

/** Board 43: choose a quote (the others stay received); the order's latest ready date follows its transit days. */
export async function selectFreightQuote(by: { id: string }, quoteId: string): Promise<void> {
  await opsDb.$transaction(async (tx) => {
    await setActor(tx, { kind: 'user', id: by.id })
    const q = await tx.freightQuote.findUnique({
      where: { id: quoteId },
      select: {
        orderId: true,
        status: true,
        transitDays: true,
        order: { select: { enquiryId: true, requiredDeliveryDate: true, latestReadyDate: true } },
      },
    })
    if (!q || q.status === 'rejected') throw new SafeError('That quote was not found.')
    await tx.freightQuote.updateMany({
      where: { orderId: q.orderId, status: 'selected', id: { not: quoteId } },
      data: { status: 'received', selectedById: null },
    })
    const latest =
      q.order.requiredDeliveryDate && q.transitDays !== null
        ? latestReadyDate(key(q.order.requiredDeliveryDate)!, q.transitDays)
        : null
    await writeTracked(
      tx,
      {
        actor: { kind: 'user', id: by.id },
        enquiryId: q.order.enquiryId,
        subjectType: 'order',
        subjectId: q.orderId,
        changes: [
          { field: 'freight_quote_selected', before: null, after: quoteId, kind: 'decision' },
          ...(latest
            ? [
                {
                  field: 'latestReadyDate',
                  before: key(q.order.latestReadyDate),
                  after: latest,
                  kind: 'other' as const,
                },
              ]
            : []),
        ],
      },
      async (t) => {
        await t.freightQuote.update({
          where: { id: quoteId },
          data: { status: 'selected', selectedById: by.id },
        })
        if (latest)
          await t.order.update({
            where: { id: q.orderId },
            data: { latestReadyDate: new Date(`${latest}T00:00:00Z`) },
          })
      }
    )
  }, TX_OPTIONS)
}

/**
 * Board 43 "Book": refused while an inspection hold pauses freight, for an expired quote, and — below the 12% floor
 * — for anyone but the Owner, who must say why. Otherwise #book_freight drafts the booking (Draft and ask).
 */
export async function bookFreight(
  by: { id: string; role: 'owner' | 'helper' },
  i: { orderRef: string; quoteId: string; reason: string | null }
): Promise<void> {
  const v = await freightView(i.orderRef)
  if (!v) throw new SafeError('That order was not found.')
  const q = v.quotes.find((x) => x.id === i.quoteId)
  if (!q) throw new SafeError('That quote was not found.')
  if (v.pausedReason) throw new SafeError(`Freight booking is paused: ${v.pausedReason}.`)
  if (
    await opsDb.shipment.count({
      where: { orderId: v.orderId, status: 'planned', clientConsent: 'pending' },
    })
  )
    throw new SafeError(
      'The client has not accepted the part shipment yet: shipment A waits for their answer.'
    )
  if (q.bookedAt) throw new SafeError('This quote is already booked.')
  if (q.expired)
    throw new SafeError(
      `This quote expired on ${q.validUntil}. Ask ${q.forwarder.split(/\s+/)[0]} to revalidate.`
    )
  if (q.margin?.floorBreach) {
    if (by.role !== 'owner')
      throw new SafeError(
        `The margin after freight is ${q.margin.pct}%, below the 12% floor: Krishan books this one.`
      )
    if (!i.reason?.trim()) throw new SafeError('Say why this freight is booked below the floor.')
  }
  if (q.status !== 'selected') await selectFreightQuote(by, q.id)
  const o = await opsDb.order.findUniqueOrThrow({
    where: { id: v.orderId },
    select: { enquiryId: true },
  })
  await requestAction({
    actionKey: 'book_freight',
    subjectType: 'order',
    subjectId: v.orderId,
    enquiryId: o.enquiryId,
    trigger: 'person',
    origin: 'live',
    sourceVersion: `book:${q.id}:${Date.now()}`,
    requestedById: by.id,
  })
}

/** book_freight's effect: the quote booked and the order's shipment (A, created if none) booked with it. */
export async function markFreightBooked(
  tx: Prisma.TransactionClient,
  quoteId: string,
  actionId: string
): Promise<void> {
  const q = await tx.freightQuote.findUniqueOrThrow({
    where: { id: quoteId },
    select: {
      orderId: true,
      forwarderId: true,
      mode: true,
      order: { select: { enquiryId: true } },
    },
  })
  await writeTracked(
    tx,
    {
      actor: { kind: 'assistant' },
      actionId,
      enquiryId: q.order.enquiryId,
      subjectType: 'order',
      subjectId: q.orderId,
      changes: [{ field: 'freight_booked', before: null, after: quoteId, kind: 'decision' }],
      note: 'Freight booked',
    },
    async (t) => {
      await t.freightQuote.update({
        where: { id: quoteId },
        data: { bookedAt: new Date(), status: 'selected' },
      })
      const planned = await t.shipment.findMany({
        where: { orderId: q.orderId, status: 'planned' },
        select: { id: true },
      })
      if (planned.length)
        await t.shipment.updateMany({
          where: { id: { in: planned.map((s) => s.id) } },
          data: {
            forwarderId: q.forwarderId,
            freightQuoteId: quoteId,
            mode: q.mode,
            status: 'booked',
          },
        })
      else if (!(await t.shipment.count({ where: { orderId: q.orderId } })))
        await t.shipment.create({
          data: {
            orderId: q.orderId,
            label: 'A',
            seq: 1,
            forwarderId: q.forwarderId,
            freightQuoteId: quoteId,
            mode: q.mode,
            status: 'booked',
          },
        })
    }
  )
}

export const QUOTE_MODES = MODES
