import 'server-only'
import { opsDb, type $Enums } from '@indus/ops-db'

/**
 * Board 150 · Deviation register (S16-T04): every deviation on the enquiry's lines (asked vs offered, the supplier,
 * its status and who decided), the accepted ones as the quotation will print them, and the ones waiting on the
 * client. One statement for the rows, one for the quotation number.
 */
export interface DeviationRow {
  id: string
  no: number
  field: string
  asked: string
  offered: string
  status: $Enums.DeviationStatus
  statusLabel: string
  tone: 'ok' | 'warn' | 'n' | 'acc'
}

export interface DeviationsView {
  enquiryId: string
  rows: DeviationRow[]
  prints: string[]
  printsOn: string
  ask: { count: number; lines: number[]; reviewHref: string }
}

const FIELD: Record<$Enums.DeviationField, string> = {
  make: 'Make',
  material: 'Material',
  trim: 'Trim',
  certification: 'Certification',
  standard: 'Standard',
  pressure_rating: 'Pressure rating',
  dimensions: 'Dimensions',
  quantity: 'Quantity',
  lead_time: 'Lead time',
  other: 'Specification',
}

export async function getDeviations(ref: string): Promise<DeviationsView | null> {
  const e = await opsDb.enquiry.findUnique({
    where: { ref },
    select: {
      id: true,
      lines: {
        orderBy: { no: 'asc' },
        select: {
          no: true,
          selectedQuoteLineId: true,
          deviations: {
            orderBy: { createdAt: 'asc' },
            select: {
              id: true,
              field: true,
              asked: true,
              offered: true,
              status: true,
              printText: true,
              decidedById: true,
              supplierQuoteLineId: true,
              supplierQuoteLine: { select: { quote: { select: { supplier: { select: { name: true } } } } } },
            },
          },
        },
      },
      quotations: { orderBy: { createdAt: 'desc' }, take: 1, select: { number: true } },
    },
  })
  if (!e) return null
  const deciders = [...new Set(e.lines.flatMap((l) => l.deviations.map((d) => d.decidedById)).filter((x): x is string => !!x))]
  const users = deciders.length
    ? await opsDb.user.findMany({ where: { id: { in: deciders } }, select: { id: true, initials: true } })
    : []
  const initials = new Map(users.map((u) => [u.id, u.initials]))
  const rows: DeviationRow[] = e.lines.flatMap((l) =>
    l.deviations.map((d) => {
      const supplier = d.supplierQuoteLine?.quote.supplier.name
      const notPicked = d.supplierQuoteLineId && l.selectedQuoteLineId && d.supplierQuoteLineId !== l.selectedQuoteLineId
      const by = d.decidedById ? initials.get(d.decidedById) : null
      const statusLabel =
        d.status === 'accepted'
          ? `Accepted${by ? ` by ${by}` : ''}`
          : d.status === 'ask_client'
            ? 'Ask client'
            : d.status === 'excluded'
              ? 'Excluded'
              : d.status === 'no_deviation'
                ? 'No deviation'
                : 'To decide'
      return {
        id: d.id,
        no: l.no,
        field: FIELD[d.field],
        asked: d.asked ?? '—',
        offered: [d.offered ?? '—', supplier ? supplier : null, notPicked ? 'alternative not picked' : null].filter(Boolean).join(' · '),
        status: d.status,
        statusLabel,
        tone: d.status === 'accepted' ? 'ok' : d.status === 'ask_client' || d.status === 'pending' ? 'warn' : 'n',
      }
    })
  )
  const prints = e.lines.flatMap((l) =>
    l.deviations.filter((d) => d.status === 'accepted').map((d) => d.printText ?? `Line ${l.no}: ${FIELD[d.field].toLowerCase()} ${d.offered ?? ''}.`)
  )
  const asking = rows.filter((r) => r.status === 'ask_client')
  return {
    enquiryId: e.id,
    rows,
    prints,
    printsOn: e.quotations[0]?.number ?? 'the quotation',
    ask: {
      count: asking.length,
      lines: [...new Set(asking.map((r) => r.no))],
      reviewHref: `/review?record=${encodeURIComponent(`enquiry:${e.id}`)}`,
    },
  }
}
