import 'server-only'
import {
  canTransitionRfq,
  formatRfqRef,
  parseRfqRef,
  RFQ_UNSENT,
  type RfqStatusValue,
} from '@indus/ops-core'
import { opsDb, type Prisma } from '@indus/ops-db'
import { uuid7 } from '../../lib/uuid7'
import { SafeError } from '../../lib/safe-message'
import { gmailFor } from '../gmail/mailbox-client'
import type { GmailApi } from '../gmail/client'
import { allocate, peek, release, type NumberTx } from '../numbering/allocate'
import { currentScope } from '../numbering/sequences'

/**
 * IH-RFQ refs (S12-T02, ADR-15): one per trade group, from ops.allocate_number('supplier_rfq', 'YYMM') inside the
 * transaction that creates the group's RFQ. Never max() + 1.
 *
 *   precheck   before allocating (outside any transaction), the next candidates are searched in both mailboxes'
 *              Sent mail; a hit is recorded as an external observation, so allocate_number skips it and records
 *              it void · seen in Sent (board 134 "P05 skipped · already sent from purchase@").
 *   reserve    allocate against a new RFQ id; a released RFQ row holding the same ref (a merged-away group) is
 *              removed first: the series reuses its lowest released number and nothing of that row ever left.
 *   release    only while no recipient of the RFQ reached sent: ops.release_number, then status released with
 *              the reason.
 */
export const RFQ_SEQUENCE = 'supplier_rfq'
export const RFQ_SENT_STATUSES = [
  'sent',
  'opened',
  'auto_reply',
  'bounced',
  'replied_question',
  'partial_quote',
  'quoted',
  'regretted',
  'no_reply',
] as const

export const NOT_SEEDED =
  'The IH-RFQ series is not set up yet. The Owner sets its next number in Settings › Numbering.'

export function rfqScope(now = new Date()): string {
  return currentScope('month', now)
}

export async function rfqSeriesSeeded(
  db: Pick<Prisma.TransactionClient, 'numberSequence'> = opsDb
) {
  const s = await db.numberSequence.findUnique({
    where: { key: RFQ_SEQUENCE },
    select: { seededAt: true },
  })
  return !!s?.seededAt
}

export interface PrecheckResult {
  checked: string[]
  seen: string[]
  gmailFailed: boolean
}

/**
 * Search Sent mail for the next `count` refs and record any that already went out (outside Ops). Reads Gmail and
 * writes observations; holds no transaction. A Gmail failure is reported, never thrown: allocate_number still
 * skips everything already observed by the nightly continuity run.
 */
export async function precheckSentRefs(
  count: number,
  deps: { gmail?: (mailboxId: string) => GmailApi; now?: Date } = {}
): Promise<PrecheckResult> {
  const now = deps.now ?? new Date()
  const scope = rfqScope(now)
  const next = await peek(opsDb, RFQ_SEQUENCE, scope)
  const first = next ? parseRfqRef(next) : null
  if (!first) return { checked: [], seen: [], gmailFailed: false }
  const candidates = Array.from({ length: Math.max(1, count) + 1 }, (_, i) =>
    formatRfqRef(first.yymm, first.n + i)
  )
  const mailboxes = await opsDb.mailbox.findMany({
    where: {
      role: { in: ['client', 'supplier'] },
      status: { in: ['live', 'behind', 'backfilling'] },
    },
    select: { id: true },
  })
  const seen = new Set<string>()
  let gmailFailed = false
  for (const mb of mailboxes) {
    const gmail = (deps.gmail ?? ((id: string) => gmailFor(id, 'live')))(mb.id)
    for (const ref of candidates) {
      if (seen.has(ref)) continue
      try {
        const list = await gmail.messages.list({ q: `in:sent "${ref}"`, maxResults: 1 })
        const id = list.messages?.[0]?.id
        if (id) {
          seen.add(ref)
          const p = parseRfqRef(ref)!
          await opsDb.externalNumberObservation.createMany({
            data: [
              {
                sequenceKey: RFQ_SEQUENCE,
                formatted: ref,
                value: BigInt(p.n),
                scope,
                source: 'gmail_sent',
                sourceRef: id,
                observedAt: now,
              },
            ],
            skipDuplicates: true,
          })
        }
      } catch {
        gmailFailed = true
      }
    }
  }
  return { checked: candidates, seen: [...seen], gmailFailed }
}

/** Reserve the next ref for a trade group and create its RFQ (status reserved). Inside the caller's transaction. */
export async function reserveRfqRef(
  tx: NumberTx,
  input: { enquiryId: string; tradeGroupId: string; createdById?: string | null; now?: Date }
): Promise<{ rfqId: string; ref: string }> {
  const rfqId = uuid7()
  const { formatted } = await allocate(tx, RFQ_SEQUENCE, rfqScope(input.now), {
    type: 'supplier_rfq',
    id: rfqId,
  })
  const previous = await tx.supplierRfq.findUnique({
    where: { ref: formatted },
    select: { id: true, status: true },
  })
  if (previous) {
    if (previous.status !== 'released')
      throw new Error(`allocate_number returned ${formatted}, which an open RFQ still holds`)
    await tx.supplierRfq.delete({ where: { id: previous.id } })
  }
  await tx.supplierRfq.create({
    data: {
      id: rfqId,
      ref: formatted,
      enquiryId: input.enquiryId,
      tradeGroupId: input.tradeGroupId,
      status: 'reserved',
      createdById: input.createdById ?? null,
    },
    select: { id: true },
  })
  return { rfqId, ref: formatted }
}

/** True when any supplier on the RFQ has been sent it. */
export async function rfqWasSent(
  tx: Pick<Prisma.TransactionClient, 'supplierRfqRecipient'>,
  rfqId: string
): Promise<boolean> {
  const n = await tx.supplierRfqRecipient.count({
    where: { rfqId, OR: [{ status: { in: [...RFQ_SENT_STATUSES] } }, { sentAt: { not: null } }] },
  })
  return n > 0
}

/** Give a ref back. Refused once anything was sent. */
export async function releaseRfqRef(
  tx: NumberTx,
  rfqId: string,
  reason: string,
  now = new Date()
): Promise<{ ref: string } | null> {
  const rfq = await tx.supplierRfq.findUnique({
    where: { id: rfqId },
    select: { id: true, ref: true, status: true },
  })
  if (!rfq || rfq.status === 'released') return null
  const status = rfq.status as RfqStatusValue
  if (!RFQ_UNSENT.has(status) || (await rfqWasSent(tx, rfqId)))
    throw new SafeError(`${rfq.ref} has already been sent; move lines instead.`)
  const check = canTransitionRfq(status, 'released')
  if (!check.ok) throw new SafeError(check.reason)
  // Cancel any draft or scheduled email of this RFQ that has not left (nothing left the building).
  await tx.outboundEmail.updateMany({
    where: {
      subjectType: 'supplier_rfq_recipient',
      subjectId: {
        in: (
          await tx.supplierRfqRecipient.findMany({ where: { rfqId }, select: { id: true } })
        ).map((r) => r.id),
      },
      status: { in: ['draft', 'awaiting_approval', 'scheduled', 'held', 'waiting_for_mailbox'] },
    },
    data: { status: 'cancelled', failureReason: `RFQ ${rfq.ref} released: ${reason}` },
  })
  await release(tx, RFQ_SEQUENCE, rfq.ref, { outboundStatus: null })
  await tx.supplierRfq.update({
    where: { id: rfq.id },
    data: { status: 'released', releasedAt: now, releasedReason: reason, tradeGroupId: null },
  })
  return { ref: rfq.ref }
}

/** The group's live RFQ (not released, not withdrawn), if any. */
export async function groupRfq(
  tx: Pick<Prisma.TransactionClient, 'supplierRfq'>,
  tradeGroupId: string
): Promise<{ id: string; ref: string; status: RfqStatusValue; createdAt: Date } | null> {
  const r = await tx.supplierRfq.findFirst({
    where: { tradeGroupId, kind: 'primary', status: { notIn: ['released', 'withdrawn'] } },
    orderBy: { createdAt: 'asc' },
    select: { id: true, ref: true, status: true, createdAt: true },
  })
  return r ? { ...r, status: r.status as RfqStatusValue } : null
}
