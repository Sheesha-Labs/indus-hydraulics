/**
 * Cargo facts for a freight request (S25-T03). Pure: per pickup (one supplier PO) the origin, ready date, cases,
 * gross weight, volume, HS codes and value, each with where it came from; totals over the pickups; and every
 * missing figure named, so the forwarder is never sent a guess.
 */
export type CargoSource = 'packing_list' | 'quote' | 'person' | null

export interface CargoPickupInput {
  label: string
  origin: { city: string | null; country: string | null }
  readyDate: string | null
  cases: number | null
  grossKg: number | null
  volumeM3: number | null
  hsCodes: readonly string[]
  valueUsd: number | null
  /** Where the cases, weight and volume came from. */
  source: CargoSource
  dangerousGoods?: boolean | null
}

export interface CargoPickup extends CargoPickupInput {
  missing: string[]
}

export interface CargoFacts {
  pickups: CargoPickup[]
  totals: {
    cases: number | null
    grossKg: number | null
    volumeM3: number | null
    valueUsd: number | null
  }
  missing: string[]
  /** Unknown unless a pickup states it. */
  dangerousGoods: boolean | null
}

const sum = (xs: Array<number | null>) =>
  xs.every((x) => x !== null)
    ? Math.round(xs.reduce<number>((s, x) => s + x!, 0) * 1000) / 1000
    : null

export function cargoFacts(pickups: readonly CargoPickupInput[]): CargoFacts {
  const out: CargoPickup[] = pickups.map((p) => {
    const missing: string[] = []
    if (!p.readyDate) missing.push('ready date not yet confirmed by supplier')
    if (p.cases === null) missing.push('cases not yet confirmed by supplier')
    if (p.grossKg === null) missing.push('weight not yet confirmed by supplier')
    if (p.volumeM3 === null) missing.push('volume not yet confirmed by supplier')
    if (!p.origin.city && !p.origin.country) missing.push('pickup address not known')
    return { ...p, missing }
  })
  const dg = out.some((p) => p.dangerousGoods === true)
    ? true
    : out.length && out.every((p) => p.dangerousGoods === false)
      ? false
      : null
  return {
    pickups: out,
    totals: {
      cases: out.length ? sum(out.map((p) => p.cases)) : null,
      grossKg: out.length ? sum(out.map((p) => p.grossKg)) : null,
      volumeM3: out.length ? sum(out.map((p) => p.volumeM3)) : null,
      valueUsd: out.length ? sum(out.map((p) => p.valueUsd)) : null,
    },
    missing: out.flatMap((p) => p.missing.map((m) => `${p.label}: ${m}`)),
    dangerousGoods: dg,
  }
}

/** The cargo block of a forwarder request, one pickup per paragraph; a missing figure says so. */
export function cargoText(c: CargoFacts): string {
  const n = (v: number | null, unit: string) =>
    v === null ? `${unit} to be confirmed` : `${v.toLocaleString('en-US')} ${unit}`
  const blocks = c.pickups.map((p) =>
    [
      `Pickup ${p.label}: ${[p.origin.city, p.origin.country].filter(Boolean).join(', ') || 'address to be confirmed'}`,
      `Ready: ${p.readyDate ?? 'to be confirmed'}`,
      `${n(p.cases, 'cases')} · ${n(p.grossKg, 'kg gross')} · ${n(p.volumeM3, 'm³')}`,
      ...(p.hsCodes.length ? [`HS ${p.hsCodes.join(', ')}`] : []),
    ].join('\n')
  )
  const dg =
    c.dangerousGoods === true
      ? 'Dangerous goods: yes'
      : c.dangerousGoods === false
        ? 'Dangerous goods: no'
        : 'Dangerous goods: not declared'
  return [
    ...blocks,
    `Total: ${n(c.totals.cases, 'cases')} · ${n(c.totals.grossKg, 'kg gross')} · ${n(c.totals.volumeM3, 'm³')}`,
    dg,
  ].join('\n\n')
}
