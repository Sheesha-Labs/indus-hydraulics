import 'server-only'
import { createHash } from 'node:crypto'
import {
  computeLanded,
  landedInputsKey,
  parseDecimal,
  toDecimalString,
  type ComponentOverride,
  type FreightMode,
  type LandedFallbacks,
  type LandedInput,
  type LandedKind,
  type LessonAssumption,
  type RateCard,
} from '@indus/ops-core'
import { opsDb, type Prisma } from '@indus/ops-db'
import { SafeError } from '../../lib/safe-message'
import { TX_OPTIONS } from '../../lib/tx-options'
import { bumpCounters, recordCounterKey } from '../assistant/live-counter'
import { setActor, writeTracked } from '../assistant/write-tracked'
import { getSetting } from '../settings/get'

/**
 * Landed cost per confirmed supplier quote line (S16-T01, C38, board 149). Loads the quote, its lines, the delivery
 * point, the client's quotation currency, rate cards, HS duty rates, lessons and the overrides people made; computes
 * in ops-core; and, in one transaction, replaces the current row of each line only when its inputs changed (the
 * inputs hash). Locked quote FX is used as it is: nothing here refetches a rate.
 */
type Tx = Prisma.TransactionClient

const MONTH = new Intl.DateTimeFormat('en-GB', { month: 'short', year: 'numeric', timeZone: 'UTC' })

export async function landedFallbacks(): Promise<LandedFallbacks> {
  const d = await getSetting('landed.defaults')
  return {
    freightPct: String(d.freightPct),
    insurancePct: String(d.insurancePct),
    dutyPct: String(d.dutyPct),
    bankPct: String(d.bankPct),
  }
}

const sha = (s: string) => createHash('sha256').update(s).digest('hex')
/** "30.00" and the stored "30" hash alike. */
const norm = (v: string) => toDecimalString(parseDecimal(v))

function lessonEffect(effect: unknown): Omit<LessonAssumption, 'lessonId' | 'text'> | null {
  const l = (effect as { landed?: Record<string, unknown> } | null)?.landed
  if (!l || typeof l.freightMode !== 'string') return null
  return {
    freightMode: l.freightMode as FreightMode,
    ...(typeof l.whenLeadWeeksUnder === 'number'
      ? { whenLeadWeeksUnder: l.whenLeadWeeksUnder }
      : {}),
    ...(typeof l.whenLeadWeeksOver === 'number' ? { whenLeadWeeksOver: l.whenLeadWeeksOver } : {}),
  }
}

async function loadQuote(quoteId: string) {
  return opsDb.supplierQuote.findUniqueOrThrow({
    where: { id: quoteId },
    select: {
      id: true,
      status: true,
      supplierId: true,
      enquiryId: true,
      currency: true,
      incoterm: true,
      fxRateToAed: true,
      fxRateId: true,
      fxRateDate: true,
      enquiry: {
        select: {
          ref: true,
          deliveryPoint: true,
          client: { select: { clientProfile: { select: { quotingCurrency: true } } } },
        },
      },
      lines: {
        where: { enquiryLineId: { not: null }, unitPrice: { not: null } },
        select: {
          id: true,
          enquiryLineId: true,
          unitPrice: true,
          moq: true,
          leadTimeDays: true,
          weightKg: true,
          volumeM3: true,
          hsCode: true,
          enquiryLine: {
            select: {
              qty: true,
              hsCode: true,
              tradeGroup: { select: { tradeId: true } },
              partId: true,
            },
          },
          landedCosts: {
            where: { isCurrent: true },
            select: {
              id: true,
              inputsHash: true,
              components: {
                where: { basis: 'override' },
                select: { kind: true, amountAed: true, overrideReason: true, overriddenById: true },
              },
            },
          },
        },
      },
    },
  })
}

type QuoteRow = Awaited<ReturnType<typeof loadQuote>>

/** Rate cards to the delivery point valid today, HS rates, lessons, the quotation rate and override initials. */
async function loadContext(q: QuoteRow) {
  const today = new Date(new Date().toISOString().slice(0, 10))
  const codes = [
    ...new Set(
      q.lines.map((l) => l.enquiryLine?.hsCode ?? l.hsCode).filter((c): c is string => !!c)
    ),
  ]
  const tradeIds = [
    ...new Set(
      q.lines.map((l) => l.enquiryLine?.tradeGroup?.tradeId).filter((t): t is string => !!t)
    ),
  ]
  const partIds = [
    ...new Set(q.lines.map((l) => l.enquiryLine?.partId).filter((p): p is string => !!p)),
  ]
  const quoting = q.enquiry.client?.clientProfile?.quotingCurrency ?? 'USD'
  const overriders = [
    ...new Set(
      q.lines.flatMap((l) =>
        l.landedCosts.flatMap((c) => c.components.map((x) => x.overriddenById))
      )
    ),
  ].filter((x): x is string => !!x)
  const [cards, hs, lessons, quoteRate, users] = await Promise.all([
    q.enquiry.deliveryPoint
      ? opsDb.freightRateCard.findMany({
          where: {
            destination: { equals: q.enquiry.deliveryPoint, mode: 'insensitive' },
            OR: [{ validTo: null }, { validTo: { gte: today } }],
            AND: [{ OR: [{ validFrom: null }, { validFrom: { lte: today } }] }],
          },
          orderBy: { validFrom: 'desc' },
          select: {
            id: true,
            mode: true,
            ratePerKg: true,
            ratePerCbm: true,
            minCharge: true,
            currency: true,
            origin: true,
            validFrom: true,
            forwarder: { select: { name: true } },
          },
        })
      : [],
    codes.length ? opsDb.hsCode.findMany({ where: { code: { in: codes } } }) : [],
    opsDb.lesson.findMany({
      where: {
        active: true,
        effect: { not: { equals: null } as never },
        OR: [
          { scope: 'supplier', companyId: q.supplierId },
          ...(tradeIds.length ? [{ scope: 'trade' as const, tradeId: { in: tradeIds } }] : []),
          ...(partIds.length ? [{ scope: 'part' as const, partId: { in: partIds } }] : []),
          { scope: 'general' },
        ],
      },
      orderBy: { createdAt: 'desc' },
      select: { id: true, scope: true, tradeId: true, partId: true, text: true, effect: true },
    }),
    quoting === 'AED' || quoting === q.currency
      ? null
      : opsDb.fxRate.findFirst({
          where: { currency: quoting, source: { in: ['cbuae', 'manual'] } },
          orderBy: { rateDate: 'desc' },
          select: { rateToAed: true },
        }),
    overriders.length
      ? opsDb.user.findMany({
          where: { id: { in: overriders } },
          select: { id: true, initials: true },
        })
      : [],
  ])
  const quotationFx =
    quoting === 'AED'
      ? '1'
      : quoting === q.currency
        ? (q.fxRateToAed?.toString() ?? null)
        : (quoteRate?.rateToAed.toString() ?? null)
  // Card currencies at the latest stored rate (AED cards need none).
  const cardCcy = [...new Set(cards.map((c) => c.currency).filter((c) => c !== 'AED'))]
  const cardRates = cardCcy.length
    ? await opsDb.fxRate.findMany({
        where: { currency: { in: cardCcy }, source: { in: ['cbuae', 'manual'] } },
        orderBy: { rateDate: 'desc' },
        distinct: ['currency'],
        select: { currency: true, rateToAed: true },
      })
    : []
  const rateOf = new Map(cardRates.map((r) => [r.currency, r.rateToAed.toString()]))
  const rateCards: RateCard[] = cards.flatMap((c) => {
    const fx = c.currency === 'AED' ? '1' : rateOf.get(c.currency)
    if (!fx) return []
    return [
      {
        id: c.id,
        label: `${c.forwarder.name} rate card${c.validFrom ? ` ${MONTH.format(c.validFrom)}` : ''}`,
        mode: c.mode as FreightMode,
        ratePerKg: c.ratePerKg?.toString() ?? null,
        ratePerCbm: c.ratePerCbm?.toString() ?? null,
        minCharge: c.minCharge?.toString() ?? null,
        currency: c.currency,
        fxToAed: fx,
      },
    ]
  })
  return {
    rateCards,
    origin: cards[0]?.origin ?? null,
    duty: new Map(hs.map((h) => [h.code, h.dutyPct.toString()])),
    lessons,
    quoting,
    quotationFx,
    initials: new Map(users.map((u) => [u.id, u.initials])),
  }
}

type Ctx = Awaited<ReturnType<typeof loadContext>>
type Line = QuoteRow['lines'][number]

function inputFor(q: QuoteRow, l: Line, ctx: Ctx, overrides: ComponentOverride[]): LandedInput {
  const el = l.enquiryLine!
  const hsCode = el.hsCode ?? l.hsCode ?? null
  const lessons: LessonAssumption[] = ctx.lessons
    .filter(
      (x) =>
        x.scope === 'supplier' ||
        x.scope === 'general' ||
        (x.scope === 'trade' && x.tradeId === el.tradeGroup?.tradeId) ||
        (x.scope === 'part' && x.partId === el.partId)
    )
    .flatMap((x) => {
      const e = lessonEffect(x.effect)
      return e ? [{ lessonId: x.id, text: x.text, ...e }] : []
    })
  return {
    supplierUnitPrice: l.unitPrice!.toString(),
    supplierCurrency: q.currency ?? 'AED',
    fxRateToAed:
      q.currency === 'AED' || !q.currency ? '1' : q.fxRateToAed!.toDecimalPlaces(4).toString(),
    incoterm: q.incoterm,
    qty: el.qty.toString(),
    moq: l.moq?.toString() ?? null,
    leadWeeks: l.leadTimeDays != null ? Math.ceil(l.leadTimeDays / 7) : null,
    weightKgPerUnit: l.weightKg?.toString() ?? null,
    volumeCbmPerUnit: l.volumeM3?.toString() ?? null,
    hsCode,
    dutyPct: hsCode ? (ctx.duty.get(hsCode) ?? null) : null,
    freight: { rateCards: ctx.rateCards, origin: ctx.origin, destination: q.enquiry.deliveryPoint },
    overrides,
    lessons,
    quotationFxToAed: ctx.quotationFx,
  }
}

function currentOverrides(l: Line, ctx: Ctx): ComponentOverride[] {
  return (l.landedCosts[0]?.components ?? []).map((c) => ({
    kind: c.kind as LandedKind,
    amountAed: norm(c.amountAed.toString()),
    by: (c.overriddenById && ctx.initials.get(c.overriddenById)) || 'Person',
    byId: c.overriddenById ?? undefined,
    reason: c.overrideReason ?? '',
  }))
}

async function writeLanded(
  tx: Tx,
  q: QuoteRow,
  l: Line,
  ctx: Ctx,
  input: LandedInput,
  fallbacks: LandedFallbacks
): Promise<string | null> {
  const hash = sha(landedInputsKey(input, fallbacks))
  const prev = l.landedCosts[0]
  if (prev?.inputsHash === hash) return null
  const r = computeLanded(input, fallbacks)
  if (prev) await tx.landedCost.update({ where: { id: prev.id }, data: { isCurrent: false } })
  const row = await tx.landedCost.create({
    data: {
      supplierQuoteLineId: l.id,
      enquiryLineId: l.enquiryLineId!,
      deliveryPoint: q.enquiry.deliveryPoint,
      supplierUnitPrice: input.supplierUnitPrice,
      supplierCurrency: input.supplierCurrency,
      fxRateToAed: input.fxRateToAed,
      fxRateId: q.fxRateId,
      fxRateDate: q.fxRateDate,
      convertedUnitAed: r.convertedUnitAed,
      landedUnitAed: r.landedUnitAed,
      landedUnitQuote: r.landedUnitQuote,
      quotationCurrency: ctx.quoting,
      qty: input.qty,
      weightKgPerUnit: input.weightKgPerUnit ?? null,
      volumeCbmPerUnit: input.volumeCbmPerUnit ?? null,
      hsCode: input.hsCode ?? null,
      moqWasteAed: r.moqWasteAed,
      freightMode: r.freightMode,
      warnings: r.warnings,
      inputsHash: hash,
      components: {
        create: r.components.map((c) => ({
          kind: c.kind,
          basis: c.basis,
          amountAed: c.amountAed,
          pct: c.pct ?? null,
          sourceText: c.sourceText,
          rateCardId: c.rateCardId ?? null,
          lessonId: c.lessonId ?? null,
          overriddenById: c.overriddenById ?? null,
          overrideReason: c.overrideReason ?? null,
          overriddenAt: c.basis === 'override' ? new Date() : null,
        })),
      },
    },
    select: { id: true },
  })
  return row.id
}

/**
 * Lands every mapped, priced line of a confirmed quote. `overrideFor` replaces one line's override list (the
 * drawer's override and clear). Returns the number of rows written (0 when nothing changed).
 */
export async function computeLandedForQuote(
  quoteId: string,
  opts: { overrideFor?: { quoteLineId: string; overrides: ComponentOverride[] } } = {}
): Promise<{ written: number; enquiryRef: string }> {
  const [q, fallbacks] = await Promise.all([loadQuote(quoteId), landedFallbacks()])
  if (q.status !== 'confirmed' || !q.lines.length) return { written: 0, enquiryRef: q.enquiry.ref }
  if (q.currency && q.currency !== 'AED' && !q.fxRateToAed)
    return { written: 0, enquiryRef: q.enquiry.ref }
  const ctx = await loadContext(q)
  const written = await opsDb.$transaction(async (tx) => {
    await setActor(tx, { kind: 'system' })
    let n = 0
    for (const l of q.lines) {
      const overrides =
        opts.overrideFor?.quoteLineId === l.id
          ? opts.overrideFor.overrides
          : currentOverrides(l, ctx)
      if (await writeLanded(tx, q, l, ctx, inputFor(q, l, ctx, overrides), fallbacks)) n++
    }
    if (n) await bumpCounters([recordCounterKey(q.enquiry.ref)], 1, tx)
    return n
  }, TX_OPTIONS)
  return { written, enquiryRef: q.enquiry.ref }
}

/** Every confirmed quote of an enquiry, a page of quotes at a time. */
export async function computeLandedForEnquiry(enquiryId: string): Promise<number> {
  let written = 0
  let cursor: string | undefined
  for (;;) {
    const page = await opsDb.supplierQuote.findMany({
      where: { enquiryId, status: 'confirmed' },
      orderBy: { id: 'asc' },
      take: 50,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
      select: { id: true },
    })
    for (const p of page) written += (await computeLandedForQuote(p.id)).written
    if (page.length < 50) break
    cursor = page.at(-1)!.id
  }
  return written
}

export interface Person {
  id: string
  initials: string
}

async function currentFor(landedCostId: string) {
  const row = await opsDb.landedCost.findUniqueOrThrow({
    where: { id: landedCostId },
    select: {
      isCurrent: true,
      enquiryLineId: true,
      supplierQuoteLineId: true,
      enquiryLine: { select: { enquiryId: true, enquiry: { select: { ref: true } } } },
      supplierQuoteLine: { select: { quoteId: true } },
      components: {
        select: {
          kind: true,
          basis: true,
          amountAed: true,
          overrideReason: true,
          overriddenById: true,
        },
      },
    },
  })
  if (!row.isCurrent)
    throw new SafeError('This landed cost changed since you opened it. Look again.')
  return row
}

async function logOverride(
  row: Awaited<ReturnType<typeof currentFor>>,
  who: Person,
  kind: LandedKind,
  before: string | null,
  after: string | null,
  note: string
) {
  await opsDb.$transaction(async (tx) => {
    await setActor(tx, { kind: 'user', id: who.id })
    await writeTracked(
      tx,
      {
        actor: { kind: 'user', id: who.id },
        enquiryId: row.enquiryLine.enquiryId,
        subjectType: 'enquiry_line',
        subjectId: row.enquiryLineId,
        changes: [{ field: `landed.${kind}`, before, after, kind: 'money' }],
        note,
      },
      async () => undefined
    )
  })
}

/** Board 149 "Override": a person's AED amount and reason replace the component; the row is recomputed. */
export async function overrideLandedComponent(
  input: { landedCostId: string; kind: LandedKind; amountAed: string; reason: string },
  who: Person
): Promise<{ enquiryRef: string }> {
  const reason = input.reason.trim()
  if (reason.length < 3) throw new SafeError('Say why, in a few words.')
  const row = await currentFor(input.landedCostId)
  const before = row.components.find((c) => c.kind === input.kind)
  const kept = row.components
    .filter((c) => c.basis === 'override' && c.kind !== input.kind)
    .map((c) => ({
      kind: c.kind as LandedKind,
      amountAed: norm(c.amountAed.toString()),
      by: '',
      byId: c.overriddenById ?? undefined,
      reason: c.overrideReason ?? '',
    }))
  const overrides: ComponentOverride[] = [
    ...kept,
    { kind: input.kind, amountAed: norm(input.amountAed), by: who.initials, byId: who.id, reason },
  ]
  await computeLandedForQuote(row.supplierQuoteLine.quoteId, {
    overrideFor: { quoteLineId: row.supplierQuoteLineId, overrides: await withInitials(overrides) },
  })
  await logOverride(
    row,
    who,
    input.kind,
    before?.amountAed.toString() ?? null,
    input.amountAed,
    `Landed ${input.kind.replace('_', ' ')} overridden: ${reason}`
  )
  return { enquiryRef: row.enquiryLine.enquiry.ref }
}

/** Board 149 "Clear override": the data or the default comes back. */
export async function clearLandedOverride(
  input: { landedCostId: string; kind: LandedKind },
  who: Person
): Promise<{ enquiryRef: string }> {
  const row = await currentFor(input.landedCostId)
  const was = row.components.find((c) => c.kind === input.kind && c.basis === 'override')
  if (!was) throw new SafeError('That component has no override.')
  const overrides = row.components
    .filter((c) => c.basis === 'override' && c.kind !== input.kind)
    .map((c) => ({
      kind: c.kind as LandedKind,
      amountAed: norm(c.amountAed.toString()),
      by: '',
      byId: c.overriddenById ?? undefined,
      reason: c.overrideReason ?? '',
    }))
  await computeLandedForQuote(row.supplierQuoteLine.quoteId, {
    overrideFor: { quoteLineId: row.supplierQuoteLineId, overrides: await withInitials(overrides) },
  })
  await logOverride(
    row,
    who,
    input.kind,
    was.amountAed.toString(),
    null,
    `Landed ${input.kind.replace('_', ' ')} override cleared`
  )
  return { enquiryRef: row.enquiryLine.enquiry.ref }
}

async function withInitials(o: ComponentOverride[]): Promise<ComponentOverride[]> {
  const ids = [...new Set(o.filter((x) => !x.by && x.byId).map((x) => x.byId!))]
  if (!ids.length) return o
  const users = await opsDb.user.findMany({
    where: { id: { in: ids } },
    select: { id: true, initials: true },
  })
  const m = new Map(users.map((u) => [u.id, u.initials]))
  return o.map((x) => (x.by ? x : { ...x, by: (x.byId && m.get(x.byId)) || 'Person' }))
}

/** Board 149 "Set HS code": the duty rate for a code and the line's code; the enquiry is re-landed. */
export async function setLineHsCode(
  input: { enquiryLineId: string; code: string; dutyPct: string; description?: string },
  who: Person
): Promise<{ enquiryRef: string }> {
  const code = input.code.trim()
  if (!/^\d{4}(\.\d{2}){0,3}$/.test(code)) throw new SafeError('Use an HS code like 8481.80.')
  const line = await opsDb.enquiryLine.findUniqueOrThrow({
    where: { id: input.enquiryLineId },
    select: { hsCode: true, enquiryId: true, enquiry: { select: { ref: true } } },
  })
  await opsDb.$transaction(async (tx) => {
    await setActor(tx, { kind: 'user', id: who.id })
    await tx.hsCode.upsert({
      where: { code },
      create: { code, dutyPct: input.dutyPct, description: input.description ?? null },
      update: {
        dutyPct: input.dutyPct,
        ...(input.description ? { description: input.description } : {}),
      },
    })
    await writeTracked(
      tx,
      {
        actor: { kind: 'user', id: who.id },
        enquiryId: line.enquiryId,
        subjectType: 'enquiry_line',
        subjectId: input.enquiryLineId,
        changes: [{ field: 'hsCode', before: line.hsCode, after: code, kind: 'money' }],
        note: `HS ${code} at ${input.dutyPct}% duty`,
      },
      (t) => t.enquiryLine.update({ where: { id: input.enquiryLineId }, data: { hsCode: code } })
    )
  }, TX_OPTIONS)
  await computeLandedForEnquiry(line.enquiryId)
  return { enquiryRef: line.enquiry.ref }
}

/** Board 149 "Add a rate card": a forwarder's rate to a destination; the enquiry is re-landed. */
export async function upsertFreightRateCard(
  input: {
    enquiryId: string
    forwarderId: string
    origin: string
    destination: string
    mode: FreightMode
    ratePerKg?: string | null
    ratePerCbm?: string | null
    minCharge?: string | null
    currency: string
    validFrom?: string | null
    validTo?: string | null
  },
  who: Person
): Promise<{ enquiryRef: string }> {
  if (!input.ratePerKg && !input.ratePerCbm) throw new SafeError('Give a rate per kg or per cbm.')
  const e = await opsDb.enquiry.findUniqueOrThrow({
    where: { id: input.enquiryId },
    select: { ref: true },
  })
  await opsDb.$transaction(async (tx) => {
    await setActor(tx, { kind: 'user', id: who.id })
    const card = await tx.freightRateCard.create({
      data: {
        forwarderId: input.forwarderId,
        origin: input.origin.trim(),
        destination: input.destination.trim(),
        mode: input.mode,
        ratePerKg: input.ratePerKg || null,
        ratePerCbm: input.ratePerCbm || null,
        minCharge: input.minCharge || null,
        currency: input.currency.toUpperCase(),
        validFrom: input.validFrom ? new Date(input.validFrom) : null,
        validTo: input.validTo ? new Date(input.validTo) : null,
      },
      select: { id: true },
    })
    await writeTracked(
      tx,
      {
        actor: { kind: 'user', id: who.id },
        enquiryId: input.enquiryId,
        subjectType: 'enquiry',
        subjectId: input.enquiryId,
        changes: [{ field: 'freightRateCard', before: null, after: card.id, kind: 'money' }],
        note: 'Freight rate card added',
      },
      async () => undefined
    )
  }, TX_OPTIONS)
  await computeLandedForEnquiry(input.enquiryId)
  return { enquiryRef: e.ref }
}
