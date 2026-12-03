import 'server-only'
import {
  classifyMatch,
  partNoNorm,
  scoreCatalogueCandidate,
  suggestionStatusFor,
  type MatchMethod,
  type MatchStatus,
  type SuggestionStatus,
} from '@indus/ops-core'
import { opsDb, Prisma } from '@indus/ops-db'
import { SafeError } from '../../lib/safe-message'
import { TX_OPTIONS } from '../../lib/tx-options'
import { setActor, writeTracked } from '../assistant/write-tracked'
import { getSettings } from '../settings/get'

/**
 * Board 59 · catalogue link (S29-T06): each enquiry line against the website catalogue, read only through the ops
 * catalogue views. Candidates come in four batched reads for the whole enquiry (variant numbers, product numbers,
 * cross-references, then the title for lines without a number), scored in ops-core and classified on the threshold
 * (settings catalogue.match). Lines already decided keep their decision. Saving writes the decisions, the lines'
 * catalogue link and the parts' link in one transaction; an unmatched part feeds the suggestions (board 166).
 * No stock and no availability wording anywhere: the catalogue says what exists, not what is on a shelf.
 */
type By = { id: string; role: 'owner' | 'helper' }

export interface MatchCandidate {
  productId: string
  variantPartNo: string | null
  title: string
  sku: string
  brandName: string | null
  url: string
  confidencePct: number
  method: MatchMethod
  reasons: string[]
}

export interface MatchLine {
  lineId: string
  lineNo: number
  description: string
  partNo: string | null
  partId: string | null
  best: MatchCandidate | null
  alternatives: MatchCandidate[]
  status: MatchStatus
  decided: boolean
}

export interface MatchView {
  enquiryId: string
  enquiryRef: string
  title: string
  thresholdPct: number
  available: boolean
  lines: MatchLine[]
  kpis: { matched: number; toCheck: number; noMatch: number; alreadyLinked: number }
}

type Product = { id: string; sku: string; title: string; brandName: string | null; url: string }

export async function matchLinesToCatalogue(enquiryKey: string): Promise<MatchView | null> {
  const e = await opsDb.enquiry.findFirst({
    where: /^[0-9a-f-]{36}$/i.test(enquiryKey) ? { id: enquiryKey } : { ref: enquiryKey },
    select: {
      id: true,
      ref: true,
      title: true,
      clientRef: true,
      lines: {
        where: { status: { not: 'cancelled' } },
        orderBy: { no: 'asc' },
        select: {
          id: true,
          no: true,
          description: true,
          requestedMake: true,
          clientPartNo: true,
          catalogueProductId: true,
          part: { select: { id: true, partNo: true, partNoNorm: true } },
        },
      },
    },
  })
  if (!e) return null
  const [settings] = await getSettings(['catalogue.match'] as const)
  const decisions = await opsDb.catalogueMatch.findMany({
    where: { enquiryLineId: { in: e.lines.map((l) => l.id) } },
  })
  const lineNorm = (l: (typeof e.lines)[number]) =>
    l.part?.partNoNorm || partNoNorm(l.clientPartNo) || null
  const norms = [...new Set(e.lines.map(lineNorm).filter((n): n is string => !!n && n.length >= 3))]
  const textLines = e.lines.filter((l) => !lineNorm(l) && l.description.trim().length >= 4)
  let available = true
  let products: Product[] = []
  let variants: Array<{ partNumber: string; partNumberNorm: string; productId: string }> = []
  let crossRefs: Array<{ productId: string; competitorMpnNorm: string; compatibility: string }> = []
  let byTitle: Array<{ lineId: string; productId: string; similarity: number }> = []
  let byMpn: Array<{ id: string; mpnNorm: string | null }> = []
  try {
    ;[variants, byMpn, crossRefs] = await Promise.all([
      norms.length
        ? opsDb.catalogueVariant.findMany({ where: { partNumberNorm: { in: norms } } })
        : [],
      norms.length
        ? opsDb.catalogueProduct.findMany({
            where: { mpnNorm: { in: norms } },
            select: { id: true, mpnNorm: true },
          })
        : [],
      norms.length
        ? opsDb.catalogueCrossRef.findMany({
            where: { competitorMpnNorm: { in: norms } },
            select: { productId: true, competitorMpnNorm: true, compatibility: true },
          })
        : [],
    ])
    byTitle = textLines.length
      ? await opsDb.$queryRaw<
          Array<{ lineId: string; productId: string; similarity: number }>
        >(Prisma.sql`
          SELECT l.id AS "lineId", t."id" AS "productId", t.sim AS similarity
            FROM unnest(${textLines.map((l) => l.id)}::uuid[], ${textLines.map((l) => l.description.toLowerCase())}::text[]) AS l(id, d)
            CROSS JOIN LATERAL (
              SELECT cp."id", ops.trgm_similarity(lower(cp."title"), l.d) AS sim
                FROM ops.catalogue_product_v cp
               WHERE ops.trgm_similarity(lower(cp."title"), l.d) > 0.3
               ORDER BY sim DESC LIMIT 3
            ) t`)
      : []
    const ids = [
      ...new Set([
        ...variants.map((v) => v.productId),
        ...byMpn.map((p) => p.id),
        ...crossRefs.map((c) => c.productId),
        ...byTitle.map((t) => t.productId),
        ...e.lines.flatMap((l) => (l.catalogueProductId ? [l.catalogueProductId] : [])),
      ]),
    ]
    products = ids.length
      ? await opsDb.catalogueProduct.findMany({
          where: { id: { in: ids } },
          select: { id: true, sku: true, title: true, brandName: true, url: true },
        })
      : []
  } catch {
    available = false
  }
  const product = (id: string) => products.find((p) => p.id === id)
  const lines: MatchLine[] = e.lines.map((l) => {
    const norm = lineNorm(l)
    const cands: MatchCandidate[] = []
    const add = (
      productId: string,
      variantPartNo: string | null,
      score: ReturnType<typeof scoreCatalogueCandidate>
    ) => {
      const p = product(productId)
      if (!p || cands.some((c) => c.productId === productId)) return
      cands.push({
        productId,
        variantPartNo,
        title: p.title,
        sku: p.sku,
        brandName: p.brandName,
        url: p.url,
        ...score,
      })
    }
    if (norm) {
      for (const p of byMpn.filter((x) => x.mpnNorm === norm))
        add(
          p.id,
          null,
          scoreCatalogueCandidate(l.requestedMake, {
            method: 'mpn_exact',
            brandName: product(p.id)?.brandName ?? null,
          })
        )
      for (const v of variants.filter((x) => x.partNumberNorm === norm))
        add(
          v.productId,
          v.partNumber,
          scoreCatalogueCandidate(l.requestedMake, {
            method: 'variant_exact',
            brandName: product(v.productId)?.brandName ?? null,
          })
        )
      for (const x of crossRefs.filter((c) => c.competitorMpnNorm === norm))
        add(
          x.productId,
          null,
          scoreCatalogueCandidate(l.requestedMake, {
            method: 'cross_ref',
            brandName: product(x.productId)?.brandName ?? null,
            crossRefCompatibility: x.compatibility,
          })
        )
    }
    for (const t of byTitle.filter((x) => x.lineId === l.id))
      add(
        t.productId,
        null,
        scoreCatalogueCandidate(l.requestedMake, {
          method: 'trigram',
          brandName: product(t.productId)?.brandName ?? null,
          similarity: t.similarity,
        })
      )
    cands.sort((a, b) => b.confidencePct - a.confidencePct)
    const decided = decisions.find((d) => d.enquiryLineId === l.id)
    const best = decided?.catalogueProductId
      ? (cands.find((c) => c.productId === decided.catalogueProductId) ??
        (product(decided.catalogueProductId)
          ? {
              productId: decided.catalogueProductId,
              variantPartNo: decided.catalogueVariantPartNo,
              title: product(decided.catalogueProductId)!.title,
              sku: product(decided.catalogueProductId)!.sku,
              brandName: product(decided.catalogueProductId)!.brandName,
              url: product(decided.catalogueProductId)!.url,
              confidencePct: Number(decided.confidencePct ?? 100),
              method: decided.method as MatchMethod,
              reasons: ['Decided'],
            }
          : null))
      : (cands[0] ?? null)
    return {
      lineId: l.id,
      lineNo: l.no,
      description: l.description,
      partNo: l.part?.partNo ?? l.clientPartNo ?? null,
      partId: l.part?.id ?? null,
      best,
      alternatives: cands.filter((c) => c.productId !== best?.productId).slice(0, 3),
      status:
        (decided?.status as MatchStatus | undefined) ??
        classifyMatch(best?.confidencePct ?? null, settings.thresholdPct),
      decided: !!decided,
    }
  })
  return {
    enquiryId: e.id,
    enquiryRef: e.ref,
    title: e.clientRef ?? e.ref,
    thresholdPct: settings.thresholdPct,
    available,
    lines,
    kpis: {
      matched: lines.filter((l) => l.status === 'matched' && !l.decided).length,
      toCheck: lines.filter((l) => l.status === 'to_check').length,
      noMatch: lines.filter((l) => l.status === 'no_match').length,
      alreadyLinked: lines.filter((l) => l.decided && l.status === 'matched').length,
    },
  }
}

export interface MatchDecision {
  lineId: string
  productId: string | null
  variantPartNo: string | null
  confidencePct: number | null
  method: MatchMethod
  status: MatchStatus
  /** Owner only: suggest an unmatched part regardless of the threshold. */
  suggestAnyway?: boolean | undefined
}

/** Save the decisions in one transaction: catalogue_match, the lines' and parts' catalogue link, suggestions. */
export async function saveCatalogueMatches(
  by: By,
  i: { enquiryId: string; decisions: MatchDecision[] }
): Promise<number> {
  if (i.decisions.some((d) => d.suggestAnyway) && by.role !== 'owner')
    throw new SafeError('Only the Owner suggests a part below the threshold.')
  const lines = await opsDb.enquiryLine.findMany({
    where: { enquiryId: i.enquiryId, id: { in: i.decisions.map((d) => d.lineId) } },
    select: { id: true, no: true, partId: true },
  })
  if (lines.length !== i.decisions.length) throw new SafeError('A line is not on this enquiry.')
  const [settings] = await getSettings(['parts.catalogue_suggest'] as const)
  await opsDb.$transaction(async (tx) => {
    await setActor(tx, { kind: 'user', id: by.id })
    for (const d of i.decisions) {
      const line = lines.find((l) => l.id === d.lineId)!
      const linked = d.status === 'matched' && d.productId
      await tx.catalogueMatch.upsert({
        where: { enquiryLineId: d.lineId },
        create: {
          enquiryLineId: d.lineId,
          partId: line.partId,
          catalogueProductId: d.productId,
          catalogueVariantPartNo: d.variantPartNo,
          confidencePct: d.confidencePct != null ? new Prisma.Decimal(d.confidencePct) : null,
          method: d.method,
          status: d.status,
          decidedById: by.id,
          decidedAt: new Date(),
        },
        update: {
          catalogueProductId: d.productId,
          catalogueVariantPartNo: d.variantPartNo,
          confidencePct: d.confidencePct != null ? new Prisma.Decimal(d.confidencePct) : null,
          method: d.method,
          status: d.status,
          decidedById: by.id,
          decidedAt: new Date(),
        },
      })
      await writeTracked(
        tx,
        {
          actor: { kind: 'user', id: by.id },
          enquiryId: i.enquiryId,
          subjectType: 'enquiry_line',
          subjectId: d.lineId,
          changes: [
            {
              field: 'catalogueProductId',
              before: null,
              after: linked ? d.productId : null,
              kind: 'other',
            },
          ],
          note: `Catalogue: ${d.status.replace('_', ' ')}`,
        },
        (t) =>
          t.enquiryLine.update({
            where: { id: d.lineId },
            data: {
              catalogueProductId: linked ? d.productId : null,
              catalogueVariantPartNo: linked ? d.variantPartNo : null,
            },
          })
      )
      if (linked && line.partId)
        await tx.part.update({
          where: { id: line.partId },
          data: { catalogueProductId: d.productId },
        })
      if (d.status === 'no_match' && line.partId) {
        const stat = await tx.partStat.findUnique({
          where: { partId: line.partId },
          select: { asked6m: true, clients6m: true, onWebsite: true },
        })
        const existing = await tx.catalogueSuggestion.findUnique({
          where: { partId: line.partId },
          select: { status: true },
        })
        const status: SuggestionStatus = d.suggestAnyway
          ? existing && ['sent', 'drafted', 'published'].includes(existing.status)
            ? (existing.status as SuggestionStatus)
            : 'suggested'
          : suggestionStatusFor(
              stat ?? { asked6m: 0, clients6m: 0, onWebsite: false },
              (existing?.status as SuggestionStatus | undefined) ?? null,
              settings
            )
        await tx.catalogueSuggestion.upsert({
          where: { partId: line.partId },
          create: {
            partId: line.partId,
            status,
            askedCount: stat?.asked6m ?? 0,
            clientCount: stat?.clients6m ?? 0,
          },
          update: { status },
        })
      }
    }
  }, TX_OPTIONS)
  return i.decisions.length
}
