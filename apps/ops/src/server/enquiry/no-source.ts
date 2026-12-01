import 'server-only'
import { opsDb } from '@indus/ops-db'
import { SafeError } from '../../lib/safe-message'
import { TX_OPTIONS } from '../../lib/tx-options'
import { bumpCounters, recordCounterKey } from '../assistant/live-counter'
import { requestActionQuietly } from '../assistant/request'
import { setActor } from '../assistant/write-tracked'
import { scopeVersion } from './choose-path'
import { changeLineStatus } from './transition'

/**
 * Board 169's ways out for a line with no source (S16-T05). Ask the client for a drawing or a nameplate photo (#7,
 * this line only); widen to equivalents or research a new supplier (S13, on the group's research page); quote it
 * as Not quoted with a reason (the quotation prints the reason, S17); or regret the line (S09's regret card, line
 * scope, Draft and ask). The last two change what the client sees, so they are the Owner's. The line is marked
 * no_source first when it is still in sourcing, so the state machine records how it got there.
 */
export type WayOut = 'ask_client' | 'not_quoted' | 'regret'

async function markNoSource(lineId: string, who: { id: string }) {
  await opsDb.$transaction(async (tx) => {
    await setActor(tx, { kind: 'user', id: who.id })
    const l = await tx.enquiryLine.findUniqueOrThrow({
      where: { id: lineId },
      select: { status: true },
    })
    if (l.status === 'sourcing')
      await changeLineStatus(tx, {
        lineId,
        to: 'no_source',
        actor: { kind: 'user', id: who.id },
        note: 'No supplier can quote it: every one asked regretted or stayed silent, and research found nothing',
      })
  }, TX_OPTIONS)
}

export async function applyNoSourceWayOut(
  input: { ref: string; lineId: string; option: WayOut; reason?: string | null },
  who: { id: string; role: 'owner' | 'helper' }
): Promise<{ queued?: boolean }> {
  const l = await opsDb.enquiryLine.findUnique({
    where: { id: input.lineId },
    select: { no: true, status: true, enquiryId: true, enquiry: { select: { ref: true } } },
  })
  if (!l || l.enquiry.ref !== input.ref) throw new SafeError('That line is not on this enquiry.')
  if ((input.option === 'not_quoted' || input.option === 'regret') && who.role !== 'owner')
    throw new SafeError(
      'Not quoting or regretting a line is the Owner’s: it changes what the client sees.'
    )
  await markNoSource(input.lineId, who)
  if (input.option === 'ask_client')
    return {
      queued: await requestActionQuietly({
        actionKey: 'ask_client_questions',
        subjectType: 'enquiry',
        subjectId: l.enquiryId,
        enquiryId: l.enquiryId,
        trigger: 'person',
        origin: 'live',
        sourceVersion: `nosource:${l.no}@${Date.now()}`,
        requestedById: who.id,
      }),
    }
  if (input.option === 'regret')
    return {
      queued: await requestActionQuietly({
        actionKey: 'regret_client',
        subjectType: 'enquiry',
        subjectId: l.enquiryId,
        enquiryId: l.enquiryId,
        trigger: 'person',
        origin: 'live',
        sourceVersion: scopeVersion('lines', [l.no], new Date()),
        requestedById: who.id,
        hint: 'no_source_found',
      }),
    }
  const reason = input.reason?.trim() || 'no source available'
  await opsDb.$transaction(async (tx) => {
    await setActor(tx, { kind: 'user', id: who.id })
    await changeLineStatus(tx, {
      lineId: input.lineId,
      to: 'not_quoted',
      ctx: { notQuotedReason: reason },
      actor: { kind: 'user', id: who.id },
      note: `Line ${l.no} quoted as Not quoted: ${reason}`,
      data: { notQuotedReason: reason },
    })
    await bumpCounters([recordCounterKey(input.ref)], 1, tx)
  }, TX_OPTIONS)
  return {}
}
