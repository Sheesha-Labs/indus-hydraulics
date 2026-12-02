import type { DocTableBlock, HouseDocument } from '../document/types'

/**
 * Order documents online (S18-T04, board 230): an order acknowledgement, a proforma, a tax invoice or a delivery
 * note, from the ISSUED snapshot only (the house-layout DocumentData frozen when it was issued). The page shows the
 * few facts board 230 draws per kind and the issued PDF; never a supplier, factory or forwarder (the client-safe
 * builders never put one in the snapshot, and nothing here reads anything else). Fields are copied by name.
 */
export type ClientDocKind =
  'order_acknowledgement' | 'proforma_invoice' | 'tax_invoice' | 'delivery_note'

export interface ClientDocumentView {
  kind: ClientDocKind
  /** "Order acknowledgement". */
  eyebrow: string
  /** "INDUS/OA-2402". */
  number: string
  /** "Sample Client LLC · SO-2402" (the client and their order). */
  subline: string
  facts: { label: string; value: string }[]
  /** "6 lines confirmed as ordered." / "Signed proof of delivery attached." */
  note: string | null
  /** Proforma only: "Use reference INDUS/PI-2402-A1". */
  reference: string | null
  /** Proforma only, when the issued document printed a bank block: the page prints the confirmed one for it. */
  bankCurrency: string | null
}

const EYEBROW: Record<ClientDocKind, string> = {
  order_acknowledgement: 'Order acknowledgement',
  proforma_invoice: 'Proforma invoice',
  tax_invoice: 'Tax invoice',
  delivery_note: 'Delivery note',
}

const meta = (d: HouseDocument, ...labels: string[]) =>
  d.meta.find((m) => labels.includes(m.label))?.value ?? null

function totals(d: HouseDocument) {
  return d.blocks.flatMap((b) => (b.t === 'totals' ? b.rows : []))
}

function terms(d: HouseDocument, label: string): string | null {
  for (const b of d.blocks)
    if (b.t === 'terms') {
      const r = b.rows.find((x) => x.label === label)
      if (r?.value?.trim()) return r.value
    }
  return null
}

function lineCount(d: HouseDocument): number {
  const t = d.blocks.find((b): b is DocTableBlock & { part?: never } => b.t === 'table')
  return t ? t.rows.filter((r) => r.flag !== 'gap').length : 0
}

export function buildClientDocumentView(
  doc: HouseDocument,
  kind: ClientDocKind
): ClientDocumentView {
  const currency = meta(doc, 'Currency')
  const money = (v: string | null) =>
    v ? (currency && !/^[A-Z]{3}\s/.test(v) ? `${currency} ${v}` : v) : null
  const client = doc.party[0]?.name ?? ''
  const order = meta(doc, 'Order', 'Your order')
  const rows = totals(doc)
  const grand =
    rows.find((r) => r.grand && /^Total/i.test(r.label)) ??
    rows.find((r) => /^Total/i.test(r.label))
  const facts: { label: string; value: string }[] = []
  const push = (label: string, value: string | null) => {
    if (value) facts.push({ label, value })
  }
  let note: string | null = null
  switch (kind) {
    case 'order_acknowledgement': {
      push('Your PO', meta(doc, 'Your order', 'Your PO', 'Order'))
      push('Value', money(grand?.value ?? null))
      push('Delivery', terms(doc, 'Delivery'))
      const n = lineCount(doc)
      note = n ? `${n} line${n === 1 ? '' : 's'} confirmed as ordered.` : null
      break
    }
    case 'proforma_invoice': {
      const adv = rows.find((r) => /^Advance/i.test(r.label))
      push(adv?.label ?? `Advance ${meta(doc, 'Advance') ?? ''}`.trim(), money(adv?.value ?? null))
      const due = rows.find((r) => /^Due now/i.test(r.label))
      if (due && due.value !== adv?.value) push('Due now', money(due.value))
      break
    }
    case 'tax_invoice': {
      push('Total', money(grand?.value ?? null))
      const less = rows.find((r) => /^Less advance/i.test(r.label))
      push('Advance received', money(less?.value.replace(/[()]/g, '') ?? null))
      const balance = rows.find((r) => /^Balance due/i.test(r.label))
      const dueDate = terms(doc, 'Due')
      push(dueDate ? `Due ${dueDate}` : 'Balance due', money(balance?.value ?? null))
      break
    }
    case 'delivery_note': {
      const to = doc.party.find((p) => /deliver/i.test(p.label))
      push(
        'Delivered',
        [to?.lines[0] ?? to?.name, meta(doc, 'Date')].filter(Boolean).join(' · ') || null
      )
      push('Received by', terms(doc, 'Name'))
      push('Packages', meta(doc, 'Packages'))
      break
    }
  }
  return {
    kind,
    eyebrow: EYEBROW[kind],
    number: doc.no,
    subline: [client, order].filter(Boolean).join(' · '),
    facts,
    note,
    reference: kind === 'proforma_invoice' ? doc.no : null,
    bankCurrency:
      kind === 'proforma_invoice' && doc.blocks.some((b) => b.t === 'bank')
        ? (currency ?? 'AED')
        : null,
  }
}

export function isHouseSnapshot(x: unknown): x is HouseDocument {
  const d = x as Partial<HouseDocument> | null
  return (
    !!d &&
    d.layout === 'house' &&
    typeof d.no === 'string' &&
    Array.isArray(d.blocks) &&
    Array.isArray(d.meta)
  )
}

// ── Order status (/s) ────────────────────────────────────────────────────────────────────────

export type OrderStageValue =
  | 'confirmed'
  | 'advance'
  | 'production'
  | 'inspection'
  | 'freight'
  | 'shipped'
  | 'delivered'
  | 'invoiced'
  | 'paid'
  | 'closed'
  | 'cancelled'

export interface OrderStatusStep {
  label: string
  state: 'done' | 'current' | 'todo'
  date: string | null
}

const STEP_LABELS = ['Confirmed', 'In production', 'Inspected', 'Shipped', 'Delivered'] as const

/** Which of the five client steps an order stage has reached (1-based; inspection done once freight starts). */
function reached(stage: OrderStageValue): number {
  switch (stage) {
    case 'confirmed':
    case 'advance':
      return 1
    case 'production':
    case 'inspection':
      return 2
    case 'freight':
      return 3
    case 'shipped':
      return 4
    default:
      return 5
  }
}

/**
 * Board 230 /s: Confirmed · In production · Inspected · Shipped · Delivered (est.), from the order's stage. A step
 * reached is done; the next one is current; Delivered shows its estimate until it is reached.
 */
export function orderStatusSteps(
  stage: OrderStageValue,
  opts: { stageDate: string | null; estDelivery: string | null }
): OrderStatusStep[] {
  const r = reached(stage)
  return STEP_LABELS.map((label, i) => {
    const n = i + 1
    const state = n <= r ? 'done' : n === r + 1 ? 'current' : 'todo'
    const date =
      n === r
        ? opts.stageDate
        : n === 5 && r < 5 && opts.estDelivery
          ? `est. ${opts.estDelivery}`
          : null
    return { label, state, date }
  })
}
