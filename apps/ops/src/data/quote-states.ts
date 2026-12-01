import 'server-only'
import { opsDb } from '@indus/ops-db'

/**
 * Board 144 · Quote states (S15-T06): what the four line kinds mean on one enquiry. Partial (priced lines and the
 * ones to follow, with the promised date the chasers count from), regret (the supplier's words, counted as a reply,
 * and any line left with no supplier), alternative (offered make or part, with the deviation note for the client)
 * and conditional (each condition with where it was read). Two queries: the live quote lines with their quote and
 * recipient, then the spans quoted.
 */
export interface StateLine {
  mark: 'ok' | 'todo' | 'warn' | 'n'
  title: string
  sub: string | null
  href: string | null
  hrefLabel: string | null
}

export interface StateCard {
  key: string
  kind: 'partial' | 'regret' | 'alternative' | 'conditional'
  title: string
  chip: { tone: 'acc' | 'n' | 'warn'; label: string }
  meta: string
  lines: StateLine[]
  note: { label: string; text: string } | null
  promise: { recipientId: string; date: string | null } | null
}

export interface QuoteStatesView {
  enquiryRef: string
  cards: StateCard[]
}

const dm = (d: Date) => d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' })
const money = (c: string | null, v: { toString(): string }) =>
  `${c ? `${c} ` : ''}${Number(v.toString()).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`

export async function getQuoteStates(ref: string): Promise<QuoteStatesView | null> {
  const e = await opsDb.enquiry.findUnique({
    where: { ref },
    select: {
      ref: true,
      lines: { where: { cancelledAt: null }, select: { id: true, no: true, requestedMake: true, clientPartNo: true, part: { select: { partNo: true } } } },
      supplierQuotes: {
        where: { status: { in: ['capturing', 'needs_review', 'confirmed'] } },
        orderBy: { receivedAt: 'asc' },
        select: {
          id: true,
          supplierRef: true,
          currency: true,
          supplier: { select: { name: true } },
          rfq: { select: { ref: true } },
          recipient: { select: { id: true, promisedBy: true } },
          lines: {
            orderBy: { createdAt: 'asc' },
            select: {
              id: true,
              kind: true,
              enquiryLineId: true,
              enquiryLine: { select: { no: true } },
              offeredPartNo: true,
              offeredMake: true,
              offeredDescription: true,
              isAlternativeMake: true,
              unitPrice: true,
              qtyOffered: true,
              leadTimeText: true,
              conditions: true,
              conditionLineIds: true,
              promisedBy: true,
              sourceHighlight: true,
              deviations: { select: { printText: true, asked: true, offered: true, status: true } },
            },
          },
        },
      },
    },
  })
  if (!e) return null
  const spanIds = e.supplierQuotes.flatMap((q) =>
    q.lines.flatMap((l) => {
      const f = (l.sourceHighlight as { fields?: Record<string, string> } | null)?.fields ?? {}
      return [f.state, f.conditions, f.partNo].filter((x): x is string => !!x)
    })
  )
  const spans = new Map((await opsDb.sourceSpan.findMany({ where: { id: { in: spanIds } }, select: { id: true, quote: true } })).map((s) => [s.id, s.quote]))
  const lineNo = new Map(e.lines.map((l) => [l.id, l.no]))
  const askedPart = new Map(e.lines.map((l) => [l.id, l.part?.partNo ?? l.clientPartNo ?? null]))
  const askedMake = new Map(e.lines.map((l) => [l.id, l.requestedMake]))
  const quoteHref = (id: string) => `/enquiries/${e.ref}/compare/quotes/${id}`
  const cards: StateCard[] = []

  // Coverage: lines priced by no live quote.
  const priced = new Set(
    e.supplierQuotes.flatMap((q) => q.lines.filter((l) => l.enquiryLineId && l.unitPrice && l.kind !== 'regret').map((l) => l.enquiryLineId!))
  )

  for (const q of e.supplierQuotes) {
    const meta = `${q.supplier.name} · ${q.rfq?.ref ?? q.supplierRef ?? ''}`
    const follow = q.lines.filter((l) => l.kind === 'to_follow')
    if (follow.length) {
      const promised = q.recipient?.promisedBy ?? follow.map((l) => l.promisedBy).find(Boolean) ?? null
      const pricedHere = q.lines.filter((l) => l.unitPrice && l.kind !== 'regret')
      cards.push({
        key: `partial:${q.id}`,
        kind: 'partial',
        title: 'Partial',
        chip: { tone: 'acc', label: `${pricedHere.length} of ${q.lines.length} lines · rest to follow` },
        meta,
        lines: [
          ...pricedHere.map((l) => ({
            mark: 'ok' as const,
            title: `Line ${l.enquiryLine?.no ?? '—'} · ${money(q.currency, l.unitPrice!)}${l.qtyOffered ? ` × ${Number(l.qtyOffered.toString())}` : ''}${l.leadTimeText ? ` · ${l.leadTimeText}` : ''}`,
            sub: null,
            href: null,
            hrefLabel: null,
          })),
          ...follow.map((l) => ({
            mark: 'n' as const,
            title: `Line ${l.enquiryLine?.no ?? '—'} · to follow`,
            sub: `RFQ stays open for line ${l.enquiryLine?.no ?? '—'}; chasers count from the promised date${promised ? ` (${dm(promised)})` : ' (not given yet)'}`,
            href: null,
            hrefLabel: null,
          })),
        ],
        note: null,
        promise: q.recipient ? { recipientId: q.recipient.id, date: promised ? promised.toISOString().slice(0, 10) : null } : null,
      })
    }
    const regrets = q.lines.filter((l) => l.kind === 'regret')
    if (regrets.length) {
      const f = (regrets[0]!.sourceHighlight as { fields?: Record<string, string> } | null)?.fields ?? {}
      const words = (f.state && spans.get(f.state)) || (f.partNo && spans.get(f.partNo)) || regrets[0]!.offeredDescription || 'Cannot quote'
      const uncovered = regrets.filter((l) => l.enquiryLineId && !priced.has(l.enquiryLineId))
      cards.push({
        key: `regret:${q.id}`,
        kind: 'regret',
        title: 'Regret',
        chip: { tone: 'n', label: 'Cannot quote' },
        meta,
        lines: [
          { mark: 'n', title: 'Supplier stats', sub: 'Counted as a reply and a regret, not a no-reply', href: null, hrefLabel: null },
          ...uncovered.map((l) => ({
            mark: 'warn' as const,
            title: `Line ${l.enquiryLine?.no ?? lineNo.get(l.enquiryLineId!) ?? '—'} coverage: 0 suppliers`,
            sub: 'The Assistant proposes finding another supplier',
            href: `/enquiries/${e.ref}/suppliers`,
            hrefLabel: 'Suppliers',
          })),
        ],
        note: { label: 'Supplier wrote', text: `“${words}”` },
        promise: null,
      })
    }
    for (const l of q.lines.filter((x) => x.kind === 'alternative' || x.isAlternativeMake)) {
      const asked = l.enquiryLineId ? askedPart.get(l.enquiryLineId) : null
      const make = l.enquiryLineId ? askedMake.get(l.enquiryLineId) : null
      const dev = l.deviations[0]
      const n = l.enquiryLine?.no ?? '—'
      cards.push({
        key: `alt:${l.id}`,
        kind: 'alternative',
        title: 'Alternative make or spec',
        chip: { tone: 'warn', label: `Alternative${l.offeredMake ? ` · ${l.offeredMake}` : ''}` },
        meta: `${q.supplier.name} · line ${n}`,
        lines: [
          {
            mark: 'warn',
            title: `${[l.offeredMake, l.offeredPartNo].filter(Boolean).join(' ')} for ${[make, asked].filter(Boolean).join(' ') || 'the line asked'}`,
            sub: l.offeredPartNo && asked && l.offeredPartNo !== asked ? 'A different part number' : 'Same designation, different maker',
            href: quoteHref(q.id),
            hrefLabel: 'Source',
          },
        ],
        note: {
          label: 'Deviation note · to the register',
          text:
            dev?.printText ??
            `Line ${n}: offered ${[l.offeredMake, l.offeredPartNo].filter(Boolean).join(' ')} in place of ${[make, asked].filter(Boolean).join(' ') || 'the item asked'}; client approval needed.`,
        },
        promise: null,
      })
    }
    const cond = q.lines.filter((l) => l.conditions)
    if (cond.length)
      cards.push({
        key: `cond:${q.id}`,
        kind: 'conditional',
        title: 'Conditional',
        chip: { tone: 'warn', label: 'Condition' },
        meta: `${q.supplier.name} · ${q.supplierRef ?? ''}`,
        lines: cond.flatMap((l) =>
          (l.conditions ?? '').split('; ').map((c) => ({
            mark: 'warn' as const,
            title: `“${c}”`,
            sub: l.conditionLineIds.length
              ? `Chip on Compare: picking ${q.supplier.name} for one line but not line ${l.conditionLineIds.map((id) => lineNo.get(id) ?? '—').join(', ')} shows the warning`
              : `Chip “${c.toLowerCase()}”`,
            href: quoteHref(q.id),
            hrefLabel: 'Source',
          }))
        ),
        note: null,
        promise: null,
      })
  }
  const order = { partial: 0, regret: 1, alternative: 2, conditional: 3 }
  return { enquiryRef: e.ref, cards: cards.sort((a, b) => order[a.kind] - order[b.kind]) }
}
