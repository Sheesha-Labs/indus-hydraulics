import 'server-only'
import {
  canTransitionSupplierQuote,
  optionsFor,
  parsePrintedDecimal,
  readCurrency,
  type DecimalConvention,
  type ExceptionOption,
} from '@indus/ops-core'
import { opsDb, type $Enums, type Prisma } from '@indus/ops-db'
import { SafeError } from '../../lib/safe-message'
import { TX_OPTIONS } from '../../lib/tx-options'
import { bumpCounters } from '../assistant/live-counter'
import { requestAction } from '../assistant/request'
import { setActor, writeTracked } from '../assistant/write-tracked'
import { fxLockFor, fxLockSettings } from '../fx/lock-quote'
import { rfqsLiveKey } from '../sourcing/recipient-transition'
import { recomputeRecipient, type Person } from './manage'
import { afterQuoteConfirmed } from './after-confirm'

/**
 * Board 143 · apply one option to one exception (S15-T05), in one transaction: the values the option derives are
 * written on the line (printed values untouched), the exception is resolved with the choice, a deviation is opened
 * for an accepted alternative or a weaker certificate (S16 board 150 decides it), and an "ask" option drafts the
 * question in the supplier's thread (ask_open_copy, approved in Review). When the last open exception goes, the
 * quote is confirmed with the resolver as the actor and the recipient follows. Options that change a price, a
 * quantity or a currency are the Owner's.
 */
type Tx = Prisma.TransactionClient

export interface ApplyResult {
  resolved: boolean
  confirmed: boolean
  asked: string | null
}

const DEVIATION_FIELD: Record<string, $Enums.DeviationField> = {
  make_differs: 'make',
  certification_below: 'certification',
  unmatched_line: 'other',
}

async function reparseLines(
  tx: Tx,
  quoteId: string,
  convention: DecimalConvention,
  enquiryId: string,
  who: Person
) {
  const lines = await tx.supplierQuoteLine.findMany({
    where: { quoteId, unitPrice: null, printedUnitPrice: { not: null } },
    select: { id: true, printedUnitPrice: true },
  })
  for (const l of lines) {
    const v = parsePrintedDecimal(l.printedUnitPrice, convention)
    if (!v) continue
    await writeTracked(
      tx,
      {
        actor: { kind: 'user', id: who.id },
        enquiryId,
        subjectType: 'supplier_quote_line',
        subjectId: l.id,
        changes: [{ field: 'unitPrice', before: null, after: v, kind: 'money' }],
        note: `Read from the printed "${l.printedUnitPrice}" once the currency was decided`,
      },
      (t) =>
        t.supplierQuoteLine.update({
          where: { id: l.id },
          data: { unitPrice: v, unreadable: false },
        })
    )
  }
}

export async function applyOption(
  exceptionId: string,
  optionId: string,
  who: Person,
  extra: { reason?: string; currency?: string } = {}
): Promise<ApplyResult> {
  const fx = await fxLockSettings()
  const out = await opsDb.$transaction(async (tx) => {
    await setActor(tx, { kind: 'user', id: who.id })
    const e = await tx.quoteException.findUniqueOrThrow({
      where: { id: exceptionId },
      select: {
        id: true,
        kind: true,
        status: true,
        details: true,
        options: true,
        quoteLineId: true,
        quoteLine: {
          select: {
            id: true,
            enquiryLineId: true,
            kind: true,
            offeredMake: true,
            offeredPartNo: true,
            unitPrice: true,
            printedUnitPrice: true,
          },
        },
        quote: {
          select: {
            id: true,
            status: true,
            enquiryId: true,
            recipientId: true,
            currency: true,
            quoteDate: true,
            receivedAt: true,
            certification: true,
            flags: true,
            enquiry: { select: { ref: true } },
          },
        },
      },
    })
    if (e.status !== 'open') throw new SafeError('This exception is already decided.')
    const q = e.quote
    if (['superseded', 'rejected', 'duplicate'].includes(q.status))
      throw new SafeError('This quote is no longer live.')
    const details = (e.details as Record<string, unknown> | null) ?? {}
    const options = optionsFor(e.kind, { ...details, currency: q.currency })
    const option: ExceptionOption | undefined = options.find((o) => o.id === optionId)
    if (!option) throw new SafeError('That option is not offered for this exception.')
    if (option.ownerOnly && who.role !== 'owner')
      throw new SafeError(
        'An option that changes a price, a quantity or a currency is the Owner’s.'
      )
    if (option.needsReason && !(extra.reason && extra.reason.trim().length >= 5))
      throw new SafeError('Say why, in a few words.')
    const actor = { kind: 'user' as const, id: who.id }
    const line = e.quoteLine
    const w = option.writes ?? {}
    const lineChanges: Array<{
      field: string
      before: unknown
      after: unknown
      kind: $Enums.ActivityKind
    }> = []
    const lineData: Prisma.SupplierQuoteLineUpdateInput = {}

    if (line) {
      if ('unitPrice' in w && w.unitPrice) {
        lineChanges.push({
          field: 'unitPrice',
          before: line.unitPrice?.toString() ?? null,
          after: w.unitPrice,
          kind: 'money',
        })
        lineData.unitPrice = String(w.unitPrice)
        lineData.unreadable = false
      }
      if ('priceBasis' in w && w.priceBasis) {
        lineChanges.push({ field: 'priceBasis', before: null, after: w.priceBasis, kind: 'money' })
        lineData.priceBasis = String(w.priceBasis)
        const v = parsePrintedDecimal(
          line.printedUnitPrice,
          (q.flags as { convention?: DecimalConvention } | null)?.convention ?? 'ambiguous'
        )
        if (v) {
          lineData.unitPrice = v
          lineData.conversionNote = null
        }
      }
      if ('qtyOffered' in w && w.qtyOffered) {
        lineChanges.push({
          field: 'qtyOffered',
          before: null,
          after: w.qtyOffered,
          kind: 'quantity',
        })
        lineData.qtyOffered = String(w.qtyOffered)
      }
      if ('enquiryLineId' in w) {
        lineChanges.push({
          field: 'enquiryLineId',
          before: line.enquiryLineId,
          after: w.enquiryLineId ?? null,
          kind: 'link',
        })
        lineData.enquiryLine = w.enquiryLineId
          ? { connect: { id: String(w.enquiryLineId) } }
          : { disconnect: true }
        lineData.mappingMethod = 'manual'
        lineData.mappingConfidence = 'sure'
      }
      if ('kind' in w && w.kind) {
        lineChanges.push({ field: 'kind', before: line.kind, after: w.kind, kind: 'supplier' })
        lineData.kind = w.kind as $Enums.SupplierQuoteLineKind
      }
      if ('isAlternativeMake' in w) lineData.isAlternativeMake = Boolean(w.isAlternativeMake)
      if ('conditionLineIds' in w && Array.isArray(w.conditionLineIds))
        lineData.conditionLineIds = w.conditionLineIds as string[]
      if (Object.keys(lineData).length)
        await writeTracked(
          tx,
          {
            actor,
            enquiryId: q.enquiryId,
            subjectType: 'supplier_quote_line',
            subjectId: line.id,
            changes: lineChanges,
            note: `Decided by ${who.role === 'owner' ? 'the Owner' : 'the Helper'}: ${option.label}`,
          },
          (t) => t.supplierQuoteLine.update({ where: { id: line.id }, data: lineData })
        )
      // An accepted alternative or a weaker certificate is a deviation the client approves (S16, board 150).
      const target = (w.enquiryLineId as string | undefined) ?? line.enquiryLineId
      if (w.deviation && target && DEVIATION_FIELD[e.kind])
        await tx.deviation.create({
          data: {
            enquiryLineId: target,
            supplierQuoteLineId: line.id,
            field: DEVIATION_FIELD[e.kind]!,
            asked: String(details.asked ?? '') || null,
            offered:
              String(details.offered ?? line.offeredMake ?? line.offeredPartNo ?? '') || null,
            status: 'pending',
          },
        })
    } else if (w.deviation && e.kind === 'certification_below') {
      // A quote-level certificate: a deviation on every mapped line.
      const lines = await tx.supplierQuoteLine.findMany({
        where: { quoteId: q.id, enquiryLineId: { not: null } },
        select: { id: true, enquiryLineId: true },
      })
      for (const l of lines)
        await tx.deviation.create({
          data: {
            enquiryLineId: l.enquiryLineId!,
            supplierQuoteLineId: l.id,
            field: 'certification',
            asked: String(details.asked ?? '') || null,
            offered: q.certification,
            status: 'pending',
          },
        })
    }

    // The currency named by the Owner (never assumed): the quote's prices are read from what was printed.
    if (option.id === 'set_currency') {
      const read = readCurrency(extra.currency ?? '')
      if (!read.currency) throw new SafeError('Name a currency, e.g. AED.')
      await writeTracked(
        tx,
        {
          actor,
          enquiryId: q.enquiryId,
          subjectType: 'supplier_quote',
          subjectId: q.id,
          changes: [{ field: 'currency', before: q.currency, after: read.currency, kind: 'money' }],
          note: `Decided by the Owner: ${extra.reason}`,
        },
        (t) => t.supplierQuote.update({ where: { id: q.id }, data: { currency: read.currency } })
      )
      await reparseLines(
        tx,
        q.id,
        (q.flags as { convention?: DecimalConvention } | null)?.convention ?? 'ambiguous',
        q.enquiryId,
        who
      )
      const lock = await fxLockFor(
        {
          currency: read.currency,
          quoteDate: q.quoteDate?.toISOString().slice(0, 10) ?? null,
          receivedAt: q.receivedAt,
        },
        tx,
        fx
      )
      if (lock.patch)
        await tx.supplierQuote.update({
          where: { id: q.id },
          data: {
            fxRateId: lock.patch.fxRateId,
            fxRateToAed: lock.patch.fxRateToAed,
            fxRateDate: lock.patch.fxRateDate,
            fxLockedAt: lock.patch.fxLockedAt,
          },
        })
    }
    if (option.id === 'lock_latest' && w.fxRate) {
      await writeTracked(
        tx,
        {
          actor,
          enquiryId: q.enquiryId,
          subjectType: 'supplier_quote',
          subjectId: q.id,
          changes: [{ field: 'fxRateToAed', before: null, after: w.fxRate, kind: 'money' }],
          note: 'Locked to the latest rate on file, older than the lock age',
        },
        (t) =>
          t.supplierQuote.update({
            where: { id: q.id },
            data: {
              fxRateToAed: String(w.fxRate),
              fxRateDate: w.fxRateDate ? new Date(`${w.fxRateDate}T00:00:00Z`) : null,
              fxLockedAt: new Date(),
            },
          })
      )
    }
    if (option.id === 'enter_rate')
      throw new SafeError('Enter the rate on Validity and FX first; the lock follows.')

    const asks = option.asks ?? null
    await tx.quoteException.update({
      where: { id: e.id },
      data: {
        status: asks ? 'deferred' : 'resolved',
        chosenOption: option.id,
        resolution:
          asks && asks !== 'currency' && asks !== 'clearer'
            ? `Asked: ${asks}`
            : `${option.label}${extra.reason ? ` · ${extra.reason}` : ''}`,
        resolvedById: who.id,
        resolvedAt: new Date(),
      },
    })
    await tx.activityEvent.create({
      data: {
        actorKind: 'user',
        actorId: who.id,
        enquiryId: q.enquiryId,
        subjectType: 'supplier_quote',
        subjectId: q.id,
        kind: 'decision',
        field: `exception.${e.kind}`,
        note: `Decided by ${who.role === 'owner' ? 'the Owner' : 'the Helper'}: ${option.label}`,
      },
    })

    // The last open exception confirms the quote, with the resolver as the actor.
    let confirmed = false
    const open = await tx.quoteException.count({ where: { quoteId: q.id, status: 'open' } })
    if (
      !open &&
      canTransitionSupplierQuote(q.status, 'confirmed', {
        actorIsPerson: true,
        exceptionsResolved: true,
      }).ok
    ) {
      await writeTracked(
        tx,
        {
          actor,
          enquiryId: q.enquiryId,
          subjectType: 'supplier_quote',
          subjectId: q.id,
          changes: [{ field: 'status', before: q.status, after: 'confirmed', kind: 'status' }],
          note: 'Every exception decided',
        },
        (t) =>
          t.supplierQuote.update({
            where: { id: q.id },
            data: { status: 'confirmed', confirmedById: who.id, confirmedAt: new Date() },
          })
      )
      confirmed = true
    }
    if (q.recipientId) await recomputeRecipient(tx, q.recipientId, actor)
    await bumpCounters([rfqsLiveKey(q.enquiry.ref)], 1, tx)
    return { confirmed, asks, quoteId: q.id, enquiryId: q.enquiryId }
  }, TX_OPTIONS)

  // S16: a quote confirmed by its last exception is landed after the commit.
  if (out.confirmed) await afterQuoteConfirmed(out.quoteId)

  // The question goes as a draft for approval (ask_open_copy), after the decision has committed.
  let asked: string | null = null
  if (out.asks)
    asked = await requestAction({
      actionKey: 'ask_open_copy',
      subjectType: 'supplier_quote',
      subjectId: out.quoteId,
      enquiryId: out.enquiryId,
      trigger: 'person',
      origin: 'live',
      sourceVersion:
        out.asks === 'currency'
          ? `currency:${out.quoteId}`
          : out.asks === 'clearer'
            ? `clearer:${out.quoteId}`
            : `question:${exceptionId}`,
    })
  return { resolved: true, confirmed: out.confirmed, asked }
}
