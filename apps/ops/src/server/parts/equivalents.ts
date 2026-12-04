import 'server-only'
import {
  isSpellingVariant,
  orderPair,
  unionEquivalents,
  type EffectivePair,
  type PartRelation,
} from '@indus/ops-core'
import { opsDb, Prisma } from '@indus/ops-db'
import { SafeError } from '../../lib/safe-message'
import { TX_OPTIONS } from '../../lib/tx-options'
import { setActor, writeTracked } from '../assistant/write-tracked'
import { refreshPartStats } from './stats'

/**
 * Board 165 · Equivalents (S29-T04). The website's cross-references are read at query time through
 * ops.catalogue_cross_ref_v, joined to Ops parts by normalised number in both directions (the part is the
 * competitor's number, or it is our product's own number), and passed with the Ops decisions through ops-core
 * `unionEquivalents`: an Ops decision on the same pair overrides the website. Nothing from the website is ever
 * inserted into part_equivalence.
 *
 * Proposed pairs (learned, import) are decided here by a person: equivalent, alternative, not equivalent, or not the
 * same at all (rejected, with a reason). A website pair can be overridden in Ops. Spelling variants (same normalised
 * number and brand, or one brand empty) can have their history merged by the Owner, undoable for 5 minutes.
 *
 * (decision) The S13 `decide_equivalent` action stays the line-level brand question of board 125; the pair decisions
 * on this page are a person's own, made directly (they cannot be anything but Draft and ask).
 */
type By = { id: string; role: 'owner' | 'helper' }
const UNDO_MS = 5 * 60_000

type WebsitePairRaw = { partId: string; otherId: string; compatibility: string }

async function websitePairs(partIds: string[] | null): Promise<WebsitePairRaw[]> {
  const scope = partIds
    ? Prisma.sql`AND p.id IN (${Prisma.join(partIds.map((id) => Prisma.sql`${id}::uuid`))})`
    : Prisma.empty
  return opsDb.$queryRaw<WebsitePairRaw[]>(Prisma.sql`
    WITH product_norms AS (
      SELECT cp."id" AS "productId", cp."mpnNorm" AS norm FROM ops.catalogue_product_v cp WHERE cp."mpnNorm" <> ''
      UNION
      SELECT cv."productId", cv."partNumberNorm" FROM ops.catalogue_variant_v cv
    )
    SELECT p.id AS "partId", o.id AS "otherId", x."compatibility"
      FROM ops.catalogue_cross_ref_v x
      JOIN product_norms pn ON pn."productId" = x."productId"
      JOIN ops.part p ON p."partNoNorm" = x."competitorMpnNorm" AND p."mergedIntoId" IS NULL
      JOIN ops.part o ON o."partNoNorm" = pn.norm AND o."mergedIntoId" IS NULL
     WHERE o.id <> p.id ${scope}
    UNION
    SELECT p.id, o.id, x."compatibility"
      FROM ops.catalogue_cross_ref_v x
      JOIN product_norms pn ON pn."productId" = x."productId"
      JOIN ops.part p ON p."partNoNorm" = pn.norm AND p."mergedIntoId" IS NULL
      JOIN ops.part o ON o."partNoNorm" = x."competitorMpnNorm" AND o."mergedIntoId" IS NULL
     WHERE o.id <> p.id ${scope}
     LIMIT 500`)
}

/** Every effective equivalent of a part (Ops decisions over website cross-references), with the other part. */
export async function getEquivalents(
  partId: string
): Promise<Array<EffectivePair & { otherId: string; otherPartNo: string }>> {
  const [ops, web] = await Promise.all([
    opsDb.partEquivalence.findMany({
      where: { OR: [{ partAId: partId }, { partBId: partId }], status: { not: 'proposed' } },
      select: { partAId: true, partBId: true, relation: true, status: true, source: true },
    }),
    websitePairs([partId]),
  ])
  const pairs = unionEquivalents(
    ops.map((o) => ({
      a: o.partAId,
      b: o.partBId,
      relation: o.relation,
      origin: o.source,
      status: o.status as 'accepted' | 'rejected',
    })),
    web.map((w) => ({ a: w.partId, b: w.otherId, compatibility: w.compatibility }))
  )
  const others = pairs.map((p) => (p.a === partId ? p.b : p.a))
  const names = await opsDb.part.findMany({
    where: { id: { in: others } },
    select: { id: true, partNo: true },
  })
  return pairs.map((p) => {
    const otherId = p.a === partId ? p.b : p.a
    return { ...p, otherId, otherPartNo: names.find((n) => n.id === otherId)?.partNo ?? '—' }
  })
}

export interface EquivalentsPage {
  toDecide: Array<{
    id: string
    a: { id: string; partNo: string; brand: string }
    b: { id: string; partNo: string; brand: string }
    relation: PartRelation
    source: string
    evidence: string[]
    spellingVariant: boolean
    createdAt: string
  }>
  accepted: Array<{
    a: { id: string; partNo: string }
    b: { id: string; partNo: string }
    relation: PartRelation
    origin: string
    decidedAt: string | null
  }>
}

export async function equivalentsPage(): Promise<EquivalentsPage> {
  const [proposed, decided, web] = await Promise.all([
    opsDb.partEquivalence.findMany({
      where: { status: 'proposed' },
      orderBy: { createdAt: 'desc' },
      take: 50,
      select: {
        id: true,
        relation: true,
        source: true,
        evidence: true,
        createdAt: true,
        partA: { select: { id: true, partNo: true, brand: true, partNoNorm: true } },
        partB: { select: { id: true, partNo: true, brand: true, partNoNorm: true } },
      },
    }),
    opsDb.partEquivalence.findMany({
      where: { status: 'accepted' },
      orderBy: { decidedAt: { sort: 'desc', nulls: 'last' } },
      take: 200,
      select: {
        relation: true,
        source: true,
        decidedAt: true,
        partA: { select: { id: true, partNo: true } },
        partB: { select: { id: true, partNo: true } },
      },
    }),
    websitePairs(null),
  ])
  const decidedKeys = new Set(decided.map((d) => orderPair(d.partA.id, d.partB.id).join('|')))
  const webIds = [...new Set(web.flatMap((w) => [w.partId, w.otherId]))]
  const webNames = webIds.length
    ? await opsDb.part.findMany({
        where: { id: { in: webIds } },
        select: { id: true, partNo: true },
      })
    : []
  const name = (id: string) => webNames.find((n) => n.id === id)?.partNo ?? '—'
  const seen = new Set<string>()
  const websiteRows = web.flatMap((w) => {
    const k = orderPair(w.partId, w.otherId).join('|')
    if (decidedKeys.has(k) || seen.has(k)) return []
    seen.add(k)
    const [a, b] = orderPair(w.partId, w.otherId)
    return [
      {
        a: { id: a, partNo: name(a) },
        b: { id: b, partNo: name(b) },
        relation: (w.compatibility === 'compatible' ? 'alternative' : 'equivalent') as PartRelation,
        origin: 'website',
        decidedAt: null,
      },
    ]
  })
  return {
    toDecide: proposed.map((p) => ({
      id: p.id,
      a: { id: p.partA.id, partNo: p.partA.partNo, brand: p.partA.brand },
      b: { id: p.partB.id, partNo: p.partB.partNo, brand: p.partB.brand },
      relation: p.relation,
      source: p.source,
      evidence: Array.isArray(p.evidence)
        ? (p.evidence as unknown[])
            .map((x) => (typeof x === 'string' ? x : JSON.stringify(x)))
            .slice(0, 4)
        : p.evidence && typeof p.evidence === 'object'
          ? Object.entries(p.evidence as Record<string, unknown>)
              .map(([k, v]) => `${k}: ${String(v)}`)
              .slice(0, 4)
          : [],
      spellingVariant: isSpellingVariant(p.partA, p.partB),
      createdAt: p.createdAt.toISOString(),
    })),
    accepted: [
      ...decided.map((d) => ({
        a: d.partA,
        b: d.partB,
        relation: d.relation,
        origin: d.source,
        decidedAt: d.decidedAt?.toISOString().slice(0, 10) ?? null,
      })),
      ...websiteRows,
    ],
  }
}

/** A person decides a proposed pair: a relation (accepted), or "not the same" (rejected, with a reason). */
export async function decidePair(
  by: By,
  i: { id: string; relation: PartRelation | null; reason: string | null }
): Promise<void> {
  if (!i.relation && !i.reason?.trim()) throw new SafeError('Say why they are not the same.')
  await opsDb.$transaction(async (tx) => {
    await setActor(tx, { kind: 'user', id: by.id })
    const row = await tx.partEquivalence.findUnique({
      where: { id: i.id },
      select: { status: true, partAId: true, relation: true },
    })
    if (!row) throw new SafeError('That pair was not found.')
    if (row.status !== 'proposed') throw new SafeError('That pair is already decided.')
    await writeTracked(
      tx,
      {
        actor: { kind: 'user', id: by.id },
        subjectType: 'part',
        subjectId: row.partAId,
        changes: [
          {
            field: 'equivalence',
            before: 'proposed',
            after: i.relation ?? 'rejected',
            kind: 'decision',
          },
        ],
        note: i.reason?.trim() || null,
      },
      (t) =>
        t.partEquivalence.update({
          where: { id: i.id },
          data: {
            status: i.relation ? 'accepted' : 'rejected',
            ...(i.relation ? { relation: i.relation } : {}),
            decidedById: by.id,
            decidedAt: new Date(),
          },
        })
    )
  }, TX_OPTIONS)
}

/** "Override in Ops": an Ops decision on a website pair (it wins over the website from then on). */
export async function overrideWebsitePair(
  by: By,
  i: { partAId: string; partBId: string; relation: PartRelation }
): Promise<void> {
  const [a, b] = orderPair(i.partAId, i.partBId)
  await opsDb.$transaction(async (tx) => {
    await setActor(tx, { kind: 'user', id: by.id })
    await writeTracked(
      tx,
      {
        actor: { kind: 'user', id: by.id },
        subjectType: 'part',
        subjectId: a,
        changes: [{ field: 'equivalence', before: 'website', after: i.relation, kind: 'decision' }],
        note: 'Overridden in Ops',
      },
      (t) =>
        t.partEquivalence.upsert({
          where: { partAId_partBId: { partAId: a, partBId: b } },
          create: {
            partAId: a,
            partBId: b,
            relation: i.relation,
            status: 'accepted',
            source: 'manual',
            decidedById: by.id,
            decidedAt: new Date(),
          },
          update: {
            relation: i.relation,
            status: 'accepted',
            source: 'manual',
            decidedById: by.id,
            decidedAt: new Date(),
          },
        })
    )
  }, TX_OPTIONS)
}

interface MergeRecord {
  survivorId: string
  mergedId: string
  aliasIds: string[]
  enquiryLineIds: string[]
  quoteLineIds: string[]
  lessonIds: string[]
  candidateIds: string[]
  at: string
}

/**
 * Merge a spelling variant's history into the survivor (the Owner): aliases (deduplicated by norm), enquiry lines,
 * supplier quote lines, lessons and intake candidates move; the merged part points at the survivor and is archived;
 * the moved ids are recorded so an undo inside 5 minutes puts each back. The survivor's stats are refreshed.
 */
export async function mergePartHistory(
  by: By,
  i: { survivorId: string; mergedId: string }
): Promise<void> {
  if (by.role !== 'owner') throw new SafeError('Only the Owner merges part history.')
  if (i.survivorId === i.mergedId) throw new SafeError('Pick two different parts.')
  const [s, m] = await Promise.all([
    opsDb.part.findUnique({
      where: { id: i.survivorId },
      select: {
        partNoNorm: true,
        brand: true,
        mergedIntoId: true,
        aliases: { select: { norm: true } },
      },
    }),
    opsDb.part.findUnique({
      where: { id: i.mergedId },
      select: { partNo: true, partNoNorm: true, brand: true, mergedIntoId: true },
    }),
  ])
  if (!s || !m) throw new SafeError('That part was not found.')
  if (s.mergedIntoId || m.mergedIntoId) throw new SafeError('One of these parts is already merged.')
  if (!isSpellingVariant(s, m))
    throw new SafeError('Only spelling variants of one part are merged.')
  await opsDb.$transaction(async (tx) => {
    await setActor(tx, { kind: 'user', id: by.id })
    const have = new Set(s.aliases.map((a) => a.norm))
    const aliases = await tx.partAlias.findMany({
      where: { partId: i.mergedId },
      select: { id: true, norm: true },
    })
    const movable = aliases.filter((a) => !have.has(a.norm))
    const [lines, quoteLines, lessons, candidates] = await Promise.all([
      tx.enquiryLine.findMany({ where: { partId: i.mergedId }, select: { id: true } }),
      tx.supplierQuoteLine.findMany({ where: { partId: i.mergedId }, select: { id: true } }),
      tx.lesson.findMany({ where: { partId: i.mergedId }, select: { id: true } }),
      tx.intakeLineCandidate.findMany({ where: { partId: i.mergedId }, select: { id: true } }),
    ])
    const rec: MergeRecord = {
      survivorId: i.survivorId,
      mergedId: i.mergedId,
      aliasIds: movable.map((a) => a.id),
      enquiryLineIds: lines.map((x) => x.id),
      quoteLineIds: quoteLines.map((x) => x.id),
      lessonIds: lessons.map((x) => x.id),
      candidateIds: candidates.map((x) => x.id),
      at: new Date().toISOString(),
    }
    await tx.partAlias.updateMany({
      where: { id: { in: rec.aliasIds } },
      data: { partId: i.survivorId },
    })
    await tx.enquiryLine.updateMany({
      where: { id: { in: rec.enquiryLineIds } },
      data: { partId: i.survivorId },
    })
    await tx.supplierQuoteLine.updateMany({
      where: { id: { in: rec.quoteLineIds } },
      data: { partId: i.survivorId },
    })
    await tx.lesson.updateMany({
      where: { id: { in: rec.lessonIds } },
      data: { partId: i.survivorId },
    })
    await tx.intakeLineCandidate.updateMany({
      where: { id: { in: rec.candidateIds } },
      data: { partId: i.survivorId },
    })
    await writeTracked(
      tx,
      {
        actor: { kind: 'user', id: by.id },
        subjectType: 'part',
        subjectId: i.mergedId,
        changes: [
          { field: 'merge', before: null, after: rec as unknown as string, kind: 'decision' },
        ],
        note: `History merged into the survivor (${rec.enquiryLineIds.length} lines, ${rec.quoteLineIds.length} quote lines)`,
      },
      (t) =>
        t.part.update({
          where: { id: i.mergedId },
          data: { mergedIntoId: i.survivorId, archivedAt: new Date() },
        })
    )
  }, TX_OPTIONS)
  await refreshPartStats([i.survivorId])
}

/** Undo a merge inside 5 minutes: every moved row goes back, the merged part comes back. */
export async function undoMerge(by: By, mergedId: string): Promise<void> {
  if (by.role !== 'owner') throw new SafeError('Only the Owner merges part history.')
  const ev = await opsDb.activityEvent.findFirst({
    where: { subjectType: 'part', subjectId: mergedId, field: 'merge' },
    orderBy: { at: 'desc' },
    select: { after: true },
  })
  const rec = ev?.after as unknown as MergeRecord | null
  if (!rec) throw new SafeError('No merge to undo.')
  if (Date.now() - Date.parse(rec.at) > UNDO_MS) throw new SafeError('The merge is final now.')
  await opsDb.$transaction(async (tx) => {
    await setActor(tx, { kind: 'user', id: by.id })
    await tx.partAlias.updateMany({
      where: { id: { in: rec.aliasIds } },
      data: { partId: mergedId },
    })
    await tx.enquiryLine.updateMany({
      where: { id: { in: rec.enquiryLineIds } },
      data: { partId: mergedId },
    })
    await tx.supplierQuoteLine.updateMany({
      where: { id: { in: rec.quoteLineIds } },
      data: { partId: mergedId },
    })
    await tx.lesson.updateMany({ where: { id: { in: rec.lessonIds } }, data: { partId: mergedId } })
    await tx.intakeLineCandidate.updateMany({
      where: { id: { in: rec.candidateIds } },
      data: { partId: mergedId },
    })
    await writeTracked(
      tx,
      {
        actor: { kind: 'user', id: by.id },
        subjectType: 'part',
        subjectId: mergedId,
        changes: [{ field: 'merge_undone', before: 'merged', after: 'restored', kind: 'decision' }],
      },
      (t) =>
        t.part.update({ where: { id: mergedId }, data: { mergedIntoId: null, archivedAt: null } })
    )
  }, TX_OPTIONS)
  await refreshPartStats([rec.survivorId, mergedId])
}
