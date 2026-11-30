import 'server-only'
import { partNoNorm } from '@indus/ops-core'
import type { $Enums, Prisma } from '@indus/ops-db'
import { writeTracked } from '../assistant/write-tracked'

/**
 * Part memory relations (S13-T06, P14 vocabulary): the named part and another part are equivalent, an alternative,
 * or not equivalent. Stored once per unordered pair (partAId < partBId, CHECK in SQL); both parts are found or made
 * by (partNoNorm, brand). Every write is tracked on the named part.
 */
type Tx = Prisma.TransactionClient

export async function ensurePart(tx: Tx, partNo: string, brand: string): Promise<string> {
  const norm = partNoNorm(partNo)
  const p = await tx.part.upsert({
    where: { partNoNorm_brand: { partNoNorm: norm, brand } },
    create: { partNo: partNo.trim(), partNoNorm: norm, brand },
    update: {},
    select: { id: true },
  })
  return p.id
}

export async function recordPartRelation(
  tx: Tx,
  i: {
    namedPartId: string
    otherPartNo: string
    brand: string
    relation: $Enums.EquivalenceRelation
    status: $Enums.EquivalenceStatus
    source: $Enums.EquivalenceSource
    evidence: Record<string, unknown>
    decidedById: string | null
    actionId: string | null
    enquiryId: string | null
  }
): Promise<boolean> {
  const other = await ensurePart(tx, i.otherPartNo, i.brand)
  if (other === i.namedPartId) return false
  const [a, b] = [i.namedPartId, other].sort() as [string, string]
  const data = {
    relation: i.relation,
    status: i.status,
    source: i.source,
    evidence: i.evidence as Prisma.InputJsonValue,
    decidedById: i.decidedById,
    decidedAt: new Date(),
  }
  await writeTracked(
    tx,
    {
      actor: i.decidedById ? { kind: 'user', id: i.decidedById } : { kind: 'assistant' },
      actionId: i.actionId,
      enquiryId: i.enquiryId,
      subjectType: 'part',
      subjectId: i.namedPartId,
      changes: [
        {
          field: 'equivalence',
          before: null,
          after: `${i.otherPartNo}: ${i.relation.replace('_', ' ')}`,
          kind: 'decision',
        },
      ],
    },
    (t) =>
      t.partEquivalence.upsert({
        where: { partAId_partBId: { partAId: a, partBId: b } },
        create: { partAId: a, partBId: b, ...data },
        update: data,
      })
  )
  return true
}
