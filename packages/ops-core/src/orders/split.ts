import { shipmentDocNumber } from '../numbering/shipment-suffix'

/**
 * Split shipments (S25-T05, board 72; C6, §5.2). Pure: which lines go first, what each scenario delivers and costs,
 * whether the documents allow a part shipment, and what a split changes in the documents.
 */
export interface SplitLine {
  id: string
  lineNo: number
  description: string
  supplier: string
  qty: number
  readyDate: string | null
}

export interface ScenarioShipment {
  label: string
  lineIds: string[]
  collect: string | null
  delivered: string | null
  freightUsd: number
}

export interface SplitScenarios {
  together: {
    collect: string | null
    delivered: string | null
    freightUsd: number
    documents: number
    lateDays: number | null
  }
  split: {
    shipments: ScenarioShipment[]
    freightUsd: number
    deltaUsd: number
    marginDeltaPts: number | null
    documents: number
  } | null
}

const DAY = 86_400_000
const t = (d: string) => Date.parse(`${d}T00:00:00Z`)
const iso = (ms: number) => new Date(ms).toISOString().slice(0, 10)
const plus = (d: string | null, days: number) => (d ? iso(t(d) + days * DAY) : null)
const maxDate = (ds: Array<string | null>) =>
  ds.some((d) => !d) ? null : ((ds as string[]).sort().at(-1) ?? null)
const LABELS = 'ABCDEFGHIJ'

/**
 * Lines ready by the latest ready date (client date less transit) go in A; each later ready date opens the next
 * shipment. Extra shipments cost `extraShipmentUsd` each; the margin moves by the extra freight over revenue.
 */
export function proposeSplitScenarios(i: {
  lines: readonly SplitLine[]
  transitDays: number
  freightUsd: number
  extraShipmentUsd: number
  requiredDeliveryDate: string | null
  revenueUsd: number | null
}): SplitScenarios {
  const collect = maxDate(i.lines.map((l) => l.readyDate))
  const delivered = plus(collect, i.transitDays)
  const together = {
    collect,
    delivered,
    freightUsd: i.freightUsd,
    documents: 1,
    lateDays:
      delivered && i.requiredDeliveryDate
        ? Math.max(0, Math.round((t(delivered) - t(i.requiredDeliveryDate)) / DAY))
        : null,
  }
  const latest = i.requiredDeliveryDate ? plus(i.requiredDeliveryDate, -i.transitDays) : null
  if (!latest) return { together, split: null }
  const early = i.lines.filter((l) => l.readyDate && l.readyDate <= latest)
  const late = i.lines.filter((l) => !l.readyDate || l.readyDate > latest)
  if (!early.length || !late.length) return { together, split: null }
  const groups = new Map<string, SplitLine[]>()
  for (const l of [...late].sort((a, b) =>
    (a.readyDate ?? '9999').localeCompare(b.readyDate ?? '9999')
  )) {
    const k = l.readyDate ?? 'unknown'
    groups.set(k, [...(groups.get(k) ?? []), l])
  }
  const parts = [early, ...groups.values()].slice(0, LABELS.length)
  const shipments: ScenarioShipment[] = parts.map((ls, n) => {
    const c = maxDate(ls.map((l) => l.readyDate))
    return {
      label: LABELS[n]!,
      lineIds: ls.map((l) => l.id),
      collect: c,
      delivered: plus(c, i.transitDays),
      freightUsd: n === 0 ? i.freightUsd : i.extraShipmentUsd,
    }
  })
  const freightUsd = shipments.reduce((s, x) => s + x.freightUsd, 0)
  const deltaUsd = freightUsd - i.freightUsd
  return {
    together,
    split: {
      shipments,
      freightUsd,
      deltaUsd,
      marginDeltaPts: i.revenueUsd ? -Math.round((deltaUsd / i.revenueUsd) * 1000) / 10 : null,
      documents: shipments.length,
    },
  }
}

export type PartialTerm = 'allowed' | 'not_allowed' | 'silent'
export type PartialVerdict = 'allowed' | 'needs_client_consent' | 'not_allowed'

/** The "Allowed?" panel: either document saying no wins; an explicit yes allows; silence asks the client. */
export function partialShipmentAllowed(i: {
  clientPo: PartialTerm
  oaTerms: PartialTerm
  supplierPos: ReadonlyArray<{ number: string; splitsCollection: boolean }>
}): {
  verdict: PartialVerdict
  rows: Array<{ document: string; value: string; reason: string }>
  sentence: string
} {
  const word = (p: PartialTerm) =>
    p === 'allowed'
      ? 'Part shipment allowed'
      : p === 'not_allowed'
        ? 'Part shipment not allowed'
        : 'Silent'
  const rows = [
    {
      document: 'Client PO',
      value: word(i.clientPo),
      reason: i.clientPo === 'silent' ? 'Says nothing about part shipments' : 'States it',
    },
    {
      document: 'Order acknowledgement',
      value: word(i.oaTerms),
      reason: i.oaTerms === 'silent' ? 'Our terms say nothing either' : 'Our terms state it',
    },
    ...i.supplierPos.map((p) => ({
      document: p.number,
      value: p.splitsCollection ? 'Two collections' : 'One collection',
      reason: p.splitsCollection
        ? 'The supplier hands over this PO in two lots'
        : 'Unchanged for the supplier',
    })),
  ]
  const verdict: PartialVerdict =
    i.clientPo === 'not_allowed' || i.oaTerms === 'not_allowed'
      ? 'not_allowed'
      : i.clientPo === 'allowed' || i.oaTerms === 'allowed'
        ? 'allowed'
        : 'needs_client_consent'
  const sentence =
    verdict === 'not_allowed'
      ? 'A part shipment is not allowed: keep the order together, or ask the client to amend the PO.'
      : verdict === 'allowed'
        ? 'A part shipment is allowed; the client is told when shipment A is booked.'
        : 'The client PO and the OA are silent: the client is asked to confirm before shipment A is booked.'
  return { verdict, rows, sentence }
}

/** What a split changes: inspection visits, PL and DN numbers with suffixes, invoices and supplier payments. */
export function splitDocumentPlan(i: {
  shipments: ReadonlyArray<{ label: string; lineIds: string[]; collect: string | null }>
  plBase: string
  dnBase: string
  inspectionRequired: boolean
  advancePct: number | null
}): {
  inspection: string
  packingLists: string[]
  deliveryNotes: string[]
  invoices: string[]
  supplierPayments: string
} {
  const n = i.shipments.length
  return {
    inspection: i.inspectionRequired
      ? `${n} visit${n === 1 ? '' : 's'}, one per shipment`
      : 'Not required',
    packingLists: i.shipments.map((s, k) =>
      shipmentDocNumber({ base: i.plBase, seq: k + 1, shipmentCount: n })
    ),
    deliveryNotes: i.shipments.map((s, k) =>
      shipmentDocNumber({ base: i.dnBase, seq: k + 1, shipmentCount: n })
    ),
    invoices: i.shipments.map((s, k) =>
      k === 0
        ? `${s.label}: its lines${i.advancePct ? ` less the ${i.advancePct}% advance` : ''}, due from ${s.collect ?? 'its date'}`
        : `${s.label}: the rest, due from ${s.collect ?? 'its date'}`
    ),
    supplierPayments:
      n > 1 ? 'Split by line: each supplier is paid for the lines in each shipment' : 'Unchanged',
  }
}

/** What a term's text says about part shipments: "not allowed" wins over "allowed"; anything else is silent. */
export function readPartialTerm(texts: readonly string[]): PartialTerm {
  const about = texts.filter((x) =>
    /part(ial)?\s*-?\s*shipments?|split\s+shipments?|part\s+deliver/i.test(x)
  )
  if (
    about.some((x) => /\b(not|no)\b[^.]*\b(allowed|permitted|accepted)\b|\bprohibited\b/i.test(x))
  )
    return 'not_allowed'
  if (about.some((x) => /\b(allowed|permitted|accepted)\b/i.test(x))) return 'allowed'
  return 'silent'
}
