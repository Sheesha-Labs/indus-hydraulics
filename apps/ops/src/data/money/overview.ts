import 'server-only'
import { ageBuckets, cashForecast, cashInDays, type AgeBucket } from '@indus/ops-core'
import { opsDb, Prisma } from '@indus/ops-db'

/**
 * Board 202 · Money overview (S27-T02). Two queries: the receivables view joined to the client, and the payables and
 * order exposure views together. Raw SQL because the three read views (receivables_ageing_v, payables_due_v,
 * order_exposure_v) are not Prisma models (documented reason, CLAUDE.md §5.3). Figures in AED from each document's
 * stored rate; no bank balance anywhere; no margin.
 */
export interface MoneyOverview {
  receivablesAed: string
  overdueAed: string
  overdueCount: number
  cashIn7d: string
  creditHolds: number
  payablesDue14d: string
  ageing: ReturnType<typeof ageBuckets>
  forecast: ReturnType<typeof cashForecast>
  payables: Array<{ id: string; supplier: string; kind: string; status: string; amount: string; currency: string; dueAt: string | null }>
  exposure: Array<{ ref: string; stage: string; currency: string; receivable: string; payable: string }>
  lastSyncAt: string | null
}

export async function getMoneyOverview(): Promise<MoneyOverview> {
  const today = new Date().toISOString().slice(0, 10)
  const [recv, rest] = await Promise.all([
    opsDb.$queryRaw<Array<{ clientId: string; clientName: string; bucket: AgeBucket; outstandingAed: Prisma.Decimal | null; dueAt: Date | null; creditHold: boolean | null }>>(Prisma.sql`
      SELECT r."clientId", c.name AS "clientName", r.bucket, r."outstandingAed", r."dueAt", p."creditHold"
        FROM ops.receivables_ageing_v r
        JOIN ops.company c ON c.id = r."clientId"
        LEFT JOIN ops.client_profile p ON p."companyId" = r."clientId"`),
    opsDb.$queryRaw<Array<{ kind: 'payable' | 'exposure'; id: string; label: string; k: string | null; status: string; amount: Prisma.Decimal; currency: string; dueAt: Date | null; payable: Prisma.Decimal | null; sync: Date | null }>>(Prisma.sql`
      SELECT 'payable' AS kind, p.id::text, c.name AS label, p.kind::text AS k, p.status::text, p.amount, p.currency, p."dueAt", NULL::numeric AS payable,
             (SELECT "lastSyncAt" FROM ops.integration_connection WHERE provider = 'zoho_books') AS sync
        FROM ops.payables_due_v p JOIN ops.company c ON c.id = p."supplierId"
      UNION ALL
      SELECT 'exposure', e."orderId"::text, e.ref, NULL, e.stage::text, e.receivable, e.currency, NULL, e.payable, NULL
        FROM ops.order_exposure_v e WHERE e.receivable > 0 OR e.payable > 0`),
  ])
  const ageing = ageBuckets(recv.map((r) => ({ clientId: r.clientId, clientName: r.clientName, bucket: r.bucket, outstandingAed: r.outstandingAed?.toFixed(4) ?? null })))
  const payRows = rest.filter((r) => r.kind === 'payable')
  const forecast = cashForecast({
    today,
    weeks: 4,
    inflows: recv.filter((r) => r.outstandingAed).map((r) => ({ amountAed: r.outstandingAed!.toFixed(4), due: r.dueAt?.toISOString().slice(0, 10) ?? null, delayDays: 0 })),
    outflows: payRows.map((p) => ({ amountAed: p.amount.toFixed(4), on: p.dueAt?.toISOString().slice(0, 10) ?? null })),
  })
  const sum = (xs: Prisma.Decimal[]) => xs.reduce((s, x) => s.add(x), new Prisma.Decimal(0)).toFixed(2)
  const overdue = recv.filter((r) => r.bucket !== 'current')
  const in14 = Date.now() + 14 * 86_400_000
  return {
    receivablesAed: sum(recv.flatMap((r) => (r.outstandingAed ? [r.outstandingAed] : []))),
    overdueAed: sum(overdue.flatMap((r) => (r.outstandingAed ? [r.outstandingAed] : []))),
    overdueCount: overdue.length,
    cashIn7d: cashInDays(forecast),
    creditHolds: new Set(recv.filter((r) => r.creditHold).map((r) => r.clientId)).size,
    payablesDue14d: sum(payRows.filter((p) => p.dueAt && p.dueAt.getTime() <= in14).map((p) => p.amount)),
    ageing,
    forecast,
    payables: payRows.map((p) => ({ id: p.id, supplier: p.label, kind: p.k ?? '', status: p.status, amount: p.amount.toFixed(2), currency: p.currency, dueAt: p.dueAt?.toISOString().slice(0, 10) ?? null })),
    exposure: rest.filter((r) => r.kind === 'exposure').map((e) => ({ ref: e.label, stage: e.status, currency: e.currency, receivable: e.amount.toFixed(2), payable: (e.payable ?? new Prisma.Decimal(0)).toFixed(2) })),
    lastSyncAt: payRows[0]?.sync?.toISOString() ?? null,
  }
}
