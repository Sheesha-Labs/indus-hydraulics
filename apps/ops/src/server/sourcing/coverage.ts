import 'server-only'
import { coverageLabel, shortlistForGroup, type Coverage } from '@indus/ops-core'
import { opsDb } from '@indus/ops-db'
import { gatherShortlistInputs } from './shortlist'

/**
 * Coverage of each trade group by known suppliers (S13-T03, board 122; action #11): the eligible known suppliers
 * are those S12's shortlist would pick (relevant, not blocked, with a verified contact) plus any already on the
 * group's RFQ. None is uncovered, one is thin, two or more is covered (coverageLabel).
 */
export interface CoverageGroup {
  groupId: string
  name: string
  position: number
  rfqId: string | null
  coverage: Coverage
  suppliers: Array<{ supplierId: string; name: string }>
}

export async function getCoverageGroups(enquiryId: string): Promise<CoverageGroup[]> {
  const [inputs, groups] = await Promise.all([
    gatherShortlistInputs(enquiryId),
    opsDb.tradeGroup.findMany({
      where: { enquiryId },
      orderBy: { position: 'asc' },
      select: {
        id: true,
        name: true,
        position: true,
        rfqs: {
          where: { kind: 'primary', status: { notIn: ['released', 'withdrawn'] } },
          take: 1,
          select: {
            recipients: {
              where: { removedAt: null, status: { not: 'withdrawn' } },
              select: { supplier: { select: { id: true, name: true } } },
            },
          },
        },
      },
    }),
  ])
  return groups.map((g) => {
    const need = inputs.groups.find((x) => x.groupId === g.id)
    const onRfq = (g.rfqs[0]?.recipients ?? []).map((r) => ({
      supplierId: r.supplier.id,
      name: r.supplier.name,
    }))
    const picked = need ? shortlistForGroup(inputs.candidates, need.need, 100).picked : []
    const all = new Map<string, { supplierId: string; name: string }>()
    for (const s of [...onRfq, ...picked.map((p) => ({ supplierId: p.supplierId, name: p.name }))])
      all.set(s.supplierId, s)
    const suppliers = [...all.values()]
    return {
      groupId: g.id,
      name: g.name,
      position: g.position,
      rfqId: need?.rfqId ?? null,
      coverage: coverageLabel(suppliers.length),
      suppliers,
    }
  })
}
