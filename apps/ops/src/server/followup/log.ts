import 'server-only'
import {
  canTransition,
  CLIENT_STATUS_LABEL,
  probabilityFor,
  type ClientStatusKey,
} from '@indus/ops-core'
import { opsDb, Prisma } from '@indus/ops-db'
import { SafeError } from '../../lib/safe-message'
import { setActor, writeTracked } from '../assistant/write-tracked'
import { changeEnquiryStage } from '../enquiry/transition'
import { getSetting } from '../settings/get'
import { pauseFollowUpReminders } from './pause'

/**
 * Logging a follow-up (S22-T02, board 67): one transaction writes the follow_up_entry, the quotation's pipeline
 * fields (client status, probability, expected PO, next touch, a counter-offer's target), the next-touch task
 * (created, or the open one moved), the pause, the option tasks and the activity rows. The client's response
 * routes the next step: still deciding (nothing more), asks for changes (Negotiation and a "Prepare revision" task),
 * counter-offer (the target price), purchase order (the PO check) and lost (the close dialog).
 */
export const RESPONSES = [
  'still_deciding',
  'asks_for_changes',
  'counter_offer',
  'purchase_order',
  'lost',
] as const
export type FollowUpResponse = (typeof RESPONSES)[number]

export type LogFollowUpInput = {
  enquiryId: string
  quotationId: string
  channel: 'call' | 'email' | 'meeting'
  summary: string
  clientStatus: ClientStatusKey | null
  probabilityPct: number | null
  expectedPoAt: string | null
  nextTouchAt: string | null
  nextTouchChannel: 'call' | 'email' | 'meeting' | null
  options: { pauseReminders: boolean; holdPrices: string | null; splitQuotation: boolean }
  response: FollowUpResponse
  targetPrice: number | null
}

export type LogFollowUpResult = { entryId: string; nextTouchAt: string | null; goTo: string | null }

const day = (s: string) => new Date(`${s}T00:00:00Z`)

export async function logFollowUp(
  actor: { id: string; name?: string | null },
  i: LogFollowUpInput,
  now = new Date()
): Promise<LogFollowUpResult> {
  if (i.summary.trim().length < 3) throw new SafeError('Say what the client said.')
  if (i.response === 'counter_offer' && !(i.targetPrice && i.targetPrice > 0))
    throw new SafeError('Give the client’s target price.')
  if (i.nextTouchAt && i.nextTouchAt < now.toISOString().slice(0, 10))
    throw new SafeError('The next touch is in the past.')
  const table = ((await getSetting('pipeline.probability').catch(() => null))?.byClientStatus ??
    {}) as Record<string, number>
  const status: ClientStatusKey | null =
    i.response === 'counter_offer'
      ? 'counter_offer'
      : i.response === 'asks_for_changes'
        ? 'asked_for_changes'
        : i.clientStatus
  const probability = probabilityFor(status, table, i.probabilityPct)
  const ref = await opsDb.enquiry.findUniqueOrThrow({
    where: { id: i.enquiryId },
    select: { ref: true },
  })
  const po =
    i.response === 'purchase_order'
      ? await opsDb.poCheck.findFirst({
          where: { quotationId: i.quotationId, status: { in: ['open', 'ready'] } },
          orderBy: { createdAt: 'desc' },
          select: { id: true },
        })
      : null

  const out = await opsDb.$transaction(async (tx) => {
    await setActor(tx, { kind: 'user', id: actor.id })
    const q = await tx.quotation.findUniqueOrThrow({
      where: { id: i.quotationId },
      select: {
        enquiryId: true,
        number: true,
        clientStatus: true,
        probabilityPct: true,
        nextTouchAt: true,
        expectedPoAt: true,
        targetPrice: true,
      },
    })
    if (q.enquiryId !== i.enquiryId) throw new SafeError('That quotation is not on this enquiry.')
    const entry = await tx.followUpEntry.create({
      data: {
        enquiryId: i.enquiryId,
        quotationId: i.quotationId,
        at: now,
        channel: i.channel,
        summary: i.summary.trim().slice(0, 2000),
        clientStatus: status,
        outcome: i.response,
        probabilityPct: probability,
        expectedPoAt: i.expectedPoAt ? day(i.expectedPoAt) : null,
        nextTouchAt: i.nextTouchAt ? day(i.nextTouchAt) : null,
        nextTouchNote: i.nextTouchChannel,
        byUserId: actor.id,
      },
      select: { id: true },
    })
    const data: Prisma.QuotationUpdateInput = {
      ...(status ? { clientStatus: status } : {}),
      ...(probability !== null ? { probabilityPct: probability } : {}),
      ...(i.expectedPoAt ? { expectedPoAt: day(i.expectedPoAt) } : {}),
      nextTouchAt: i.nextTouchAt ? day(i.nextTouchAt) : null,
      ...(i.response === 'counter_offer'
        ? { targetPrice: new Prisma.Decimal(i.targetPrice!) }
        : {}),
    }
    await writeTracked(
      tx,
      {
        actor: { kind: 'user', id: actor.id },
        enquiryId: i.enquiryId,
        subjectType: 'quotation',
        subjectId: i.quotationId,
        changes: [
          ...(status && status !== q.clientStatus
            ? [
                {
                  field: 'clientStatus',
                  before: q.clientStatus,
                  after: status,
                  kind: 'status' as const,
                },
              ]
            : []),
          ...(probability !== null && probability !== q.probabilityPct
            ? [
                {
                  field: 'probabilityPct',
                  before: q.probabilityPct,
                  after: probability,
                  kind: 'decision' as const,
                },
              ]
            : []),
          {
            field: 'nextTouchAt',
            before: q.nextTouchAt?.toISOString().slice(0, 10) ?? null,
            after: i.nextTouchAt,
            kind: 'decision' as const,
          },
          ...(i.response === 'counter_offer'
            ? [
                {
                  field: 'targetPrice',
                  before: q.targetPrice?.toString() ?? null,
                  after: String(i.targetPrice),
                  kind: 'money' as const,
                  sensitive: false,
                },
              ]
            : []),
        ],
        note: `${i.channel === 'call' ? 'Call' : i.channel === 'email' ? 'Email' : 'Meeting'} logged on ${q.number ?? 'the quotation'}${status ? ` · ${CLIENT_STATUS_LABEL[status]}` : ''}`,
      },
      async (t) => {
        await t.quotation.update({ where: { id: i.quotationId }, data })
        // The next touch: the open follow-up task moves; otherwise one is created.
        if (i.nextTouchAt) {
          const open = await t.task.findFirst({
            where: {
              kind: 'follow_up',
              subjectType: 'quotation',
              subjectId: i.quotationId,
              status: 'open',
            },
            orderBy: { dueAt: 'asc' },
            select: { id: true },
          })
          const title = `Follow up ${ref.ref} · ${i.nextTouchChannel === 'email' ? 'write to' : i.nextTouchChannel === 'meeting' ? 'meet' : 'call'} the client`
          if (open)
            await t.task.update({
              where: { id: open.id },
              data: { dueAt: new Date(`${i.nextTouchAt}T05:00:00Z`), title },
            })
          else
            await t.task.create({
              data: {
                title,
                kind: 'follow_up',
                source: 'manual',
                dueAt: new Date(`${i.nextTouchAt}T05:00:00Z`),
                assigneeId: actor.id,
                enquiryId: i.enquiryId,
                subjectType: 'quotation',
                subjectId: i.quotationId,
                createdById: actor.id,
              },
            })
        }
        if (i.options.holdPrices)
          await t.task.create({
            data: {
              title: `Ask suppliers to hold prices on ${ref.ref} to ${i.options.holdPrices}`,
              kind: 'general',
              source: 'manual',
              dueAt: now,
              assigneeId: actor.id,
              enquiryId: i.enquiryId,
              subjectType: 'quotation',
              subjectId: i.quotationId,
              createdById: actor.id,
            },
          })
        if (i.options.splitQuotation)
          await t.task.create({
            data: {
              title: `Prepare a split quotation for ${ref.ref}`,
              kind: 'general',
              source: 'manual',
              dueAt: now,
              assigneeId: actor.id,
              enquiryId: i.enquiryId,
              subjectType: 'quotation',
              subjectId: i.quotationId,
              createdById: actor.id,
            },
          })
        if (i.response === 'asks_for_changes')
          await t.task.create({
            data: {
              title: `Prepare revision of ${q.number ?? 'the quotation'}: ${i.summary.trim().slice(0, 120)}`,
              kind: 'general',
              source: 'manual',
              dueAt: now,
              assigneeId: actor.id,
              enquiryId: i.enquiryId,
              subjectType: 'quotation',
              subjectId: i.quotationId,
              createdById: actor.id,
            },
          })
      }
    )
    if (i.options.pauseReminders && i.nextTouchAt)
      await pauseFollowUpReminders(tx, {
        quotationId: i.quotationId,
        until: day(i.nextTouchAt),
        actor,
      })
    if (i.response === 'asks_for_changes') {
      const e = await tx.enquiry.findUniqueOrThrow({
        where: { id: i.enquiryId },
        select: { stage: true },
      })
      if (canTransition(e.stage as never, 'negotiation').ok)
        await changeEnquiryStage(tx, {
          enquiryId: i.enquiryId,
          to: 'negotiation',
          actor: { kind: 'user', id: actor.id },
          note: 'The client asked for changes',
        })
    }
    return { entryId: entry.id }
  })
  const base = `/enquiries/${ref.ref}`
  return {
    entryId: out.entryId,
    nextTouchAt: i.nextTouchAt,
    goTo:
      i.response === 'purchase_order'
        ? po
          ? `${base}/quotation?po=${po.id}`
          : `${base}/activity?view=follow-up&po=missing`
        : i.response === 'lost'
          ? `${base}/activity?view=follow-up&close=lost`
          : null,
  }
}
