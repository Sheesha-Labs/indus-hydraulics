import {
  add,
  compare,
  div,
  mul,
  parseDecimal,
  round,
  toDecimalString,
  type DecimalString,
  type Fixed,
} from '../money/decimal'
import type { FreightMode, FreightPeer, RateCard } from './types'

/**
 * Freight per line from chargeable weight (S16-T01, board 149). Chargeable weight is the larger of the actual
 * weight and the volume times the mode's volumetric factor. These factors are industry conventions, not commercial
 * values, so they are constants here; rates, minimums and currencies come from the forwarder's rate card.
 */
export const VOLUMETRIC_KG_PER_CBM: Record<FreightMode, number> = {
  air_consolidation: 167,
  air_express: 167,
  courier: 167,
  sea_lcl: 1000,
  sea_fcl: 1000,
  road: 333,
  client_collection: 0,
}

const ZERO: Fixed = 0n
const max = (a: Fixed, b: Fixed): Fixed => (compare(a, b) >= 0 ? a : b)
const opt = (v: DecimalString | null | undefined): Fixed | null =>
  v === null || v === undefined || v === '' ? null : parseDecimal(v)

/** Chargeable kg for one peer's whole quantity, or null when neither weight nor volume is known. */
export function chargeableKg(mode: FreightMode, peer: FreightPeer): Fixed | null {
  const kg = opt(peer.weightKgPerUnit)
  const cbm = opt(peer.volumeCbmPerUnit)
  if (kg === null && cbm === null) return null
  const factor = parseDecimal(String(VOLUMETRIC_KG_PER_CBM[mode]))
  const perUnit = max(kg ?? ZERO, cbm === null ? ZERO : mul(cbm, factor))
  return mul(perUnit, peer.qty)
}

/** The shipment's freight in AED (4 dp) for a total chargeable weight, with the card's minimum. */
export function shipmentFreightAed(card: RateCard, chargeable: Fixed): Fixed | null {
  const perKg = opt(card.ratePerKg)
  const perCbm = opt(card.ratePerCbm)
  let amount: Fixed
  if (perKg !== null) amount = mul(chargeable, perKg)
  else if (perCbm !== null) {
    // W/M: a sea rate per cbm applies to chargeable tonnes (1,000 kg = 1 cbm).
    amount = mul(div(chargeable, '1000'), perCbm)
  } else return null
  const min = opt(card.minCharge)
  if (min !== null) amount = max(amount, min)
  return mul(amount, card.fxToAed)
}

export interface FreightAllocation {
  key: string
  /** The peer's share of the shipment, AED, 2 dp. */
  lineAed: DecimalString
  /** Per unit, AED, 4 dp. */
  perUnitAed: DecimalString
}

/**
 * Shares one shipment's freight across its lines by chargeable weight (the minimum charge with it). The shares
 * are cents that sum exactly to the shipment freight: largest remainder on the last cent. Null when any peer has
 * no weight or volume, or the card has no rate.
 */
export function allocateFreight(
  peers: readonly FreightPeer[],
  card: RateCard
): FreightAllocation[] | null {
  if (!peers.length) return []
  const weights: Fixed[] = []
  for (const p of peers) {
    const w = chargeableKg(card.mode, p)
    if (w === null) return null
    weights.push(w)
  }
  const total = weights.reduce((s, w) => add(s, w), ZERO)
  const freight = shipmentFreightAed(card, total)
  if (freight === null) return null
  const totalCents = round(freight, 2) / 100n
  // Exact shares in hundredths of a cent, floored to cents, then the remainder by largest fraction.
  const shares = weights.map((w, i) => {
    const exact = total === ZERO ? 0n : (totalCents * w * 10_000n) / total
    return { i, cents: exact / 10_000n, frac: exact % 10_000n }
  })
  let left = totalCents - shares.reduce((s, x) => s + x.cents, 0n)
  for (const s of [...shares].sort((a, b) =>
    b.frac > a.frac ? 1 : b.frac < a.frac ? -1 : a.i - b.i
  )) {
    if (left <= 0n) break
    s.cents += 1n
    left -= 1n
  }
  return peers.map((p, i) => {
    const lineFixed = shares[i]!.cents * 100n
    return {
      key: p.key,
      lineAed: toDecimalString(lineFixed, 2),
      perUnitAed: toDecimalString(div(lineFixed, p.qty)),
    }
  })
}

/** Picks the card for a mode (first match; callers pass cards valid today for the route). */
export function cardFor(
  cards: readonly RateCard[] | undefined,
  mode: FreightMode
): RateCard | null {
  return cards?.find((c) => c.mode === mode) ?? null
}
