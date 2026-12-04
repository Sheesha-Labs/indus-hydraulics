import 'server-only'
import {
  DEFAULT_COUNTRY_WEEKENDS,
  buildFollowUpEmail,
  chaserSlot,
  dateKey,
  lineCountWords,
  linesTable,
  localTimeLabel,
  longDate,
  movedReplyByForOoo,
  planNextChase,
  replyByPassed,
  rulesWithDefaults,
  salutation,
  tzForCountry,
  wallTime,
  type ChasePlan,
  type ChaserRules,
  type HolidayRow,
  type RecipientStatus,
  type RfqMessageRow,
  type RfqMessagesPreview,
  type SendTimingRules,
  type WeekendTable,
  sourceKeys,
} from '@indus/ops-core'
import { opsDb, type Prisma } from '@indus/ops-db'
import { SafeError } from '../../lib/safe-message'
import { TX_OPTIONS } from '../../lib/tx-options'
import { setActor, writeTracked } from '../assistant/write-tracked'
import type { ModelCall } from '../identity/check'
import { registerGateCheck } from '../mail-send/hooks'
import { holidaysFor } from '../mail-send/slot'
import { getSettings } from '../settings/get'
import { followUpRows, writeFollowUpDrafts } from './followups'
import { transitionRecipient } from './recipient-transition'
import { rfqEmailLines } from './rfq-lines'

/**
 * The chaser engine (S14-T01, ADR-10, board 99 rule, board 138). Runs from ops.chase.schedule (09:00 Dubai on
 * working days, and when a recipient changes):
 *
 *   planChasers      every sent recipient: an out-of-office that has ended → Sent; reply-by passed → No reply; the
 *                    next chaser planned (one rfq_chaser row per (recipient, n), dueAt = its send slot), or the
 *                    escalation after the last; nextChaseAt kept for the RFQs tab
 *   draftChasers     the emails of one (rfq, n): template supplier_chaser (1), _2, _3, in each supplier's thread,
 *                    identifier-checked, under the key chaser:<rfqId>:<n>
 *   chaserPreview    the card's preview (who, when in their zone, the sample email)
 *   applyOutOfOffice an auto-reply in an RFQ thread: the recipient → Auto-reply, reply-by moved past the return,
 *                    a stand-in on the supplier's own domain proposed as a CC
 *
 * The timing is the chase_suppliers Autopilot rules; the wording the signed-off templates. Nothing here sends.
 */
export const CHASER_TEMPLATE = [
  'supplier_chaser',
  'supplier_chaser_2',
  'supplier_chaser_3',
] as const

export interface ChaserContext {
  rules: ChaserRules
  timing: SendTimingRules
  weekends: WeekendTable
  holidays: HolidayRow[]
  /** S32-T07: a tender's chasers by its plan (settings tenders.chaserOffsetsWorkingDays). */
  tenderOffsets?: readonly number[]
}

export async function chaserRules(): Promise<ChaserRules> {
  const row = await opsDb.autopilotSetting.findUnique({
    where: { actionKey: 'chase_suppliers' },
    select: { rules: true },
  })
  const r = rulesWithDefaults('chase_suppliers', row?.rules ?? {}) as unknown as ChaserRules
  return {
    firstAfterWorkingDays: r.firstAfterWorkingDays,
    everyWorkingDays: r.everyWorkingDays,
    max: r.max,
    skipOutOfOffice: r.skipOutOfOffice,
    noFridayAfter: r.noFridayAfter,
  }
}

export async function chaserContext(
  countries: readonly string[],
  now: Date
): Promise<ChaserContext> {
  const [rules, [timing, weekends], holidays, tenders] = await Promise.all([
    chaserRules(),
    getSettings(['send.timing', 'calendar.country_weekends'] as const),
    holidaysFor([...new Set(['AE', ...countries])], now),
    getSettings(['tenders'] as const)
      .then(([t]) => t.chaserOffsetsWorkingDays)
      .catch(() => [-1, 0]),
  ])
  return {
    rules,
    timing,
    weekends: weekends ?? DEFAULT_COUNTRY_WEEKENDS,
    holidays,
    tenderOffsets: tenders,
  }
}

const CHASE_STATUSES = [
  'sent',
  'opened',
  'auto_reply',
  'no_reply',
  'partial_quote',
  'replied_question',
] as const

const recipientSelect = {
  id: true,
  rfqId: true,
  status: true,
  replyBy: true,
  promisedBy: true,
  chasersSent: true,
  lastChasedAt: true,
  escalatedAt: true,
  outOfOfficeUntil: true,
  supplierTimezone: true,
  supplier: { select: { country: true } },
  contact: { select: { outOfOfficeUntil: true } },
  chasers: { select: { n: true, status: true } },
  rfq: { select: { enquiry: { select: { isTender: true } } } },
} satisfies Prisma.SupplierRfqRecipientSelect

type RecipientRow = Prisma.SupplierRfqRecipientGetPayload<{ select: typeof recipientSelect }>

const day = (d: Date | null | undefined) => (d ? d.toISOString().slice(0, 10) : null)

function zoneOf(r: Pick<RecipientRow, 'supplierTimezone' | 'supplier'>) {
  const country = r.supplier.country?.toUpperCase() ?? 'AE'
  return { country, tz: r.supplierTimezone ?? tzForCountry(country) }
}

function oooOf(r: Pick<RecipientRow, 'outOfOfficeUntil' | 'contact'>): string | null {
  return day(r.outOfOfficeUntil) ?? day(r.contact?.outOfOfficeUntil)
}

export function planFor(r: RecipientRow, ctx: ChaserContext, now: Date): ChasePlan {
  const z = zoneOf(r)
  return planNextChase({
    recipient: {
      status: r.status as RecipientStatus,
      replyBy: day(r.replyBy),
      promisedBy: day(r.promisedBy),
      chasersSent: r.chasersSent,
      lastChasedAt: r.lastChasedAt,
      outOfOfficeUntil: oooOf(r),
      escalated: !!r.escalatedAt,
      country: z.country,
      tz: z.tz,
    },
    rules: ctx.rules,
    now,
    holidays: ctx.holidays,
    weekends: ctx.weekends,
    tenderOffsets: r.rfq?.enquiry.isTender ? (ctx.tenderOffsets ?? null) : null,
  })
}

export function slotFor(r: RecipientRow, dueDate: string, ctx: ChaserContext, now: Date) {
  const z = zoneOf(r)
  return chaserSlot({
    dueDate,
    now,
    recipient: { ...z, outOfOfficeUntil: oooOf(r) },
    rules: ctx.rules,
    timing: ctx.timing,
    holidays: ctx.holidays,
    weekends: ctx.weekends,
  })
}

export interface ChasePlanResult {
  /** (rfq, n) groups with a chaser due: one card each. */
  groups: Array<{ rfqId: string; n: number; recipientIds: string[] }>
  escalations: string[]
  movedToNoReply: number
  backFromLeave: number
}

/**
 * Plan every sent recipient (or those of one RFQ). Status moves go through transitionRecipient; the planned
 * chaser rows are upserted. A chaser already proposed, scheduled or sent is never planned again.
 */
export async function planChasers(
  now = new Date(),
  opts: { rfqId?: string } = {}
): Promise<ChasePlanResult> {
  const rows = await opsDb.supplierRfqRecipient.findMany({
    where: {
      removedAt: null,
      status: { in: [...CHASE_STATUSES] },
      rfq: { status: 'sent', ...(opts.rfqId ? { id: opts.rfqId } : {}) },
    },
    select: recipientSelect,
    orderBy: { createdAt: 'asc' },
    take: 500,
  })
  const ctx = await chaserContext(
    rows.map((r) => r.supplier.country?.toUpperCase() ?? 'AE'),
    now
  )
  const out: ChasePlanResult = { groups: [], escalations: [], movedToNoReply: 0, backFromLeave: 0 }
  const groups = new Map<string, { rfqId: string; n: number; recipientIds: string[] }>()

  for (const r0 of rows) {
    let r = r0
    const z = zoneOf(r)
    const ooo = oooOf(r)
    const today = dateKey(wallTime(now, z.tz))
    // 1 Out of office over → Sent (chasers resume from the return).
    if (r.status === 'auto_reply' && (!ooo || ooo < today)) {
      await opsDb.$transaction(async (tx) => {
        await setActor(tx, { kind: 'system' })
        await transitionRecipient(tx, r.id, 'sent', { actor: { kind: 'system' } })
      }, TX_OPTIONS)
      r = { ...r, status: 'sent' }
      out.backFromLeave += 1
    }
    // 2 Reply-by passed with no reply → No reply.
    if (
      (r.status === 'sent' || r.status === 'opened') &&
      replyByPassed(day(r.replyBy), now, z.tz)
    ) {
      await opsDb.$transaction(async (tx) => {
        await setActor(tx, { kind: 'system' })
        await transitionRecipient(tx, r.id, 'no_reply', {
          ctx: { replyByPassed: true },
          actor: { kind: 'system' },
        })
      }, TX_OPTIONS)
      r = { ...r, status: 'no_reply' }
      out.movedToNoReply += 1
    }

    // 3 The next chaser, or the escalation.
    const plan = planFor(r, ctx, now)
    let nextChaseAt: Date | null = null
    if (plan.kind === 'chase') {
      const taken = r.chasers.find((c) => c.n === plan.n)
      const slot = slotFor(r, plan.dueDate, ctx, now)
      if (!taken || taken.status === 'planned') {
        // Shown on the RFQs tab and fired by the rfq.reply_by clock; none once its card exists.
        nextChaseAt = slot.at
        await opsDb.rfqChaser.upsert({
          where: { recipientId_n: { recipientId: r.id, n: plan.n } },
          create: { rfqId: r.rfqId, recipientId: r.id, n: plan.n, dueAt: slot.at },
          update: { dueAt: slot.at },
        })
        const key = `${r.rfqId}:${plan.n}`
        const g = groups.get(key) ?? { rfqId: r.rfqId, n: plan.n, recipientIds: [] }
        g.recipientIds.push(r.id)
        groups.set(key, g)
      }
    } else if (plan.kind === 'wait' && plan.until) {
      nextChaseAt = slotFor(r, plan.until, ctx, now).at
    } else if (plan.kind === 'escalate') {
      out.escalations.push(r.id)
    }
    await opsDb.supplierRfqRecipient.updateMany({
      where: { id: r.id },
      data: { nextChaseAt },
    })
  }
  out.groups = [...groups.values()]
  return out
}

/** The purchase mailbox owner's first name, for the S07 chaser template's "{sender_name}". */
async function senderName(): Promise<string> {
  const m = await opsDb.mailbox.findFirst({
    where: { role: 'supplier', status: 'live' },
    orderBy: { createdAt: 'asc' },
    select: { owner: { select: { name: true } } },
  })
  return m?.owner?.name ?? 'Indus Hydraulic Power Trading LLC'
}

export const chaserKey = (rfqId: string, n: number) => `chaser:${rfqId}:${n}`

/** Write (or rewrite) the drafts of chaser n for these recipients of one RFQ. */
export async function draftChasers(
  rfqId: string,
  n: number,
  recipientIds: readonly string[],
  deps: { now?: Date; model?: ModelCall } = {}
): Promise<Array<{ recipientId: string; outboundId: string | null; passed: boolean }>> {
  if (n < 1 || n > 3) throw new SafeError('A chaser is 1, 2 or 3.')
  const now = deps.now ?? new Date()
  const [rfq, template, lines, sender] = await Promise.all([
    opsDb.supplierRfq.findUniqueOrThrow({
      where: { id: rfqId },
      select: {
        ref: true,
        replyBy: true,
        tradeGroup: { select: { name: true } },
        recipients: {
          where: { id: { in: [...recipientIds] } },
          select: {
            id: true,
            sentAt: true,
            replyBy: true,
            proposedCcContactId: true,
            contact: { select: { salutation: true, firstName: true, name: true } },
          },
        },
      },
    }),
    opsDb.emailTemplate.findUnique({ where: { key: CHASER_TEMPLATE[n - 1]! } }),
    rfqEmailLines(rfqId),
    senderName(),
  ])
  if (!template)
    throw new SafeError(`The chaser ${n} wording is missing; add it in Settings › Templates.`)
  const ccIds = rfq.recipients.map((r) => r.proposedCcContactId).filter((x): x is string => !!x)
  const ccRows = ccIds.length
    ? await opsDb.contact.findMany({
        where: { id: { in: ccIds } },
        select: { id: true, email: true },
      })
    : []
  const group = (rfq.tradeGroup?.name ?? 'the items').toLowerCase()
  const items = []
  for (const r of rfq.recipients) {
    const headersSubject = await opsDb.outboundEmail.findFirst({
      where: {
        subjectType: 'supplier_rfq_recipient',
        subjectId: r.id,
        kind: 'supplier_rfq',
        status: 'sent',
      },
      select: { subject: true },
    })
    const replyBy = day(r.replyBy ?? rfq.replyBy)
    const email = buildFollowUpEmail({
      subjectTemplate: template.subjectTemplate,
      bodyTemplate: template.bodyTemplate,
      originalSubject: headersSubject?.subject ?? null,
      values: {
        salutation: salutation(r.contact),
        supplier_contact: (
          r.contact?.salutation ||
          r.contact?.firstName ||
          r.contact?.name ||
          'Sir or Madam'
        )
          .replace(/^dear\s+/i, '')
          .replace(/,$/, ''),
        rfq_ref: rfq.ref,
        reply_by: replyBy ? longDate(replyBy) : 'the reply-by date',
        sender_name: sender,
        sent_date: r.sentAt ? longDate(r.sentAt.toISOString()) : longDate(now.toISOString()),
        group_name: group,
        line_count: lineCountWords(lines.length),
        price_line:
          lines.length === 1
            ? 'A price would help.'
            : lines.length === 2
              ? 'A price for either line would help.'
              : 'A price for any of the lines would help.',
      },
      tables: { lines_table: linesTable(lines) },
    })
    if (email.missing.length)
      throw new SafeError(`The chaser ${n} wording is missing ${email.missing.join(', ')}.`)
    const cc = ccRows.find((c) => c.id === r.proposedCcContactId)?.email
    items.push({
      recipientId: r.id,
      subject: email.subject,
      bodyText: email.bodyText,
      bodyHtml: email.bodyHtml,
      ...(cc ? { cc: [cc] } : {}),
    })
  }
  const drafts = await writeFollowUpDrafts({
    kind: 'supplier_chaser',
    key: chaserKey(rfqId, n),
    items,
    actor: { kind: 'assistant' },
    now,
    ...(deps.model ? { model: deps.model } : {}),
  })
  for (const d of drafts)
    if (d.outboundId)
      await opsDb.rfqChaser.updateMany({
        where: { recipientId: d.recipientId, n, status: { in: ['planned', 'proposed'] } },
        data: { outboundId: d.outboundId },
      })
  return drafts
}

/** The card's preview for chaser n of one RFQ: the live drafts, each supplier's send time and the sample email. */
export async function chaserPreview(
  rfqId: string,
  n: number,
  now = new Date()
): Promise<RfqMessagesPreview> {
  const rfq = await opsDb.supplierRfq.findUniqueOrThrow({
    where: { id: rfqId },
    select: {
      id: true,
      ref: true,
      enquiry: { select: { id: true, ref: true } },
      tradeGroup: { select: { name: true } },
      chasers: {
        where: { n, status: { in: ['planned', 'proposed', 'scheduled'] } },
        select: { recipientId: true, outboundId: true },
      },
    },
  })
  const recipients = await opsDb.supplierRfqRecipient.findMany({
    where: { id: { in: rfq.chasers.map((c) => c.recipientId) } },
    select: {
      ...recipientSelect,
      threadId: true,
      supplier: { select: { id: true, name: true, country: true } },
    },
  })
  const drafts = await followUpRows(
    rfq.chasers.map((c) => c.outboundId).filter((x): x is string => !!x)
  )
  const ctx = await chaserContext(
    recipients.map((r) => r.supplier.country?.toUpperCase() ?? 'AE'),
    now
  )
  const undo = (await getSettings(['undo'] as const))[0].sendWindowMinutes
  const rows: RfqMessageRow[] = recipients.map((r) => {
    const d = drafts.find((x) => x.recipientId === r.id) ?? null
    const plan = planFor(r, ctx, now)
    const due = plan.kind === 'chase' ? plan.dueDate : dateKey(wallTime(now, zoneOf(r).tz))
    const slot = slotFor(r, due, ctx, new Date(now.getTime() + undo * 60_000))
    const ooo = oooOf(r)
    return {
      recipientId: r.id,
      outboundId: d?.outboundId ?? null,
      supplierId: r.supplier.id,
      supplier: r.supplier.name,
      to: d?.to ?? '',
      sendLabel: localTimeLabel(slot.at, zoneOf(r).tz),
      passed: d?.passed ?? false,
      reason: d
        ? d.passed
          ? null
          : 'The identifier check has not passed for this exact email'
        : 'No draft yet',
      note: `Chaser ${n} of ${ctx.rules.max}${r.status === 'partial_quote' ? ' · partial quote' : ''}`,
      deferredUntil: ooo,
      threadId: r.threadId,
    }
  })
  const first = drafts[0]
  return {
    variant: 'chase',
    rfqId: rfq.id,
    rfqRef: rfq.ref,
    enquiryId: rfq.enquiry.id,
    enquiryRef: rfq.enquiry.ref,
    groupName: rfq.tradeGroup?.name ?? null,
    n,
    rows,
    sample: first
      ? {
          from: first.mailbox ?? '',
          to: first.to,
          cc: first.cc,
          subject: first.subject,
          body: first.bodyText,
        }
      : null,
    undoMinutes: undo,
    allPassed: rows.length > 0 && rows.every((r) => r.passed),
    cause: null,
    untouched: [],
    effect: [],
    answer: null,
    escalation: null,
  }
}

/**
 * An auto-reply from a supplier's contact (ops/contact.out_of_office): every open recipient on that contact moves
 * to Auto-reply with the absence recorded, the reply-by moved past the return (an activity row says from and to),
 * and a stand-in on the supplier's own domain proposed as a CC on the next message (never sent to by itself).
 */
export async function applyOutOfOffice(input: {
  contactId: string
  until: string
  messageId: string | null
  now?: Date
}): Promise<{ moved: number }> {
  const now = input.now ?? new Date()
  const recipients = await opsDb.supplierRfqRecipient.findMany({
    where: {
      contactId: input.contactId,
      removedAt: null,
      status: { in: ['sent', 'opened', 'no_reply', 'auto_reply'] },
      rfq: { status: 'sent' },
    },
    select: {
      id: true,
      status: true,
      replyBy: true,
      rfq: { select: { enquiryId: true } },
      supplier: { select: { id: true, country: true, domains: true, website: true } },
    },
  })
  if (!recipients.length) return { moved: 0 }
  const msg = input.messageId
    ? await opsDb.mailMessage.findUnique({
        where: { id: input.messageId },
        select: { flags: true },
      })
    : null
  const alternate = ((
    msg?.flags as { ooo?: { alternate?: { name: string; email: string } | null } } | null
  )?.ooo?.alternate ?? null) as { name: string; email: string } | null
  const ctx = await chaserContext(
    recipients.map((r) => r.supplier.country?.toUpperCase() ?? 'AE'),
    now
  )
  let moved = 0
  for (const r of recipients) {
    const country = r.supplier.country?.toUpperCase() ?? 'AE'
    const before = day(r.replyBy)
    const after = before
      ? movedReplyByForOoo(before, input.until, country, ctx.holidays, ctx.weekends)
      : null
    const ownDomains = [
      ...r.supplier.domains,
      ...(r.supplier.website
        ? [
            r.supplier.website
              .replace(/^https?:\/\//, '')
              .replace(/^www\./, '')
              .split('/')[0]!,
          ]
        : []),
    ].map((d) => d.toLowerCase())
    const altDomain = alternate?.email.split('@')[1]?.toLowerCase() ?? null
    const ccId =
      alternate &&
      altDomain &&
      ownDomains.some((d) => altDomain === d || altDomain.endsWith(`.${d}`))
        ? await standInContact(r.supplier.id, alternate)
        : null
    await opsDb.$transaction(async (tx) => {
      await setActor(tx, { kind: 'assistant' })
      if (r.status !== 'auto_reply' && r.status !== 'no_reply')
        await transitionRecipient(tx, r.id, 'auto_reply', { actor: { kind: 'assistant' } })
      await writeTracked(
        tx,
        {
          actor: { kind: 'assistant' },
          enquiryId: r.rfq.enquiryId,
          subjectType: 'supplier_rfq_recipient',
          subjectId: r.id,
          changes: [
            { field: 'outOfOfficeUntil', before: null, after: input.until, kind: 'contact' },
            ...(before && after && after !== before
              ? [{ field: 'replyBy', before, after, kind: 'terms' as const }]
              : []),
          ],
          note:
            before && after && after !== before
              ? `Reply-by moved from ${longDate(before)} to ${longDate(after)}; chasers wait`
              : 'Out of office; chasers wait',
        },
        (t) =>
          t.supplierRfqRecipient.update({
            where: { id: r.id },
            data: {
              outOfOfficeUntil: new Date(`${input.until}T00:00:00Z`),
              ...(after ? { replyBy: new Date(`${after}T00:00:00Z`) } : {}),
              ...(ccId ? { proposedCcContactId: ccId } : {}),
            },
          })
      )
    }, TX_OPTIONS)
    moved += 1
  }
  return { moved }
}

/** The stand-in named in an auto-reply, as a contact of the supplier (from the email signature, not verified). */
async function standInContact(
  companyId: string,
  alt: { name: string; email: string }
): Promise<string> {
  const email = alt.email.trim().toLowerCase()
  const found = await opsDb.contact.findFirst({
    where: { companyId, email: { equals: email, mode: 'insensitive' } },
    select: { id: true },
  })
  if (found) return found.id
  const c = await opsDb.contact.create({
    data: { companyId, name: alt.name, email, sourceKind: 'email_signature' },
    select: { id: true },
  })
  return c.id
}

/** "Next chaser Mon 09:00 Osaka = 04:00 Dubai" for one recipient (RFQs tab, board 138). */
export function nextChaserLabel(at: Date | null, tz: string): string | null {
  return at ? localTimeLabel(at, tz) : null
}

/**
 * Chaser rows follow their card (bookkeeping, not business data: the recipient's own status and counts change
 * through transitionRecipient and writeTracked). Called inside the caller's transaction.
 */
export async function setChaserStatus(
  tx: Prisma.TransactionClient,
  where: Prisma.RfqChaserWhereInput,
  data: {
    status: 'proposed' | 'scheduled' | 'sent' | 'cancelled'
    actionId?: string
    outboundId?: string
    skipReason?: string
    dueAt?: Date
  }
): Promise<number> {
  const r = await tx.rfqChaser.updateMany({ where, data })
  return r.count
}

/** The Owner's task on Today (an escalation's "decide", a call, a write-to-the-other-contact), tracked. */
export async function createChaseTask(
  tx: Prisma.TransactionClient,
  t: {
    title: string
    kind: 'follow_up' | 'call'
    ownerId: string | null
    enquiryId: string
    recipientId: string
    actionId: string
    dueAt: Date
  }
): Promise<string> {
  // S30-T05: the phone chase is a generated task (one per recipient, `chase:<recipientId>:call`), so a decision
  // replayed never makes a second call task; it is a person's choice, so tasks.auto does not gate it.
  const sourceKey = t.kind === 'call' ? sourceKeys.chase(t.recipientId, 'call') : null
  if (sourceKey) {
    const existing = await tx.task.findFirst({ where: { sourceKey }, select: { id: true } })
    if (existing) return existing.id
  }
  let id = ''
  await writeTracked(
    tx,
    {
      actor: { kind: 'assistant' },
      actionId: t.actionId,
      enquiryId: t.enquiryId,
      subjectType: 'supplier_rfq_recipient',
      subjectId: t.recipientId,
      changes: [{ field: 'task', before: null, after: t.title, kind: 'decision' }],
    },
    async (x) => {
      id = (
        await x.task.create({
          data: {
            title: t.title,
            kind: sourceKey ? 'chase' : t.kind,
            source: 'assistant',
            ...(sourceKey ? { sourceKey } : {}),
            dueAt: t.dueAt,
            assigneeId: t.ownerId,
            enquiryId: t.enquiryId,
            subjectType: 'supplier_rfq_recipient',
            subjectId: t.recipientId,
            createdByActionId: t.actionId,
          },
          select: { id: true },
        })
      ).id
    }
  )
  return id
}

/** Close the escalation's "decide" task once a choice is made. */
export async function closeChaseTask(tx: Prisma.TransactionClient, taskId: string): Promise<void> {
  await tx.task.updateMany({
    where: { id: taskId, status: 'open' },
    data: { status: 'done', completedAt: new Date() },
  })
}

/**
 * Board 138 batch approve: only chaser cards (chase_suppliers on an RFQ, waiting) may be in the batch. A quotation, an
 * escalation (it has options) or any other card is refused with its ref before anything is decided.
 */
export async function assertChaserCards(actionIds: readonly string[]): Promise<void> {
  const rows = await opsDb.assistantAction.findMany({
    where: { id: { in: [...actionIds] } },
    select: { id: true, ref: true, actionKey: true, subjectType: true, state: true },
  })
  const bad = actionIds.filter((id) => {
    const a = rows.find((r) => r.id === id)
    return (
      !a ||
      a.actionKey !== 'chase_suppliers' ||
      a.subjectType !== 'supplier_rfq' ||
      (a.state !== 'proposed' && a.state !== 'later')
    )
  })
  if (bad.length)
    throw new SafeError(
      `Only waiting chasers can be approved together; ${bad.length === 1 ? 'one card is' : `${bad.length} cards are`} not.`
    )
}

/**
 * The send gate's last word on a follow-up to a supplier (S14): a chaser, an RFQ update or a shared answer to a
 * recipient who was withdrawn, regretted or taken off the RFQ after it was queued stops (nothing is sent). The
 * polite withdrawal note itself is exempt: it goes to a supplier who is, by then, withdrawn.
 */
const FOLLOW_UP_KINDS = new Set(['supplier_chaser', 'supplier_rfq_change', 'client_answer_share'])

export async function recipientOpenCheck(input: {
  outboundId: string
  kind: string
}): Promise<string | null> {
  if (!FOLLOW_UP_KINDS.has(input.kind)) return null
  const row = await opsDb.outboundEmail.findUnique({
    where: { id: input.outboundId },
    select: { subjectType: true, subjectId: true },
  })
  if (row?.subjectType !== 'supplier_rfq_recipient' || !row.subjectId) return null
  const r = await opsDb.supplierRfqRecipient.findUnique({
    where: { id: row.subjectId },
    select: { status: true, removedAt: true },
  })
  if (!r || r.removedAt || r.status === 'withdrawn' || r.status === 'regretted')
    return 'recipient_closed'
  return null
}

/** Called once where the send function loads (inngest/mail/send.ts). */
export function registerRecipientOpenGate(): void {
  registerGateCheck('rfq_recipient_open', (i) => recipientOpenCheck(i))
}
