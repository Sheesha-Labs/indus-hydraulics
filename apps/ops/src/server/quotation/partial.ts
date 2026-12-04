import 'server-only'
import { dayOfClock, extendGiveUp, giveUpDate, type Calendar } from '@indus/ops-core'
import { opsDb, type Prisma } from '@indus/ops-db'
import { SafeError } from '../../lib/safe-message'
import { TX_OPTIONS } from '../../lib/tx-options'
import { setActor, writeTracked } from '../assistant/write-tracked'
import { changeLineStatus } from '../enquiry/transition'
import { holidaysFor } from '../mail-send/slot'
import { priceQuotation } from '../pricing/price-quotation'
import { getSettings } from '../settings/get'
import { draftRevision } from '../enquiry/revision/ready'

/**
 * Partial now, rest later (S23-T03, boards 158 and 170; P13 supplementary default, P15 give-up 10 working days):
 *
 *   onPartialSent       inside the send settle: a line sent as "Price to follow" becomes To follow (its promised date
 *                       kept); a line a sent quotation now prices leaves To follow for Quoted
 *   planGiveUp          the to-follow clock sets each line's give-up date (N working days from the send, on the
 *                       UAE calendar) outside any transaction, then asks client_line_give_up when it comes
 *   extendLine          "5 more working days" (board 170 Branch B), counted
 *   draftFollowUp       a captured price: a supplementary quotation (new base, only the to-follow lines, the same
 *                       terms) or a revision of the main one (all lines), by the client's preference
 */
type Tx = Prisma.TransactionClient

export async function onPartialSent(
  tx: Tx,
  q: { id: string; enquiryId: string; number: string | null },
  actor: { kind: 'user'; id: string } | { kind: 'system' }
): Promise<void> {
  const lines = await tx.quotationLine.findMany({
    where: { quotationId: q.id, enquiryLineId: { not: null } },
    select: {
      status: true,
      expectedBy: true,
      enquiryLine: { select: { id: true, status: true, no: true } },
    },
  })
  for (const l of lines) {
    const el = l.enquiryLine!
    if (l.status === 'price_to_follow' && el.status !== 'to_follow') {
      if (el.status === 'open') await changeLineStatus(tx, { lineId: el.id, to: 'sourcing', actor })
      if (['open', 'sourcing', 'no_source'].includes(el.status))
        await changeLineStatus(tx, {
          lineId: el.id,
          to: 'to_follow',
          actor,
          // The give-up date is set by the to-follow clock outside this transaction (it reads the calendar).
          data: { followBy: l.expectedBy, giveUpAt: null },
          note: `Line ${el.no} sent as “Price to follow” on ${q.number ?? 'the quotation'}`,
        })
    }
    if (l.status === 'priced' && el.status === 'to_follow')
      await changeLineStatus(tx, {
        lineId: el.id,
        to: 'quoted',
        actor,
        data: { giveUpAt: null },
        note: `Line ${el.no} quoted on ${q.number ?? 'the quotation'}`,
      })
  }
}

async function uaeCalendar(now: Date): Promise<Calendar> {
  const [[weekends], holidays] = await Promise.all([
    getSettings(['calendar.country_weekends'] as const),
    holidaysFor(['AE'], now),
  ])
  return { country: 'AE', holidays, weekends }
}

const key = (d: Date) => d.toISOString().slice(0, 10)

/** The to-follow clock's work for one line: set its give-up date, or say it is due. */
export async function planGiveUp(
  lineId: string,
  now = new Date()
): Promise<'dated' | 'due' | 'waiting' | 'gone'> {
  const l = await opsDb.enquiryLine.findUnique({
    where: { id: lineId },
    select: {
      status: true,
      giveUpAt: true,
      quotationLines: {
        where: { status: 'price_to_follow', quotation: { sentAt: { not: null } } },
        orderBy: { quotation: { sentAt: 'desc' } },
        take: 1,
        select: { quotation: { select: { sentAt: true } } },
      },
    },
  })
  if (!l || l.status !== 'to_follow') return 'gone'
  if (l.giveUpAt) return key(l.giveUpAt) <= key(now) ? 'due' : 'waiting'
  const sentAt = l.quotationLines[0]?.quotation.sentAt
  if (!sentAt) return 'gone'
  const [[s], cal] = await Promise.all([
    getSettings(['quotation.to_follow'] as const),
    uaeCalendar(now),
  ])
  const date = giveUpDate(key(sentAt), s.giveUpWorkingDays, cal)
  await opsDb.enquiryLine.updateMany({
    where: { id: lineId, status: 'to_follow', giveUpAt: null },
    data: { giveUpAt: new Date(`${date}T00:00:00Z`) },
  })
  return date <= key(now) ? 'due' : 'dated'
}

/** Board 170 "5 more working days": counted on the calendar; any give-up card waiting is withdrawn. */
export async function extendLine(by: { id: string }, lineId: string, now = new Date()) {
  const l = await opsDb.enquiryLine.findUnique({
    where: { id: lineId },
    select: { status: true, giveUpAt: true, giveUpExtensions: true, enquiryId: true, no: true },
  })
  if (!l || l.status !== 'to_follow')
    throw new SafeError('That line is no longer waiting for a price.')
  const [[s], cal] = await Promise.all([
    getSettings(['quotation.to_follow'] as const),
    uaeCalendar(now),
  ])
  const from = l.giveUpAt && key(l.giveUpAt) > key(now) ? key(l.giveUpAt) : key(now)
  const date = extendGiveUp(from, s.extendWorkingDays, cal)
  await opsDb.$transaction(async (tx) => {
    await setActor(tx, { kind: 'user', id: by.id })
    await writeTracked(
      tx,
      {
        actor: { kind: 'user', id: by.id },
        enquiryId: l.enquiryId,
        subjectType: 'enquiry_line',
        subjectId: lineId,
        changes: [
          {
            field: 'giveUpAt',
            before: l.giveUpAt ? key(l.giveUpAt) : null,
            after: date,
            kind: 'decision',
          },
        ],
        note: `Line ${l.no}: ${s.extendWorkingDays} more working days, to ${date}`,
      },
      (t) =>
        t.enquiryLine.update({
          where: { id: lineId },
          data: { giveUpAt: new Date(`${date}T00:00:00Z`), giveUpExtensions: { increment: 1 } },
        })
    )
    await tx.assistantAction.updateMany({
      where: {
        actionKey: 'client_line_give_up',
        subjectType: 'enquiry_line',
        subjectId: lineId,
        state: { in: ['proposed', 'later'] },
      },
      data: { state: 'cancelled', staleReason: 'extended', staleAt: new Date() },
    })
  }, TX_OPTIONS)
  return { giveUpAt: date, extensions: l.giveUpExtensions + 1 }
}

export interface ToFollowLine {
  lineId: string
  lineNo: number
  description: string
  followBy: string | null
  giveUpAt: string | null
  clock: string | null
  due: boolean
  priced: boolean
  extensions: number
}

/** Board 170's clock rows: each to-follow line, its day of the clock, and whether a price is in. */
export async function toFollowLines(enquiryId: string, now = new Date()): Promise<ToFollowLine[]> {
  const lines = await opsDb.enquiryLine.findMany({
    where: { enquiryId, status: 'to_follow' },
    orderBy: { no: 'asc' },
    select: {
      id: true,
      no: true,
      description: true,
      followBy: true,
      giveUpAt: true,
      giveUpExtensions: true,
      selectedQuoteLineId: true,
      quotationLines: {
        where: { status: 'price_to_follow', quotation: { sentAt: { not: null } } },
        orderBy: { quotation: { sentAt: 'desc' } },
        take: 1,
        select: { quotation: { select: { sentAt: true } } },
      },
    },
  })
  if (!lines.length) return []
  const cal = await uaeCalendar(now)
  return lines.map((l) => {
    const sent = l.quotationLines[0]?.quotation.sentAt
    const c = sent && l.giveUpAt ? dayOfClock(key(now), key(sent), key(l.giveUpAt), cal) : null
    return {
      lineId: l.id,
      lineNo: l.no,
      description: l.description,
      followBy: l.followBy ? key(l.followBy) : null,
      giveUpAt: l.giveUpAt ? key(l.giveUpAt) : null,
      clock: c?.label ?? null,
      due: c?.due ?? false,
      priced: !!l.selectedQuoteLineId,
      extensions: l.giveUpExtensions,
    }
  })
}

/**
 * Send the priced to-follow lines: a supplementary quotation (a new base number at approval, only those lines,
 * the main quotation's terms) or a revision of the main quotation. Returns the draft to review and send (#20).
 */
export async function draftFollowUp(
  by: { id: string },
  i: { enquiryId: string; as: 'supplementary' | 'revision' }
): Promise<{ quotationId: string; href: string }> {
  const main = await opsDb.quotation.findFirst({
    where: {
      enquiryId: i.enquiryId,
      kind: { in: ['standard', 'revision'] },
      sentAt: { not: null },
      supersededBy: null,
      status: { in: ['sent', 'viewed', 'evaluating'] },
    },
    orderBy: { sentAt: 'desc' },
    select: {
      id: true,
      enquiry: { select: { ref: true } },
      clientId: true,
      attentionId: true,
      clientRef: true,
      currency: true,
      incoterm: true,
      incotermPlace: true,
      validityDays: true,
      vatTreatment: true,
      vatNoteLine: true,
      termsPresetId: true,
      globalMarginPct: true,
      stampMode: true,
    },
  })
  if (!main) throw new SafeError('Send the main quotation first.')
  const ready = await opsDb.enquiryLine.findMany({
    where: { enquiryId: i.enquiryId, status: 'to_follow', selectedQuoteLineId: { not: null } },
    select: { id: true },
  })
  if (!ready.length) throw new SafeError('No line to follow has a price yet.')
  const ref = main.enquiry.ref
  if (i.as === 'revision') {
    const d = await draftRevision({ quotationId: main.id, reason: 'price_to_follow_added' }, by)
    return { quotationId: d.quotationId, href: `/enquiries/${ref}/quotation/${d.label}` }
  }
  const open = await opsDb.quotation.findFirst({
    where: { supplementaryOfId: main.id, status: { in: ['draft', 'awaiting_approval'] } },
    select: { id: true },
  })
  const id =
    open?.id ??
    (await opsDb.$transaction(async (tx) => {
      await setActor(tx, { kind: 'user', id: by.id })
      let created = ''
      await writeTracked(
        tx,
        {
          actor: { kind: 'user', id: by.id },
          enquiryId: i.enquiryId,
          subjectType: 'quotation',
          subjectId: main.id,
          changes: [{ field: 'supplementary', before: null, after: 'drafted', kind: 'documents' }],
          note: 'Supplementary quotation drafted for the lines to follow',
        },
        async (t) => {
          created = (
            await t.quotation.create({
              data: {
                enquiryId: i.enquiryId,
                kind: 'supplementary',
                supplementaryOfId: main.id,
                status: 'draft',
                clientId: main.clientId,
                attentionId: main.attentionId,
                clientRef: main.clientRef,
                currency: main.currency,
                incoterm: main.incoterm,
                incotermPlace: main.incotermPlace,
                validityDays: main.validityDays,
                vatTreatment: main.vatTreatment,
                vatNoteLine: main.vatNoteLine,
                termsPresetId: main.termsPresetId,
                globalMarginPct: main.globalMarginPct,
                stampMode: main.stampMode,
                createdById: by.id,
              },
              select: { id: true },
            })
          ).id
        }
      )
      return created
    }, TX_OPTIONS))
  // The S17 engine prices only those lines, at the same margins it would give them on the main quotation.
  await priceQuotation(i.enquiryId, by, {
    target: { quotationId: id, lineIds: ready.map((l) => l.id) },
  })
  return { quotationId: id, href: `/enquiries/${ref}/quotation` }
}

/** The actions' entry points: the line or enquiry must belong to the enquiry in the URL. */
export async function extendLineOn(by: { id: string }, enquiryRef: string, lineId: string) {
  const line = await opsDb.enquiryLine.findFirst({
    where: { id: lineId, enquiry: { ref: enquiryRef } },
    select: { id: true },
  })
  if (!line) throw new SafeError('That line is not on this enquiry.')
  return extendLine(by, lineId)
}

export async function draftFollowUpOn(
  by: { id: string },
  enquiryRef: string,
  as: 'supplementary' | 'revision'
) {
  const e = await opsDb.enquiry.findUnique({ where: { ref: enquiryRef }, select: { id: true } })
  if (!e) throw new SafeError('That enquiry was not found.')
  return draftFollowUp(by, { enquiryId: e.id, as })
}
