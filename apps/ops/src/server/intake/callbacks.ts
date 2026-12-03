import 'server-only'
import {
  callbackPromise,
  statusForOutcome,
  transitionCallback,
  type CallbackOutcome,
  type CallbackStatusValue,
  sourceKeys,
  type WeekendTable,
} from '@indus/ops-core'
import { opsDb, type Prisma } from '@indus/ops-db'
import { emitEvent } from '../../inngest/emit'
import { SafeError } from '../../lib/safe-message'
import { TX_OPTIONS } from '../../lib/tx-options'
// Registers every action module, so the requests below find their definitions in any caller.
import '../assistant/actions'
import { requestActionQuietly } from '../assistant/request'
import { writeTracked } from '../assistant/write-tracked'
import { holidaysFor } from '../mail-send/slot'
import { raiseNotification } from '../notify/raise'
import { resolveNotifications, resolveNotificationsWithPrefix } from '../notify/resolve'
import { getSettings } from '../settings/get'
import { createLead } from '../lead/create'
import { upsertGeneratedTask } from '../tasks/generate'
import { createWebsiteEnquiry } from './process'
import { pasteIntakeText } from './upload'
import { notifyKey } from '../notify/resolvers'

/**
 * The call-back queue's services (S19-T04, board 234). The popup promises a call within one working hour; the
 * queue counts it down, ops.callback.alert reminds before it lapses, and a person records the call: a typed note
 * (no voice transcription: the Anthropic API takes no audio, 10-architecture §1.5) and an outcome. A call that
 * became business is converted into a lead or an enquiry (the note is read by #5 like a pasted email).
 *
 * Every status change goes through the ops-core machine (state/callback-state) and is tracked.
 */
export const CALLBACK_CALLED = 'ops/callback.called' as const

type Tx = Prisma.TransactionClient

/** A call was logged (or the call-back closed): cancel ops.callback.alert and resolve its notices. */
async function stopAlerts(id: string, why: string): Promise<void> {
  await emitEvent({ name: CALLBACK_CALLED, id: `callback-called:${id}:${why}`, data: { id } })
  await resolveNotificationsWithPrefix(`${notifyKey('callback', id)}:`)
  await resolveNotifications(notifyKey('callback_requested', id))
  // The generated call task is done once a call is logged or the call-back closed.
  await opsDb.task.updateMany({
    where: { sourceKey: sourceKeys.callback(id), status: 'open' },
    data: { status: 'done', completedAt: new Date() },
  })
}
type Person = { id: string }

/** When a call-back is due and when it is reminded, from desk hours, holidays and the promise settings. */
export async function callbackSchedule(
  receivedAt: Date
): Promise<{ dueAt: Date; alertAt: Date; afterHours: boolean }> {
  const [timing, weekends, callback, intake] = await getSettings([
    'send.timing',
    'calendar.country_weekends',
    'intake.callback',
    'intake',
  ] as const)
  return callbackPromise(receivedAt, {
    promiseMinutes: callback.promiseMinutes,
    alertMinutes: intake.callbackAlertMinutes,
    hours: timing.clientHours,
    holidays: await holidaysFor(['AE'], receivedAt, 30),
    weekends: weekends as WeekendTable,
  })
}

async function load(tx: Tx, id: string) {
  const cb = await tx.callbackRequest.findUnique({
    where: { id },
    select: {
      id: true,
      status: true,
      name: true,
      email: true,
      phoneE164: true,
      callNotes: true,
      noAnswerCount: true,
      companyId: true,
      contactId: true,
      enquiryId: true,
      leadId: true,
      websiteSubmissionId: true,
      receivedAt: true,
      category: true,
    },
  })
  if (!cb) throw new SafeError('That call-back no longer exists.')
  return cb
}

async function move(
  tx: Tx,
  cb: { id: string; status: CallbackStatusValue; enquiryId: string | null },
  to: CallbackStatusValue,
  by: Person,
  data: Prisma.CallbackRequestUncheckedUpdateInput,
  note: string,
  ctx: { leadId?: string | null; enquiryId?: string | null } = {}
) {
  const change = transitionCallback(cb.status, to, ctx)
  await writeTracked(
    tx,
    {
      actor: { kind: 'user', id: by.id },
      enquiryId: ctx.enquiryId ?? cb.enquiryId,
      subjectType: 'callback_request',
      subjectId: cb.id,
      changes: [
        { field: change.field, before: change.before, after: change.after, kind: 'status' },
      ],
      note,
    },
    (t) => t.callbackRequest.update({ where: { id: cb.id }, data: { ...data, status: to } })
  )
}

/** "Call": the tel: link was followed. */
export async function markCalling(id: string, by: Person): Promise<void> {
  await opsDb.$transaction(async (tx) => {
    const cb = await load(tx, id)
    if (cb.status === 'calling') return
    await move(tx, cb, 'calling', by, {}, 'Calling')
  }, TX_OPTIONS)
}

export interface OutcomeInput {
  id: string
  outcome: CallbackOutcome
  note: string
}

/**
 * The call's outcome. Spoke → called (the "After the call" card is requested when there is a note); no answer →
 * no_answer, counted, and the visitor is sent "We tried to call you"; wrong number → closed; spam → spam. Every
 * outcome stops the alerts (ops/callback.called).
 */
export async function logCallOutcome(i: OutcomeInput, by: Person): Promise<{ status: string }> {
  const note = i.note.trim().slice(0, 4_000)
  const to = statusForOutcome(i.outcome)
  const cb = await opsDb.$transaction(async (tx) => {
    const cb = await load(tx, i.id)
    await move(
      tx,
      cb,
      to,
      by,
      {
        outcome: i.outcome,
        calledAt: new Date(),
        calledById: by.id,
        ...(note ? { callNotes: cb.callNotes ? `${cb.callNotes}\n\n${note}` : note } : {}),
        ...(i.outcome === 'no_answer' ? { noAnswerCount: { increment: 1 } } : {}),
      },
      i.outcome === 'spoke'
        ? 'Called: spoke'
        : i.outcome === 'no_answer'
          ? 'Called: no answer'
          : i.outcome === 'wrong_number'
            ? 'Called: wrong number'
            : 'Called: spam'
    )
    return { ...cb, noAnswerCount: cb.noAnswerCount + (i.outcome === 'no_answer' ? 1 : 0) }
  }, TX_OPTIONS)

  await stopAlerts(cb.id, String(Date.now()))
  const base = {
    subjectType: 'callback_request' as const,
    subjectId: cb.id,
    ...(cb.enquiryId ? { enquiryId: cb.enquiryId } : {}),
    trigger: 'callback.outcome',
    origin: 'live' as const,
    requestedById: by.id,
  }
  if (i.outcome === 'spoke' && note)
    await requestActionQuietly({
      ...base,
      actionKey: 'log_call_follow_up',
      sourceVersion: `${cb.id}:${note.length}:${Date.now()}`,
    })
  if (i.outcome === 'no_answer' && cb.websiteSubmissionId)
    await requestActionQuietly({
      ...base,
      actionKey: 'ack_website',
      sourceVersion: `missed:${cb.websiteSubmissionId}:${cb.noAnswerCount}`,
    })
  return { status: to }
}

/** A lead from the call (board 22's source Call-back). */
export async function convertToLead(
  i: { id: string; interest: string },
  by: Person,
  db: { $transaction: typeof opsDb.$transaction } = opsDb
): Promise<{ leadId: string; ref: string }> {
  return db.$transaction(async (tx) => {
    const cb = await load(tx, i.id)
    const company = cb.companyId
      ? await tx.company.findUnique({ where: { id: cb.companyId }, select: { name: true } })
      : null
    const lead = await createLead(
      tx,
      {
        name: cb.name,
        companyId: cb.companyId,
        companyName: company?.name ?? null,
        contactId: cb.contactId,
        email: cb.email,
        phone: cb.phoneE164,
        source: 'callback',
        title: i.interest.slice(0, 120) || cb.category || 'Call-back',
        interest: i.interest.slice(0, 500) || null,
        notes: cb.callNotes,
        ownerId: by.id,
      },
      by
    )
    await move(tx, cb, 'converted_lead', by, { leadId: lead.id }, `Became ${lead.ref}`, {
      leadId: lead.id,
    })
    return { leadId: lead.id, ref: lead.ref }
  }, TX_OPTIONS)
}

/**
 * An enquiry from the call: received via callback, the client and contact from the request; the call note
 * becomes a website-style intake batch so #5 reads the lines out of it.
 */
export async function convertToEnquiry(
  i: { id: string },
  by: Person
): Promise<{ enquiryId: string; ref: string }> {
  const out = await opsDb.$transaction(async (tx) => {
    const cb = await load(tx, i.id)
    if (cb.enquiryId) {
      const e = await tx.enquiry.findUniqueOrThrow({
        where: { id: cb.enquiryId },
        select: { ref: true },
      })
      await move(tx, cb, 'converted_enquiry', by, {}, `Opened ${e.ref}`, {
        enquiryId: cb.enquiryId,
      })
      return { enquiryId: cb.enquiryId, ref: e.ref, batchId: null, note: null as string | null }
    }
    const e = await createWebsiteEnquiry(tx, {
      clientId: cb.companyId,
      contactId: cb.contactId,
      title: cb.callNotes?.split('\n')[0]?.slice(0, 120) || `Call-back from ${cb.name}`,
      receivedAt: cb.receivedAt,
      via: 'callback',
      now: new Date(),
      note: 'from a call-back',
    })
    const batch = cb.callNotes
      ? await tx.intakeBatch.create({
          data: {
            source: 'website',
            clientCompanyId: cb.companyId,
            contactId: cb.contactId,
            enquiryId: e.id,
            createdById: by.id,
          },
          select: { id: true },
        })
      : null
    await move(tx, cb, 'converted_enquiry', by, { enquiryId: e.id }, `Became ${e.ref}`, {
      enquiryId: e.id,
    })
    return { enquiryId: e.id, ref: e.ref, batchId: batch?.id ?? null, note: cb.callNotes }
  }, TX_OPTIONS)
  if (out.batchId && out.note)
    await pasteIntakeText({
      batchId: out.batchId,
      text: out.note,
      userId: by.id,
      filename: 'Call note',
    })
  await emitEvent({
    name: 'ops/enquiry.created',
    id: `enquiry-created:${out.enquiryId}`,
    data: { enquiryId: out.enquiryId, ref: out.ref, actionId: null },
  })
  return { enquiryId: out.enquiryId, ref: out.ref }
}

export async function closeCallback(id: string, by: Person): Promise<void> {
  await opsDb.$transaction(async (tx) => {
    const cb = await load(tx, id)
    await move(tx, cb, 'closed', by, {}, 'Closed')
  }, TX_OPTIONS)
  await stopAlerts(id, 'closed')
}

export async function markCallbackSpam(id: string, by: Person): Promise<void> {
  await opsDb.$transaction(async (tx) => {
    const cb = await load(tx, id)
    await move(tx, cb, 'spam', by, { outcome: 'spam' }, 'Marked spam')
  }, TX_OPTIONS)
  await stopAlerts(id, 'spam')
}

const OPEN_FOR_ALERT = ['new', 'calling', 'no_answer'] as const

/** What ops.callback.alert sleeps until (plain data, it crosses a step). */
export async function alertPlan(
  id: string
): Promise<{ alertAt: string; dueAt: string; open: boolean } | null> {
  const cb = await opsDb.callbackRequest.findUnique({
    where: { id },
    select: { alertAt: true, dueAt: true, status: true },
  })
  if (!cb) return null
  return {
    alertAt: (cb.alertAt ?? cb.dueAt).toISOString(),
    dueAt: cb.dueAt.toISOString(),
    open: (OPEN_FOR_ALERT as readonly string[]).includes(cb.status),
  }
}

const DUE_TIME = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Dubai',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
})

/**
 * S30-T03: a new call-back tells the Owner at once ("Call-back requested", urgent, one action: Call). The dispatcher
 * pushes or emails it by the Owner's board 181 settings; nothing is sent from here.
 */
export async function announceCallback(id: string): Promise<{ raised: boolean }> {
  const cb = await opsDb.callbackRequest.findUnique({
    where: { id },
    select: { status: true, name: true, phoneE164: true, dueAt: true, enquiryId: true },
  })
  if (!cb || !(OPEN_FOR_ALERT as readonly string[]).includes(cb.status)) return { raised: false }
  await raiseNotification({
    event: 'callback_requested',
    severity: 'urgent',
    urgent: true,
    actionLabel: 'Call',
    title: `Call-back requested · ${cb.name} · ${cb.phoneE164}`,
    body: `Promised by ${DUE_TIME.format(cb.dueAt)} (Gulf time).`,
    dedupeKey: notifyKey('callback_requested', id),
    actionUrl: `/callbacks?item=${id}`,
    subjectType: 'callback_request',
    subjectId: id,
    ...(cb.enquiryId ? { enquiryId: cb.enquiryId } : {}),
  })
  // S30-T05: the call on the Owner's calendar at the promised time (callback:<id>, gated by tasks.auto).
  const owner = await opsDb.user.findFirst({
    where: { role: 'owner', status: 'active' },
    select: { id: true },
  })
  await opsDb.$transaction((tx) =>
    upsertGeneratedTask(tx, {
      sourceKey: sourceKeys.callback(id),
      title: `Call back ${cb.name} · ${cb.phoneE164}`,
      kind: 'call',
      dueAt: cb.dueAt,
      durationMinutes: 15,
      assigneeId: owner?.id ?? null,
      enquiryId: cb.enquiryId,
      subjectType: 'callback_request',
      subjectId: id,
    })
  )
  return { raised: true }
}

/**
 * The reminder (15 minutes before the promise: "Call-back due in 15 min") and the overdue notice at the promise,
 * to the Owner (dedupe key `callback:<id>:soon|overdue`). S30-T03: delivered like every notification, by the
 * dispatcher (push, email, quiet hours); the S19 direct email is gone. Nothing when the call-back is no longer
 * open (a call was logged meanwhile).
 */
export async function remindCallback(
  id: string,
  stage: 'soon' | 'overdue',
  now = new Date()
): Promise<{ raised: boolean }> {
  const cb = await opsDb.callbackRequest.findUnique({
    where: { id },
    select: { status: true, name: true, phoneE164: true, dueAt: true, enquiryId: true },
  })
  if (!cb || !(OPEN_FOR_ALERT as readonly string[]).includes(cb.status)) return { raised: false }
  const minutes = Math.max(0, Math.round((cb.dueAt.getTime() - now.getTime()) / 60_000))
  const title =
    stage === 'soon'
      ? `Call-back due in ${minutes} min · ${cb.name} · ${cb.phoneE164}`
      : `Call-back overdue · ${cb.name} · ${cb.phoneE164}`
  await raiseNotification({
    event: 'callback_overdue',
    severity: stage === 'soon' ? 'warning' : 'urgent',
    urgent: stage === 'overdue',
    actionLabel: 'Call',
    title,
    body: `Promised by ${DUE_TIME.format(cb.dueAt)} (Gulf time).`,
    dedupeKey: `${notifyKey('callback', id)}:${stage}`,
    actionUrl: `/callbacks?item=${id}`,
    subjectType: 'callback_request',
    subjectId: id,
    ...(cb.enquiryId ? { enquiryId: cb.enquiryId } : {}),
  })
  await opsDb.callbackRequest.update({ where: { id }, data: { lastAlertAt: now } })
  return { raised: true }
}
