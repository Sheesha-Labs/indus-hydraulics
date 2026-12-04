import 'server-only'
import type { RfqCoverageFacts, TypedQuery } from '@indus/ops-core'
import { opsDb } from '@indus/ops-db'

/**
 * The `rfq_coverage` typed query (S35-T04, board 227): for one enquiry, its trade groups with their RFQs and
 * recipients; for a named supplier, the RFQs it got, whether it is blocked and its history (RFQs ever sent, and
 * how many it quoted in the line's trade); for a line, its group and who got it. Facts only, read-only; the
 * sentence is ops-core `rfqCoverageAnswer`. No costs, so nothing to mask.
 */
type Q = Extract<TypedQuery, { type: 'rfq_coverage' }>
type Resolve = (
  name: string,
  side: 'supplier'
) => Promise<{ company: { id: string; name: string } | null; ambiguous: boolean }>

export async function rfqCoverageFacts(
  q: Q,
  resolveSupplier: Resolve
): Promise<{
  facts: RfqCoverageFacts
  sources: Array<{ ref: string; href: string }>
  ambiguous?: string
}> {
  const ref = q.enquiryRef.trim().toUpperCase()
  const enquiry = await opsDb.enquiry.findFirst({
    where: { ref: { equals: ref, mode: 'insensitive' } },
    select: {
      id: true,
      ref: true,
      tradeGroups: {
        orderBy: { position: 'asc' },
        select: {
          id: true,
          name: true,
          tradeId: true,
          trade: { select: { name: true } },
          rfqs: {
            where: { withdrawnAt: null },
            orderBy: { ref: 'asc' },
            select: {
              id: true,
              ref: true,
              recipients: {
                where: { withdrawnAt: null },
                select: { supplierId: true, supplier: { select: { name: true } } },
              },
            },
          },
        },
      },
    },
  })
  if (!enquiry) return { facts: { enquiryRef: ref, found: false, groups: [] }, sources: [] }
  const base = `/enquiries/${encodeURIComponent(enquiry.ref)}`
  const groups = enquiry.tradeGroups.map((g) => ({
    name: g.name,
    trade: g.trade?.name ?? null,
    rfqRefs: g.rfqs.map((r) => r.ref),
    suppliers: [...new Set(g.rfqs.flatMap((r) => r.recipients.map((x) => x.supplier.name)))],
  }))
  const facts: RfqCoverageFacts = { enquiryRef: enquiry.ref, found: true, groups }
  const sources: Array<{ ref: string; href: string }> = []

  let line: {
    id: string
    no: number
    description: string
    tradeGroupId: string | null
  } | null = null
  if (q.lineNo != null) {
    line = await opsDb.enquiryLine.findFirst({
      where: { enquiryId: enquiry.id, no: q.lineNo },
      select: { id: true, no: true, description: true, tradeGroupId: true },
    })
    const g = line ? enquiry.tradeGroups.find((t) => t.id === line!.tradeGroupId) : undefined
    const wentTo = line
      ? (
          await opsDb.supplierRfqRecipient.findMany({
            where: {
              withdrawnAt: null,
              rfq: {
                enquiryId: enquiry.id,
                withdrawnAt: null,
                lines: { some: { lineId: line.id, droppedAt: null } },
              },
            },
            select: { supplier: { select: { name: true } } },
          })
        ).map((r) => r.supplier.name)
      : []
    facts.line = {
      no: q.lineNo,
      found: Boolean(line),
      description: line?.description ?? '',
      group: g?.name ?? null,
      trade: g?.trade?.name ?? null,
      sentToSupplier: false,
      wentTo: [...new Set(wentTo)],
    }
  }

  if (q.supplier) {
    const r = await resolveSupplier(q.supplier, 'supplier')
    if (r.ambiguous) return { facts, sources, ambiguous: 'supplier' }
    const s = r.company
    if (!s) {
      facts.supplier = {
        name: q.supplier,
        found: false,
        blocked: false,
        gotRfqs: [],
        rfqsEver: 0,
        quotedInTrade: null,
      }
    } else {
      const got = enquiry.tradeGroups.flatMap((g) =>
        g.rfqs
          .filter((x) => x.recipients.some((p) => p.supplierId === s.id))
          .map((x) => ({ ref: x.ref, group: g.name, id: x.id }))
      )
      const lineTrade = line
        ? (enquiry.tradeGroups.find((t) => t.id === line!.tradeGroupId)?.tradeId ?? null)
        : null
      const [profile, ever, quoted, carried] = await Promise.all([
        opsDb.supplierProfile.findUnique({
          where: { companyId: s.id },
          select: { blockedAt: true },
        }),
        opsDb.supplierRfqRecipient.count({ where: { supplierId: s.id, sentAt: { not: null } } }),
        lineTrade
          ? opsDb.supplierRfqRecipient.count({
              where: {
                supplierId: s.id,
                linesQuoted: { gt: 0 },
                rfq: { tradeGroup: { tradeId: lineTrade } },
              },
            })
          : Promise.resolve(null),
        line
          ? opsDb.supplierRfqLine.count({
              where: {
                lineId: line.id,
                droppedAt: null,
                rfq: {
                  withdrawnAt: null,
                  recipients: { some: { supplierId: s.id, withdrawnAt: null } },
                },
              },
            })
          : Promise.resolve(0),
      ])
      facts.supplier = {
        name: s.name,
        found: true,
        blocked: Boolean(profile?.blockedAt),
        gotRfqs: got.map(({ ref: r2, group }) => ({ ref: r2, group })),
        rfqsEver: ever,
        quotedInTrade: quoted,
      }
      if (facts.line) facts.line.sentToSupplier = carried > 0
      for (const g of got.slice(0, 2))
        sources.push({ ref: g.ref, href: `${base}/rfqs/${encodeURIComponent(g.ref)}` })
      sources.push({ ref: `${s.name} profile`, href: `/suppliers/${s.id}` })
    }
  }
  sources.push({ ref: `Trade groups · ${enquiry.ref}`, href: `${base}/suppliers` })
  return { facts, sources }
}
