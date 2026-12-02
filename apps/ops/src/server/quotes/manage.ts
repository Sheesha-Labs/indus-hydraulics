import 'server-only'
import {
  canTransitionRecipient,
  canTransitionSupplierQuote,
  recipientOutcome,
  type RecipientStatusValue,
} from '@indus/ops-core'
import { opsDb, type Prisma } from '@indus/ops-db'
import { SafeError } from '../../lib/safe-message'
import { TX_OPTIONS } from '../../lib/tx-options'
import { bumpCounters } from '../assistant/live-counter'
import { setActor, writeTracked } from '../assistant/write-tracked'
import { rfqsLiveKey, transitionRecipient } from '../sourcing/recipient-transition'
import { afterQuoteConfirmed } from './after-confirm'

/**
 * Board 142's person actions (S15-T04). Mappings are confirmed or changed; printed and parsed values are never
 * edited here. Confirm needs every exception resolved (a Helper confirms only a quote with nothing flagged);
 * reject is for a reply that is not a quote or was filed against the wrong RFQ. Each recomputes the recipient's
 * outcome from the quotes still live.
 */
type Tx = Prisma.TransactionClient
export interface Person {
  id: string
  role: 'owner' | 'helper'
}

/** The recipient follows its live quotes (quoted / partial / regretted); never moves back from quoted to sent. */
export async function recomputeRecipient(
  tx: Tx,
  recipientId: string,
  actor: { kind: 'user' | 'assistant'; id?: string | null }
) {
  const r = await tx.supplierRfqRecipient.findUniqueOrThrow({
    where: { id: recipientId },
    select: {
      status: true,
      rfq: { select: { lines: { where: { droppedAt: null }, select: { lineId: true } } } },
    },
  })
  const live = await tx.supplierQuoteLine.findMany({
    where: { quote: { recipientId, status: { in: ['capturing', 'needs_review', 'confirmed'] } } },
    select: { enquiryLineId: true, kind: true },
  })
  const outcome = recipientOutcome(
    r.rfq.lines.map((l) => l.lineId),
    live
  )
  if (
    outcome &&
    outcome !== r.status &&
    canTransitionRecipient(r.status as RecipientStatusValue, outcome).ok
  )
    await transitionRecipient(tx, recipientId, outcome, { actor })
}

export async function confirmQuote(quoteId: string, who: Person): Promise<void> {
  const confirmed = await opsDb.$transaction(async (tx) => {
    await setActor(tx, { kind: 'user', id: who.id })
    const q = await tx.supplierQuote.findUniqueOrThrow({
      where: { id: quoteId },
      select: {
        status: true,
        enquiryId: true,
        recipientId: true,
        enquiry: { select: { ref: true } },
        _count: { select: { exceptions: { where: { status: 'open' } } } },
        lines: { where: { isAlternativeMake: true }, select: { id: true } },
      },
    })
    if (q.status === 'confirmed') return false
    if (who.role === 'helper' && (q._count.exceptions || q.lines.length))
      throw new SafeError('A quote with flags is confirmed by the Owner.')
    const c = canTransitionSupplierQuote(q.status, 'confirmed', {
      actorIsPerson: true,
      exceptionsResolved: q._count.exceptions === 0,
    })
    if (!c.ok) throw new SafeError(c.reason)
    await writeTracked(
      tx,
      {
        actor: { kind: 'user', id: who.id },
        enquiryId: q.enquiryId,
        subjectType: 'supplier_quote',
        subjectId: quoteId,
        changes: [{ field: 'status', before: q.status, after: 'confirmed', kind: 'status' }],
      },
      (t) =>
        t.supplierQuote.update({
          where: { id: quoteId },
          data: {
            status: 'confirmed',
            confirmedById: who.id,
            confirmedAt: new Date(),
            autoConfirmed: false,
          },
        })
    )
    await bumpCounters([rfqsLiveKey(q.enquiry.ref)], 1, tx)
    return true
  }, TX_OPTIONS)
  // S16: land the confirmed quote once the confirm has committed.
  if (confirmed) await afterQuoteConfirmed(quoteId)
}

export type RemapTarget =
  { kind: 'line'; enquiryLineId: string; alternative?: boolean } | { kind: 'not_quoted' }

export async function remapLine(
  quoteLineId: string,
  target: RemapTarget,
  who: Person
): Promise<void> {
  await opsDb.$transaction(async (tx) => {
    await setActor(tx, { kind: 'user', id: who.id })
    const l = await tx.supplierQuoteLine.findUniqueOrThrow({
      where: { id: quoteLineId },
      select: {
        enquiryLineId: true,
        kind: true,
        isAlternativeMake: true,
        quote: { select: { id: true, status: true, enquiryId: true, recipientId: true } },
      },
    })
    if (['superseded', 'rejected', 'duplicate'].includes(l.quote.status))
      throw new SafeError('This quote is no longer live.')
    if (target.kind === 'line') {
      const own = await tx.enquiryLine.count({
        where: { id: target.enquiryLineId, enquiryId: l.quote.enquiryId },
      })
      if (!own) throw new SafeError('That line is not on this enquiry.')
    }
    const after =
      target.kind === 'not_quoted'
        ? { enquiryLineId: null, kind: l.kind, isAlternativeMake: l.isAlternativeMake }
        : {
            enquiryLineId: target.enquiryLineId,
            kind: target.alternative
              ? ('alternative' as const)
              : l.kind === 'alternative' && !target.alternative
                ? ('exact' as const)
                : l.kind,
            isAlternativeMake: target.alternative ?? l.isAlternativeMake,
          }
    await writeTracked(
      tx,
      {
        actor: { kind: 'user', id: who.id },
        enquiryId: l.quote.enquiryId,
        subjectType: 'supplier_quote_line',
        subjectId: quoteLineId,
        changes: [
          {
            field: 'enquiryLineId',
            before: l.enquiryLineId,
            after: after.enquiryLineId,
            kind: 'link',
          },
          { field: 'kind', before: l.kind, after: after.kind, kind: 'supplier' },
        ],
        note: 'Mapping fixed by a person',
      },
      (t) =>
        t.supplierQuoteLine.update({
          where: { id: quoteLineId },
          data: { ...after, mappingMethod: 'manual', mappingConfidence: 'sure' },
        })
    )
    // A mapping exception on this line is settled by the fix.
    await tx.quoteException.updateMany({
      where: { quoteLineId, status: 'open', kind: { in: ['mapping_unsure', 'unmatched_line'] } },
      data: {
        status: 'resolved',
        resolution: 'Mapping fixed by a person',
        resolvedById: who.id,
        resolvedAt: new Date(),
        chosenOption: 'manual',
      },
    })
    if (l.quote.recipientId)
      await recomputeRecipient(tx, l.quote.recipientId, { kind: 'user', id: who.id })
  }, TX_OPTIONS)
}

export async function rejectQuote(quoteId: string, reason: string, who: Person): Promise<void> {
  await opsDb.$transaction(async (tx) => {
    await setActor(tx, { kind: 'user', id: who.id })
    const q = await tx.supplierQuote.findUniqueOrThrow({
      where: { id: quoteId },
      select: {
        status: true,
        enquiryId: true,
        recipientId: true,
        enquiry: { select: { ref: true } },
      },
    })
    const c = canTransitionSupplierQuote(q.status, 'rejected')
    if (!c.ok) throw new SafeError(c.reason)
    await writeTracked(
      tx,
      {
        actor: { kind: 'user', id: who.id },
        enquiryId: q.enquiryId,
        subjectType: 'supplier_quote',
        subjectId: quoteId,
        changes: [{ field: 'status', before: q.status, after: 'rejected', kind: 'status' }],
        note: reason,
      },
      (t) => t.supplierQuote.update({ where: { id: quoteId }, data: { status: 'rejected' } })
    )
    await tx.quoteException.updateMany({
      where: { quoteId, status: 'open' },
      data: {
        status: 'resolved',
        resolution: `Quote rejected: ${reason}`,
        resolvedById: who.id,
        resolvedAt: new Date(),
      },
    })
    if (q.recipientId) await recomputeRecipient(tx, q.recipientId, { kind: 'user', id: who.id })
    await bumpCounters([rfqsLiveKey(q.enquiry.ref)], 1, tx)
  }, TX_OPTIONS)
}

/** Board 144 (S15-T06): the date a supplier promised the lines "to follow"; chasers count from it. */
export async function setPromisedDate(
  recipientId: string,
  date: string,
  who: Person
): Promise<void> {
  await opsDb.$transaction(async (tx) => {
    await setActor(tx, { kind: 'user', id: who.id })
    const r = await tx.supplierRfqRecipient.findUniqueOrThrow({
      where: { id: recipientId },
      select: {
        promisedBy: true,
        rfq: { select: { enquiryId: true, enquiry: { select: { ref: true } } } },
      },
    })
    const at = new Date(`${date}T00:00:00Z`)
    await writeTracked(
      tx,
      {
        actor: { kind: 'user', id: who.id },
        enquiryId: r.rfq.enquiryId,
        subjectType: 'supplier_rfq_recipient',
        subjectId: recipientId,
        changes: [
          {
            field: 'promisedBy',
            before: r.promisedBy?.toISOString().slice(0, 10) ?? null,
            after: date,
            kind: 'terms',
          },
        ],
        note: 'Promised date for the lines to follow',
      },
      (t) =>
        t.supplierRfqRecipient.update({
          where: { id: recipientId },
          data: { promisedBy: at, nextChaseAt: null },
        })
    )
    await bumpCounters([rfqsLiveKey(r.rfq.enquiry.ref)], 1, tx)
  }, TX_OPTIONS)
}
