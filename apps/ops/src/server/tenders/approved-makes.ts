import 'server-only'
import { checkLine, lineMatchesCommodity, type VendorLineCheck } from '@indus/ops-core'
import { opsDb, type $Enums, type Prisma } from '@indus/ops-db'
import type { AuditEntry } from '../../lib/audit'
import { SafeError } from '../../lib/safe-message'
import { TX_OPTIONS } from '../../lib/tx-options'
import { setActor } from '../assistant/write-tracked'
import { applyLineEditsTx, emitLinesChanged } from '../enquiry/lines'
import { defaultPrintText } from '../quotes/deviations'

/**
 * The approved-make check (S32-T04, board 175). Each confirmed quote line on a tender is checked against the
 * buyer's approved makes for the line's commodity (lists from the tender's documents, or remembered from the
 * buyer's earlier tenders). Results are stored per quote line; a person's decision on a not-listed offer is kept:
 * ask the suppliers for a listed make (the S14 line path, so the RFQ update goes to every supplier on the line,
 * Draft and ask), offer it as an alternative with a justified deviation (the S16 register, so it prints on the
 * deviation list), or exclude it (it can no longer be picked on Compare, and a current pick of it is undone).
 */
type Tx = Prisma.TransactionClient
type Actor = { id: string; role: 'owner' | 'helper' }

export interface CommodityList {
  commodity: string
  makes: Array<{ make: string; aliases: string[] }>
  sourcePage: number | null
  sourceSpanId: string | null
  /** The tender ref the list was remembered from, when this tender did not extract one. */
  rememberedFrom: string | null
}

export interface VendorLine {
  lineId: string
  no: number
  description: string
  commodity: string | null
  offers: Array<{
    quoteLineId: string
    supplierId: string
    supplierName: string
    make: string | null
  }>
}

export interface VendorInput {
  tenderId: string
  tenderRef: string
  enquiryId: string
  lists: CommodityList[]
  lines: VendorLine[]
}

/** The buyer's lists and the tender's lines with their confirmed offers; lines mapped to a commodity by words. */
export async function loadVendorInput(
  db: Tx | typeof opsDb,
  tenderId: string
): Promise<VendorInput> {
  const t = await db.tender.findUniqueOrThrow({
    where: { id: tenderId },
    select: { id: true, tenderRef: true, enquiryId: true, buyerCompanyId: true },
  })
  const [makes, lines] = await Promise.all([
    t.buyerCompanyId
      ? db.approvedMake.findMany({
          where: { buyerId: t.buyerCompanyId },
          orderBy: [{ commodity: 'asc' }, { make: 'asc' }],
          select: {
            commodity: true,
            make: true,
            aliases: true,
            tenderId: true,
            lastTenderRef: true,
            sourcePage: true,
            sourceSpanId: true,
          },
        })
      : Promise.resolve([]),
    db.enquiryLine.findMany({
      where: { enquiryId: t.enquiryId, cancelledAt: null },
      orderBy: { no: 'asc' },
      select: {
        id: true,
        no: true,
        description: true,
        quoteLines: {
          where: { quote: { status: 'confirmed' } },
          select: {
            id: true,
            offeredMake: true,
            quote: { select: { supplierId: true, supplier: { select: { name: true } } } },
          },
        },
      },
    }),
  ])
  const byCommodity = new Map<string, CommodityList>()
  for (const m of makes) {
    const own = m.tenderId === t.id
    const c = byCommodity.get(m.commodity) ?? {
      commodity: m.commodity,
      makes: [],
      sourcePage: null,
      sourceSpanId: null,
      rememberedFrom: null,
    }
    c.makes.push({ make: m.make, aliases: m.aliases })
    if (own) {
      c.sourcePage ??= m.sourcePage
      c.sourceSpanId ??= m.sourceSpanId
    }
    byCommodity.set(m.commodity, c)
  }
  for (const c of byCommodity.values()) {
    const ownRows = makes.filter((m) => m.commodity === c.commodity && m.tenderId === t.id)
    if (!ownRows.length)
      c.rememberedFrom =
        makes.find((m) => m.commodity === c.commodity)?.lastTenderRef ?? 'an earlier tender'
  }
  const lists = [...byCommodity.values()]
  return {
    tenderId: t.id,
    tenderRef: t.tenderRef,
    enquiryId: t.enquiryId,
    lists,
    lines: lines.map((l) => ({
      lineId: l.id,
      no: l.no,
      description: l.description,
      commodity:
        lists.find((c) => lineMatchesCommodity(l.description, c.commodity))?.commodity ?? null,
      offers: l.quoteLines.map((q) => ({
        quoteLineId: q.id,
        supplierId: q.quote.supplierId,
        supplierName: q.quote.supplier.name,
        make: q.offeredMake,
      })),
    })),
  }
}

export interface LineResult {
  lineId: string
  commodity: string | null
  check: VendorLineCheck
}

/** Pure: each line's offers against its commodity's list (lines with no commodity have no list). */
export function computeChecks(
  input: VendorInput,
  mapped: ReadonlyMap<string, string | null> = new Map()
): LineResult[] {
  return input.lines
    .filter((l) => l.offers.length)
    .map((l) => {
      const commodity = l.commodity ?? mapped.get(l.lineId) ?? null
      const list = commodity ? input.lists.find((c) => c.commodity === commodity) : null
      return {
        lineId: l.lineId,
        commodity,
        check: checkLine({
          approvedMakes: list ? list.makes : null,
          offers: l.offers.map((o) => ({
            quoteLineId: o.quoteLineId,
            supplierId: o.supplierId,
            make: o.make,
          })),
        }),
      }
    })
}

/**
 * Upsert the results (unknown makes are not written: they are questions). A row a person decided keeps its
 * decision and result. Returns the counts for the strip line.
 */
export async function writeChecks(
  tx: Tx,
  input: VendorInput,
  results: readonly LineResult[]
): Promise<{ offers: number; notListed: number; excluded: number; unknown: number }> {
  const counts = { offers: 0, notListed: 0, excluded: 0, unknown: 0 }
  const ids = new Map<string, string>()
  for (const r of results)
    for (const o of r.check.offers) {
      counts.offers += 1
      if (o.result === 'unknown') {
        counts.unknown += 1
        continue
      }
      if (o.result === 'not_listed') counts.notListed += 1
      if (o.result === 'excluded') counts.excluded += 1
      const existing = await tx.approvedMakeCheck.findFirst({
        where: { tenderId: input.tenderId, supplierQuoteLineId: o.quoteLineId },
        select: { id: true, decision: true },
      })
      const data = {
        lineId: r.lineId,
        supplierId: o.supplierId,
        commodity: r.commodity,
        offeredMake: o.make ?? 'Not stated',
      }
      if (existing) {
        await tx.approvedMakeCheck.update({
          where: { id: existing.id },
          data: existing.decision
            ? data
            : { ...data, result: o.result as $Enums.VendorCheckResult },
        })
        ids.set(o.quoteLineId, existing.id)
      } else {
        const row = await tx.approvedMakeCheck.create({
          data: {
            tenderId: input.tenderId,
            supplierQuoteLineId: o.quoteLineId,
            result: o.result as $Enums.VendorCheckResult,
            ...data,
          },
          select: { id: true },
        })
        ids.set(o.quoteLineId, row.id)
      }
    }
  // Coverage links once every row exists.
  for (const r of results)
    for (const o of r.check.offers)
      if (o.coveredBy && ids.has(o.quoteLineId))
        await tx.approvedMakeCheck.update({
          where: { id: ids.get(o.quoteLineId)! },
          data: { coveredByCheckId: ids.get(o.coveredBy) ?? null },
        })
  return counts
}

export type VendorDecision =
  | { decision: 'offer_approved_make' }
  | { decision: 'deviate'; justification: string }
  | { decision: 'exclude' }

/** A person's decision on a not-listed offer (board 175's option cards). */
export async function decideVendorCheck(
  checkId: string,
  d: VendorDecision,
  actor: Actor
): Promise<{ audit: AuditEntry[]; relayed: boolean }> {
  let enquiryId = ''
  let changes: Awaited<ReturnType<typeof applyLineEditsTx>> = []
  const audit = await opsDb.$transaction(async (tx) => {
    await setActor(tx, { kind: 'user', id: actor.id })
    const c = await tx.approvedMakeCheck.findUnique({
      where: { id: checkId },
      select: {
        id: true,
        result: true,
        decision: true,
        offeredMake: true,
        commodity: true,
        supplierQuoteLineId: true,
        lineId: true,
        line: { select: { no: true, enquiryId: true } },
        tenderId: true,
      },
    })
    if (!c || !c.tenderId) throw new SafeError('That check is not here.')
    enquiryId = c.line.enquiryId
    if (c.result === 'listed')
      throw new SafeError('That offer is on the buyer’s list; nothing to decide.')
    const t = await tx.tender.findUniqueOrThrow({
      where: { id: c.tenderId },
      select: { buyerCompanyId: true },
    })
    const listed =
      t.buyerCompanyId && c.commodity
        ? (
            await tx.approvedMake.findMany({
              where: { buyerId: t.buyerCompanyId, commodity: c.commodity },
              orderBy: { make: 'asc' },
              select: { make: true },
            })
          ).map((m) => m.make)
        : []
    const now = new Date()
    if (d.decision === 'deviate') {
      const j = d.justification.trim()
      if (j.length < 10)
        throw new SafeError('Say why the alternative make is acceptable (10 characters at least).')
      const asked = listed.length ? listed.join(' or ') : 'a listed make'
      const dev = await tx.deviation.create({
        data: {
          enquiryLineId: c.lineId,
          supplierQuoteLineId: c.supplierQuoteLineId,
          field: 'make',
          asked,
          offered: c.offeredMake,
          status: 'accepted',
          printText: `${defaultPrintText(c.line.no, 'make', asked, c.offeredMake)} ${j}`,
          decidedById: actor.id,
          decidedAt: now,
        },
        select: { id: true },
      })
      await tx.approvedMakeCheck.update({
        where: { id: c.id },
        data: {
          decision: 'deviate',
          justification: j,
          deviationId: dev.id,
          result: 'offered_as_alternative',
          decidedById: actor.id,
          decidedAt: now,
        },
      })
    } else if (d.decision === 'exclude') {
      await tx.approvedMakeCheck.update({
        where: { id: c.id },
        data: { decision: 'exclude', result: 'excluded', decidedById: actor.id, decidedAt: now },
      })
      if (c.supplierQuoteLineId)
        await tx.lineSelection.updateMany({
          where: {
            enquiryLineId: c.lineId,
            supplierQuoteLineId: c.supplierQuoteLineId,
            isCurrent: true,
          },
          data: { isCurrent: false },
        })
    } else {
      if (!listed.length) throw new SafeError('There is no list for this commodity to ask for.')
      changes = await applyLineEditsTx(tx, {
        enquiryId,
        edits: [
          {
            kind: 'spec_update',
            lineId: c.lineId,
            specNotes: `Please quote ${listed.join(' or ')} for item ${c.line.no}; only these makes are accepted.`,
          },
        ],
        actor: { kind: 'user', id: actor.id },
        cause: { type: 'enquiry', id: enquiryId },
      })
      await tx.approvedMakeCheck.update({
        where: { id: c.id },
        data: {
          decision: 'offer_approved_make',
          result: 'excluded',
          decidedById: actor.id,
          decidedAt: now,
        },
      })
    }
    return [
      {
        subjectType: 'enquiry' as const,
        subjectId: enquiryId,
        enquiryId,
        kind: 'decision' as const,
        field: 'tender.approved_make',
        before: c.result,
        after: d.decision,
        note: `Line ${c.line.no}: ${c.offeredMake} · ${d.decision.replace(/_/g, ' ')}`,
      },
    ]
  }, TX_OPTIONS)
  if (changes.length)
    await emitLinesChanged({ enquiryId, cause: { type: 'enquiry', id: enquiryId } }, changes)
  return { audit, relayed: changes.length > 0 }
}

/** Correct or add a buyer's list by hand (sourceRef "manual"); makes not in the new list are removed. */
export async function editApprovedMakes(
  tx: Tx,
  buyerId: string,
  commodity: string,
  makes: readonly string[]
): Promise<AuditEntry[]> {
  const clean = [...new Set(makes.map((m) => m.trim()).filter(Boolean))]
  const c = commodity.trim().toLowerCase()
  if (!c) throw new SafeError('Name the commodity.')
  const before = await tx.approvedMake.findMany({
    where: { buyerId, commodity: c },
    select: { make: true },
  })
  await tx.approvedMake.deleteMany({ where: { buyerId, commodity: c, make: { notIn: clean } } })
  for (const make of clean)
    await tx.approvedMake.upsert({
      where: { buyerId_commodity_make: { buyerId, commodity: c, make } },
      create: { buyerId, commodity: c, make, sourceRef: 'manual' },
      update: {},
    })
  return [
    {
      subjectType: 'company',
      subjectId: buyerId,
      kind: 'settings',
      field: `approved_makes.${c}`,
      before: before.map((b) => b.make),
      after: clean,
    },
  ]
}

/** S16 selection guard: an offer excluded for the tender cannot be picked. */
export async function excludedForTender(tx: Tx, supplierQuoteLineId: string): Promise<boolean> {
  return (
    (await tx.approvedMakeCheck.count({ where: { supplierQuoteLineId, result: 'excluded' } })) > 0
  )
}
