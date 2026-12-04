import 'server-only'
import { createHash } from 'node:crypto'
import {
  canTransitionRecipient,
  optionsFor,
  fragmentOf,
  isDuplicate,
  isRevision,
  partNoNorm,
  recipientOutcome,
  validUntilOf,
  type LineMapping,
  type QuoteFingerprint,
  type RecipientStatusValue,
} from '@indus/ops-core'
import { opsDb, Prisma, type $Enums } from '@indus/ops-db'
import { TX_OPTIONS } from '../../lib/tx-options'
import { PROMPT_VERSION } from '../assistant/prompts/capture-supplier-quote.v1'
import { setActor, writeTracked } from '../assistant/write-tracked'
import { saveSpans } from '../intake/spans'
import { fxLockFor, fxLockSettings, type FxLockSettings } from '../fx/lock-quote'
import { transitionRecipient } from '../sourcing/recipient-transition'
import type { CapturedQuote } from './engine/build'
import type { CaptureContext } from './load'
import type { CaptureStepOut } from './run-capture'

/**
 * Step 3 of ops.quote.capture (S15-T03), one transaction per quote. Per captured quote, in order:
 *   duplicate  (same content, or same ref and file) → one more source on the existing quote, nothing else;
 *   fragment   (lead times, freight or terms only, within 7 days) → a source on the open quote, its values tagged;
 *   revision   (same ref later, or a reply after we asked, prices or terms changed) → v2, v1 superseded, and
 *              work built on v1 flagged "supplier revised" (quotation lines, quotations, line selections);
 *   new        → supplier_quote, its sources, spans, lines and exceptions; the FX lock; status needs_review when
 *              anything asks, else capturing (the #17 action decides).
 * Values are written only when parsed and Sure or Likely; printed strings are kept as printed. Then the
 * recipient follows coverage (quoted / partial / regretted) with any promised date.
 */
export interface PersistedQuote {
  quoteId: string
  outcome: 'new' | 'revision' | 'duplicate' | 'fragment'
  status: $Enums.SupplierQuoteStatus
  exceptions: number
  allSure: boolean
}

export interface PersistResult {
  quotes: PersistedQuote[]
  recipient: { from: string; to: string } | null
}

type Tx = Prisma.TransactionClient
const ASSISTANT = { kind: 'assistant' as const }
const sha = (s: string) => createHash('sha256').update(s).digest('hex')
const day = (k: string | null) => (k ? new Date(`${k}T00:00:00Z`) : null)

function fingerprint(
  q: CapturedQuote,
  ctx: CaptureContext,
  step: CaptureStepOut,
  supplierId: string
): QuoteFingerprint {
  const src = step.result.sources[q.sourceIndex]
  const prices: Record<string, string> = {}
  for (const [i, l] of q.lines.entries())
    if (l.unitPriceReading) prices[partNoNorm(l.offeredPartNo) || `#${i + 1}`] = l.unitPriceReading
  return {
    supplierId,
    rfqId: ctx.rfq?.rfqId ?? null,
    supplierRef: q.supplierQuoteNo,
    fileHash: src?.kind === 'file' ? src.sha256 : null,
    contentSha256: src?.sha256 ?? (ctx.bodyText ? sha(ctx.bodyText) : null),
    quoteDate: q.quoteDate,
    receivedAt: ctx.receivedAt,
    threadId: ctx.threadId,
    prices,
    terms: { incoterm: q.incoterm, validity: q.validityPrinted, payment: q.payment },
    hasPrices: Object.keys(prices).length > 0,
  }
}

async function existingFingerprints(tx: Tx, supplierId: string, rfqId: string | null) {
  const rows = await tx.supplierQuote.findMany({
    where: {
      supplierId,
      status: { in: ['capturing', 'needs_review', 'confirmed'] },
      ...(rfqId ? { rfqId } : {}),
    },
    orderBy: { receivedAt: 'desc' },
    take: 20,
    select: {
      id: true,
      version: true,
      status: true,
      rfqId: true,
      supplierRef: true,
      fileHash: true,
      contentSha256: true,
      quoteDate: true,
      receivedAt: true,
      incoterm: true,
      paymentTerms: true,
      validityDays: true,
      sources: { select: { message: { select: { threadId: true } } }, take: 1 },
      lines: { select: { id: true, offeredPartNo: true, unitPrice: true } },
    },
  })
  return rows.map((r) => ({
    row: r,
    fp: {
      supplierId,
      rfqId: r.rfqId,
      supplierRef: r.supplierRef,
      fileHash: r.fileHash,
      contentSha256: r.contentSha256,
      quoteDate: r.quoteDate?.toISOString().slice(0, 10) ?? null,
      receivedAt: r.receivedAt.toISOString(),
      threadId: r.sources[0]?.message?.threadId ?? null,
      prices: Object.fromEntries(
        r.lines.flatMap((l, i) =>
          l.unitPrice ? [[partNoNorm(l.offeredPartNo) || `#${i + 1}`, l.unitPrice.toString()]] : []
        )
      ),
      terms: {
        incoterm: r.incoterm,
        validity: r.validityDays ? `${r.validityDays}` : null,
        payment: r.paymentTerms,
      },
      hasPrices: r.lines.some((l) => l.unitPrice),
    } satisfies QuoteFingerprint,
  }))
}

/** Did Indus write in this thread after the open quote arrived (a question, a price ask)? */
async function askedSince(tx: Tx, threadId: string | null, since: Date): Promise<boolean> {
  if (!threadId) return false
  return (
    (await tx.mailMessage.count({
      where: { threadId, direction: 'outbound', sentAt: { gt: since } },
    })) > 0
  )
}

async function addSource(
  tx: Tx,
  quoteId: string,
  ctx: CaptureContext,
  contributes: $Enums.SourceContribution
): Promise<string> {
  const s = await tx.supplierQuoteSource.create({
    data: { quoteId, messageId: ctx.messageId, contributes, manual: ctx.origin === 'manual' },
    select: { id: true },
  })
  return s.id
}

/** v1 superseded by v2, and everything built on v1's lines flagged (board 145). */
async function supersede(
  tx: Tx,
  v1: { id: string; status: string },
  v2Id: string,
  enquiryId: string,
  now: Date
) {
  await writeTracked(
    tx,
    {
      actor: ASSISTANT,
      enquiryId,
      subjectType: 'supplier_quote',
      subjectId: v1.id,
      changes: [{ field: 'status', before: v1.status, after: 'superseded', kind: 'status' }],
      note: 'A revised quote (v2) arrived',
    },
    (t) => t.supplierQuote.update({ where: { id: v1.id }, data: { status: 'superseded' } })
  )
  const v1Lines = (
    await tx.supplierQuoteLine.findMany({ where: { quoteId: v1.id }, select: { id: true } })
  ).map((l) => l.id)
  if (!v1Lines.length) return
  const qLines = await tx.quotationLine.findMany({
    where: { sourceQuoteLineId: { in: v1Lines }, sourceRevisedAt: null },
    select: { id: true, quotationId: true },
  })
  for (const ql of qLines)
    await writeTracked(
      tx,
      {
        actor: ASSISTANT,
        enquiryId,
        subjectType: 'quotation',
        subjectId: ql.quotationId,
        changes: [
          { field: 'line.sourceRevisedAt', before: null, after: now.toISOString(), kind: 'money' },
        ],
        note: `Supplier revised: ${v2Id}`,
      },
      (t) => t.quotationLine.update({ where: { id: ql.id }, data: { sourceRevisedAt: now } })
    )
  for (const qid of [...new Set(qLines.map((q) => q.quotationId))])
    await tx.quotation.update({ where: { id: qid }, data: { supplierRevisedAt: now } })
  const sel = await tx.lineSelection.findMany({
    where: { supplierQuoteLineId: { in: v1Lines }, isCurrent: true, sourceSupersededAt: null },
    select: { id: true, enquiryLineId: true },
  })
  for (const s of sel)
    await writeTracked(
      tx,
      {
        actor: ASSISTANT,
        enquiryId,
        subjectType: 'enquiry_line',
        subjectId: s.enquiryLineId,
        changes: [
          {
            field: 'selection.sourceSupersededAt',
            before: null,
            after: now.toISOString(),
            kind: 'supplier',
          },
        ],
      },
      (t) => t.lineSelection.update({ where: { id: s.id }, data: { sourceSupersededAt: now } })
    )
}

/** Lead times / freight / terms from a later message, tagged with that message's source. */
async function applyFragment(
  tx: Tx,
  open: { id: string },
  q: CapturedQuote,
  sourceId: string,
  enquiryId: string
) {
  const lines = await tx.supplierQuoteLine.findMany({
    where: { quoteId: open.id },
    select: { id: true, offeredPartNo: true, leadTimeText: true },
  })
  for (const l of q.lines) {
    if (!l.leadTimeText) continue
    const hit = lines.find(
      (x) =>
        partNoNorm(x.offeredPartNo) && partNoNorm(x.offeredPartNo) === partNoNorm(l.offeredPartNo)
    )
    if (!hit || hit.leadTimeText) continue
    await writeTracked(
      tx,
      {
        actor: ASSISTANT,
        enquiryId,
        subjectType: 'supplier_quote_line',
        subjectId: hit.id,
        changes: [{ field: 'leadTimeText', before: null, after: l.leadTimeText, kind: 'terms' }],
      },
      (t) =>
        t.supplierQuoteLine.update({
          where: { id: hit.id },
          data: {
            leadTimeText: l.leadTimeText,
            leadTimeDays: l.leadTimeDays,
            stock: l.stock,
            sourceSourceId: sourceId,
          },
        })
    )
  }
  const cur = await tx.supplierQuote.findUniqueOrThrow({
    where: { id: open.id },
    select: {
      freightIncluded: true,
      packingIncluded: true,
      paymentTerms: true,
      incoterm: true,
      flags: true,
    },
  })
  const patch: Prisma.SupplierQuoteUpdateInput = {}
  const changes: Array<{
    field: string
    before: unknown
    after: unknown
    kind: $Enums.ActivityKind
  }> = []
  if (cur.freightIncluded === null && q.freightIncluded !== null) {
    patch.freightIncluded = q.freightIncluded
    changes.push({
      field: 'freightIncluded',
      before: null,
      after: q.freightIncluded,
      kind: 'terms',
    })
  }
  if (!cur.paymentTerms && q.payment) {
    patch.paymentTerms = q.payment
    changes.push({ field: 'paymentTerms', before: null, after: q.payment, kind: 'terms' })
  }
  if (!cur.incoterm && q.incoterm) {
    patch.incoterm = q.incoterm
    changes.push({ field: 'incoterm', before: null, after: q.incoterm, kind: 'terms' })
  }
  const flags = (cur.flags as Record<string, unknown> | null) ?? {}
  const tagged = { ...((flags.sourceOf as Record<string, string>) ?? {}) }
  for (const c of changes) tagged[c.field] = sourceId
  patch.flags = { ...flags, sourceOf: tagged } as Prisma.InputJsonValue
  await writeTracked(
    tx,
    { actor: ASSISTANT, enquiryId, subjectType: 'supplier_quote', subjectId: open.id, changes },
    (t) => t.supplierQuote.update({ where: { id: open.id }, data: patch })
  )
}

/** The deviation sentence printed for the client, from what was asked and what was offered (no model). */
export function deviationText(
  l: { position: number; offeredMake: string | null; offeredPartNo: string | null },
  asked: { position: number; make: string | null; partNo: string | null } | null
): string {
  const offered = [l.offeredMake, l.offeredPartNo].filter(Boolean).join(' ') || 'an alternative'
  const instead = asked ? [asked.make, asked.partNo].filter(Boolean).join(' ') : ''
  return `Line ${asked?.position ?? l.position}: offered ${offered}${instead ? ` in place of ${instead}` : ''}; client approval needed.`
}

const EXCEPTION_KINDS = new Set<string>([
  'quantity_differs',
  'moq',
  'make_differs',
  'certification_below',
  'currency_unclear',
  'unreadable_value',
  'mapping_unsure',
  'unmatched_line',
  'kit_covers_lines',
  'price_basis_conversion',
  'uom_conversion',
  'total_mismatch',
  'fx_stale',
])

async function createQuote(
  tx: Tx,
  q: CapturedQuote,
  maps: LineMapping[],
  ctx: CaptureContext,
  step: CaptureStepOut,
  fp: QuoteFingerprint,
  supersedes: { id: string; version: number } | null,
  now: Date,
  fx: FxLockSettings
): Promise<PersistedQuote> {
  const rfq = ctx.rfq!
  const spanIds = await saveSpans(q.spans, tx)
  const id = (i: number | undefined) => (i === undefined ? null : (spanIds[i] ?? null))
  const headerSpans = Object.fromEntries(
    Object.entries(q.headerSpanIdx).flatMap(([f, i]) => (id(i) ? [[f, id(i)!]] : []))
  )
  const src = step.result.sources[q.sourceIndex]
  const validUntil =
    q.validUntil ?? validUntilOf(q.quoteDate ?? ctx.receivedAt.slice(0, 10), q.validityDays)
  const quote = await tx.supplierQuote.create({
    data: {
      enquiryId: rfq.enquiryId,
      rfqId: rfq.rfqId,
      recipientId: rfq.recipientId,
      supplierId: rfq.supplierId,
      supplierRef: q.supplierQuoteNo,
      quoteDate: day(q.quoteDate),
      version: supersedes ? supersedes.version + 1 : 1,
      supersedesId: supersedes?.id ?? null,
      status: 'capturing',
      currency: q.currency,
      incoterm: q.incoterm,
      incotermPlace: q.incotermPlace,
      validityDays: q.validityDays,
      validUntil: day(validUntil),
      paymentTerms: q.payment,
      countryOfOrigin: q.origin,
      certification: q.certification,
      packingIncluded: q.packingIncluded,
      freightIncluded: q.freightIncluded,
      moqText: q.moqText,
      totalAmount: q.total,
      printedTotal: q.totalPrinted,
      totalsMatch: q.totalsMatch,
      receivedAt: new Date(ctx.receivedAt),
      arrivedAtMailbox: ctx.mailbox,
      fileHash: src?.kind === 'file' ? src.sha256 : null,
      contentSha256: fp.contentSha256,
      captureVersion: PROMPT_VERSION,
      flags: {
        convention: q.convention,
        headerSpans,
        printed: {
          supplierQuoteNo: q.supplierQuoteNo,
          currency: q.currencyPrinted,
          validity: q.validityPrinted,
          packing: q.packingText,
          freight: q.freightText,
          total: q.totalPrinted,
        },
        currencyNote: q.currencyNote,
        matchedBy: rfq.matchedBy,
        model: step.result.model,
        escalated: step.result.escalated,
        file: src?.filename ?? null,
      } as Prisma.InputJsonValue,
    },
    select: { id: true },
  })
  const sourceId = await addSource(tx, quote.id, ctx, 'all')

  let exceptions = 0
  const lineIds: string[] = []
  for (const [li, l] of q.lines.entries()) {
    const m = maps[li]!
    // Nothing unsure is written into a record (S36, unsure inventory): an unsure mapping (mapping_unsure, a kit
    // covering several lines) stores no enquiry line, no kit lines and no kind read against the guessed line. The
    // candidates stay on the exception, and the person's choice on board 143 writes them. The supplier's own
    // regret or "to follow" is what they printed, so it is kept.
    const unsure = m.confidence === 'unsure'
    const mapped = unsure ? null : m.enquiryLineId
    const fields = Object.fromEntries(
      Object.entries(l.spanIdx).flatMap(([f, i]) => (id(i) ? [[f, id(i)!]] : []))
    )
    const moq = m.hints.find((h) => h.kind === 'moq')
    const row = await tx.supplierQuoteLine.create({
      data: {
        quoteId: quote.id,
        enquiryLineId: mapped,
        supplierItemNo: l.supplierItemNo,
        offeredPartNo: l.offeredPartNo,
        offeredMake: l.offeredMake,
        offeredDescription: l.description,
        kind: unsure && m.kind !== 'regret' && m.kind !== 'to_follow' ? 'exact' : m.kind,
        qtyOffered: l.qty,
        uom: l.uom ?? l.uomPrinted,
        unitPrice: l.unitPrice,
        printedUnitPrice: l.unitPricePrinted,
        conversionNote: l.conversionNote,
        lineTotal: l.lineTotal,
        leadTimeText: l.leadTimeText,
        leadTimeDays: l.leadTimeDays,
        stock: l.stock,
        moq: moq ? (moq.details.offered as string) : null,
        conditions: l.conditions.length ? l.conditions.join('; ') : null,
        conditionLineIds: unsure ? [] : m.conditionLineIds,
        promisedBy: day(l.promisedBy),
        unreadable: l.unreadable,
        weightKg: l.weightKg,
        volumeM3: l.volumeM3,
        hsCode: l.hsCode,
        priceBasis: l.priceBasis,
        basisQty: l.basisQty,
        printedQty: l.qtyPrinted,
        printedLineTotal: l.lineTotalPrinted,
        mappingMethod: m.method,
        mappingConfidence: m.confidence,
        sourceSpanIds: Object.values(fields),
        isAlternativeMake: unsure ? false : m.isAlternativeMake,
        sourceHighlight: {
          fields,
          confidence: l.confidence,
          reasons: l.reasons,
        } as Prisma.InputJsonValue,
        sourceSourceId: sourceId,
      },
      select: { id: true },
    })
    lineIds.push(row.id)
    // An alternative the supplier offered on its own (no make question to decide) opens a pending deviation for the
    // client (S16 board 150 decides it); an exception-driven one opens when a person accepts it (board 143).
    if (
      !unsure &&
      m.kind === 'alternative' &&
      mapped &&
      !m.hints.some((h) => h.kind === 'make_differs')
    )
      await tx.deviation.create({
        data: {
          enquiryLineId: mapped,
          supplierQuoteLineId: row.id,
          field: l.offeredMake ? 'make' : 'other',
          asked: ctx.lines.find((x) => x.enquiryLineId === mapped)?.partNo ?? null,
          offered: [l.offeredMake, l.offeredPartNo].filter(Boolean).join(' ') || null,
          status: 'pending',
          printText: deviationText(l, ctx.lines.find((x) => x.enquiryLineId === mapped) ?? null),
        },
      })
    for (const h of m.hints) {
      if (!EXCEPTION_KINDS.has(h.kind)) continue
      await tx.quoteException.create({
        data: {
          quoteId: quote.id,
          quoteLineId: row.id,
          kind: h.kind as $Enums.QuoteExceptionKind,
          details: {
            ...h.details,
            line: l.position,
            printed: l.unitPricePrinted,
            partNo: l.offeredPartNo,
          } as Prisma.InputJsonValue,
          options: optionsFor(h.kind, {
            ...h.details,
            printed: l.unitPricePrinted,
            currency: q.currency,
            position: l.position,
          }) as unknown as Prisma.InputJsonValue,
        },
      })
      exceptions++
    }
  }
  for (const h of q.hints) {
    await tx.quoteException.create({
      data: {
        quoteId: quote.id,
        quoteLineId: h.line === null ? null : (lineIds[h.line] ?? null),
        kind: h.kind,
        details: {
          ...h.details,
          ...(h.line === null ? {} : { line: q.lines[h.line]?.position }),
        } as Prisma.InputJsonValue,
        options: optionsFor(h.kind, {
          ...h.details,
          currency: q.currency,
          ...(h.line === null ? {} : { position: q.lines[h.line]?.position }),
        }) as unknown as Prisma.InputJsonValue,
      },
    })
    exceptions++
  }
  // The FX lock: the latest Central Bank rate on or before the quote date; none recent enough asks.
  const lock = await fxLockFor(
    { currency: q.currency, quoteDate: q.quoteDate, receivedAt: new Date(ctx.receivedAt) },
    tx,
    fx,
    now
  )
  if (lock.patch)
    await tx.supplierQuote.update({
      where: { id: quote.id },
      data: {
        fxRateId: lock.patch.fxRateId,
        fxRateToAed: lock.patch.fxRateToAed,
        fxRateDate: lock.patch.fxRateDate,
        fxLockedAt: lock.patch.fxLockedAt,
      },
    })
  else if (lock.pick?.kind === 'stale') {
    await tx.quoteException.create({
      data: {
        quoteId: quote.id,
        kind: 'fx_stale',
        details: {
          currency: q.currency,
          latest: lock.pick.latest
            ? { rate: lock.pick.latest.rateToAed, date: lock.pick.latest.rateDate }
            : null,
          ageWorkingDays: lock.pick.ageWorkingDays,
          latestRate: lock.pick.latest?.rateToAed ?? null,
          latestDate: lock.pick.latest?.rateDate ?? null,
        } as Prisma.InputJsonValue,
        options: optionsFor('fx_stale', {
          latestRate: lock.pick.latest?.rateToAed ?? null,
          latestDate: lock.pick.latest?.rateDate ?? null,
        }) as unknown as Prisma.InputJsonValue,
      },
    })
    exceptions++
  }
  const allSure =
    q.lines.length > 0 &&
    q.lines.every((l, i) => l.confidence === 'sure' && maps[i]!.confidence === 'sure')
  const status: $Enums.SupplierQuoteStatus = exceptions ? 'needs_review' : 'capturing'
  if (status !== 'capturing')
    await tx.supplierQuote.update({ where: { id: quote.id }, data: { status } })
  return {
    quoteId: quote.id,
    outcome: supersedes ? 'revision' : 'new',
    status,
    exceptions,
    allSure,
  }
}

export async function persistCapture(
  ctx: CaptureContext,
  step: CaptureStepOut,
  now = new Date()
): Promise<PersistResult> {
  const rfq = ctx.rfq
  if (!rfq || !step.result.quotes.length) return { quotes: [], recipient: null }
  const fx = await fxLockSettings()
  return opsDb.$transaction(async (tx) => {
    await setActor(tx, ASSISTANT)
    const out: PersistedQuote[] = []
    const existing = await existingFingerprints(tx, rfq.supplierId, rfq.rfqId)
    for (const [qi, q] of step.result.quotes.entries()) {
      const fp = fingerprint(q, ctx, step, rfq.supplierId)
      const dup = existing.find((e) => isDuplicate(fp, e.fp))
      if (dup) {
        await addSource(tx, dup.row.id, ctx, 'all')
        // S16-T06: the same prices again after "Ask for better price": Compare shows "Asked · no change".
        await tx.supplierQuote.updateMany({
          where: { id: dup.row.id, priceAskOutcome: 'pending' },
          data: { priceAskOutcome: 'no_change' },
        })
        out.push({
          quoteId: dup.row.id,
          outcome: 'duplicate',
          status: dup.row.status,
          exceptions: 0,
          allSure: false,
        })
        continue
      }
      const open = existing[0]
      const frag = open
        ? fragmentOf(
            {
              ...fp,
              leadTimes: q.lines.some((l) => l.leadTimeText),
              freight: q.freightIncluded !== null,
            },
            open.fp
          )
        : null
      if (open && frag) {
        const sid = await addSource(tx, open.row.id, ctx, frag)
        await applyFragment(tx, open.row, q, sid, rfq.enquiryId)
        out.push({
          quoteId: open.row.id,
          outcome: 'fragment',
          status: open.row.status,
          exceptions: 0,
          allSure: false,
        })
        continue
      }
      const prior = existing.find((e) => e.row.status !== 'superseded')
      const revise =
        prior &&
        isRevision(fp, prior.fp, {
          askedSinceInThread: await askedSince(tx, ctx.threadId, new Date(prior.fp.receivedAt)),
        })
      const p = await createQuote(
        tx,
        q,
        step.mappings[qi]!,
        ctx,
        step,
        fp,
        revise ? { id: prior.row.id, version: prior.row.version } : null,
        now,
        fx
      )
      if (revise) {
        await supersede(tx, prior.row, p.quoteId, rfq.enquiryId, now)
        // S16-T06: an answer to "Ask for better price" that changed the quote.
        await tx.supplierQuote.updateMany({
          where: { id: prior.row.id, priceAskOutcome: 'pending' },
          data: { priceAskOutcome: 'revised' },
        })
      }
      out.push(p)
    }

    // The recipient follows what was quoted across every live quote of this supplier on the RFQ.
    let recipient: PersistResult['recipient'] = null
    const live = await tx.supplierQuoteLine.findMany({
      where: {
        quote: {
          recipientId: rfq.recipientId,
          status: { in: ['capturing', 'needs_review', 'confirmed'] },
        },
      },
      select: { enquiryLineId: true, kind: true, promisedBy: true },
    })
    const outcome = recipientOutcome(
      ctx.lines.map((l) => l.enquiryLineId),
      live
    )
    const cur = await tx.supplierRfqRecipient.findUniqueOrThrow({
      where: { id: rfq.recipientId },
      select: { status: true },
    })
    if (
      outcome &&
      outcome !== cur.status &&
      canTransitionRecipient(cur.status as RecipientStatusValue, outcome).ok
    ) {
      const promised = live
        .map((l) => l.promisedBy)
        .filter((d): d is Date => !!d)
        .sort((a, b) => a.getTime() - b.getTime())[0]
      const priced = new Set(
        live
          .filter((l) => l.enquiryLineId && !['regret', 'to_follow'].includes(l.kind))
          .map((l) => l.enquiryLineId)
      )
      await transitionRecipient(tx, rfq.recipientId, outcome, {
        actor: ASSISTANT,
        data: {
          repliedAt: now,
          nextChaseAt: null,
          linesQuoted: priced.size,
          ...(promised ? { promisedBy: promised } : {}),
        },
      })
      recipient = { from: cur.status, to: outcome }
    }
    return { quotes: out, recipient }
  }, TX_OPTIONS)
}
