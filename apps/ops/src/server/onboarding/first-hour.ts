import 'server-only'
import {
  firstHourState,
  walkthroughSteps,
  type FirstHourState,
  type WalkthroughView,
} from '@indus/ops-core'
import { opsDb } from '@indus/ops-db'
import { SafeError } from '../../lib/safe-message'
import { startEmailIntake } from '../intake/email-body'
import { getSetting } from '../settings/get'
import { revalidateSettings } from '../settings/update'

/**
 * The first hour (S35-T01, board 224): the checklist from real state, the walk-through's progress, the history
 * import's percentage, and up to three emails from the Owner's own history to try. One CTE read for the state;
 * candidates and the walk-through detail in a second.
 */
export interface FirstHourView {
  state: FirstHourState
  import: { percent: number; clients: number; suppliers: number } | null
  walkthrough:
    | (WalkthroughView & { enquiryRef: string | null; enquiryId: string | null; messageId: string })
    | null
  candidates: Array<{
    messageId: string
    contact: string
    subject: string
    mailbox: string
    receivedAt: string
  }>
}

interface Raw {
  mailboxes: Array<{ role: string; live: boolean }> | null
  job: { status: string; counters: Record<string, unknown>; startedAt: string | null } | null
  walk: {
    messageId: string
    enquiryId: string | null
    ref: string | null
    sender: string | null
    client: string | null
    clientId: string | null
    lines: number
    attachment: boolean
    groups: Array<{ name: string; suppliers: string[] }> | null
    rfqApproved: boolean
  } | null
  real_rfq_sent: boolean
  real_enquiries: boolean
}

export async function getFirstHourView(now = new Date()): Promise<FirstHourView> {
  const dismissed = (await getSetting('onboarding.first_hour_dismissed')).dismissed
  const [r] = await opsDb.$queryRaw<Raw[]>`
    WITH w AS (
      SELECT wt.*, e.ref, e."clientId" FROM ops.walkthrough wt LEFT JOIN ops.enquiry e ON e.id = wt."enquiryId"
       WHERE wt."archivedAt" IS NULL ORDER BY wt."createdAt" DESC LIMIT 1
    )
    SELECT
      (SELECT json_agg(json_build_object('role', m.role, 'live', m.status = 'live')) FROM ops.mailbox m
        WHERE m.role IN ('client', 'supplier') AND m.status <> 'disconnected') AS mailboxes,
      (SELECT json_build_object('status', j.status, 'counters', j.counters, 'startedAt', j."startedAt")
         FROM ops.import_job j WHERE j."parentJobId" IS NULL ORDER BY j."createdAt" DESC LIMIT 1) AS job,
      (SELECT json_build_object(
          'messageId', w."messageId", 'enquiryId', w."enquiryId", 'ref', w.ref,
          'sender', (SELECT coalesce(nullif(m."fromName", ''), m."fromAddress") FROM ops.mail_message m WHERE m.id = w."messageId"),
          'client', (SELECT c.name FROM ops.company c WHERE c.id = w."clientId"),
          'clientId', w."clientId",
          'lines', (SELECT count(*) FROM ops.enquiry_line l WHERE l."enquiryId" = w."enquiryId"),
          'attachment', (SELECT m."hasAttachments" FROM ops.mail_message m WHERE m.id = w."messageId"),
          'groups', (SELECT json_agg(json_build_object('name', g.name,
                        'suppliers', (SELECT coalesce(json_agg(DISTINCT co.name), '[]'::json)
                                        FROM ops.supplier_rfq r JOIN ops.supplier_rfq_recipient rr ON rr."rfqId" = r.id
                                        JOIN ops.company co ON co.id = rr."supplierId"
                                       WHERE r."tradeGroupId" = g.id)))
                       FROM ops.trade_group g WHERE g."enquiryId" = w."enquiryId"),
          'rfqApproved', EXISTS (SELECT 1 FROM ops.outbound_email o WHERE o."enquiryId" = w."enquiryId"
                                   AND o.kind::text = 'supplier_rfq' AND o.status::text IN ('suppressed_dry_run', 'sent', 'scheduled', 'held'))
        ) FROM w) AS walk,
      EXISTS (SELECT 1 FROM ops.outbound_email o JOIN ops.enquiry e ON e.id = o."enquiryId"
               WHERE o.kind::text = 'supplier_rfq' AND o.status = 'sent' AND NOT e."isDryRun") AS real_rfq_sent,
      EXISTS (SELECT 1 FROM ops.enquiry e WHERE NOT e."isDryRun") AS real_enquiries`
  const c = (r?.job?.counters ?? {}) as Record<string, number>
  const percent = typeof c.percent === 'number' ? c.percent : null
  const state = firstHourState({
    mailboxes: r?.mailboxes ?? [],
    importJob: r?.job
      ? { status: r.job.status, done: percent ?? 0, total: 100, startedAt: r.job.startedAt }
      : null,
    walkthroughEnquiry: Boolean(r?.walk?.enquiryId),
    // While a walk-through runs, its own RFQ is the step; otherwise any real RFQ sent counts.
    firstRfqApproved: r?.walk ? Boolean(r.walk.rfqApproved) : Boolean(r?.real_rfq_sent),
    dismissed,
    realEnquiries: Boolean(r?.real_enquiries),
    now,
  })
  const w = r?.walk
  return {
    state,
    import: r?.job
      ? { percent: percent ?? 0, clients: c.clientsFound ?? 0, suppliers: c.suppliersFound ?? 0 }
      : null,
    walkthrough: w
      ? {
          ...walkthroughSteps({
            senderFirstName: w.sender ? (w.sender.trim().split(/[\s@]/)[0] ?? null) : null,
            client: w.client,
            clientMatched: Boolean(w.clientId),
            enquiryRef: w.ref,
            lines: Number(w.lines ?? 0),
            fromAttachment: Boolean(w.attachment),
            groups: w.groups ?? [],
            rfqApproved: w.rfqApproved,
          }),
          enquiryRef: w.ref,
          enquiryId: w.enquiryId,
          messageId: w.messageId,
        }
      : null,
    candidates: await listCandidates(3, w?.messageId ?? null),
  }
}

/** Up to three client enquiries from sales@ in the last 90 days that never got a quotation; the walk-through's
 *  own email first while one runs. */
export async function listCandidates(
  limit = 3,
  picked: string | null = null
): Promise<FirstHourView['candidates']> {
  const rows = await opsDb.$queryRaw<
    Array<{ id: string; contact: string; subject: string | null; mailbox: string; at: Date }>
  >`
    SELECT m.id, coalesce(nullif(m."fromName", ''), m."fromAddress") AS contact, m.subject, mb.address AS mailbox, m."sentAt" AS at
      FROM ops.mail_message m JOIN ops.mailbox mb ON mb.id = m."mailboxId"
     WHERE mb.role = 'client' AND m.direction = 'inbound' AND m.classification = 'client_enquiry'
       AND m."sentAt" > now() - interval '90 days'
       AND NOT EXISTS (SELECT 1 FROM ops.mail_link l JOIN ops.quotation q ON q."enquiryId" = l."enquiryId"
                        WHERE l."messageId" = m.id AND q."sentAt" IS NOT NULL)
     ORDER BY (m.id = ${picked}::uuid) IS TRUE DESC, m."sentAt" DESC LIMIT ${limit}`
  return rows.map((x) => ({
    messageId: x.id,
    contact: x.contact,
    subject: x.subject ?? '(no subject)',
    mailbox: x.mailbox.split('@')[0] ? `${x.mailbox.split('@')[0]}@` : x.mailbox,
    receivedAt: x.at.toISOString(),
  }))
}

/**
 * Start the walk-through on one email (Owner): record it, then open the normal email intake for it — lines are
 * read (#5) and the enquiry is created (#4) as usual, marked as a dry run, so no acknowledgement is proposed and
 * any RFQ it approves is recorded, never sent.
 */
export async function startWalkthrough(
  messageId: string,
  ownerId: string
): Promise<{ batchId: string }> {
  const m = await opsDb.mailMessage.findUnique({
    where: { id: messageId },
    select: { id: true, direction: true },
  })
  if (!m || m.direction !== 'inbound') throw new SafeError('That email is not here any more.')
  const open = await opsDb.walkthrough.findFirst({
    where: { archivedAt: null },
    select: { id: true },
  })
  if (open) throw new SafeError('A walk-through is already running. Finish or close it first.')
  await opsDb.walkthrough.upsert({
    where: { messageId },
    create: { messageId, startedById: ownerId },
    update: { archivedAt: null },
  })
  const { batchId } = await startEmailIntake(null, messageId)
  return { batchId }
}

/** Close the walk-through: its dry-run enquiry is closed with it (kept, numbered, out of every report). */
export async function archiveWalkthrough(): Promise<void> {
  const w = await opsDb.walkthrough.findFirst({
    where: { archivedAt: null },
    select: { id: true, enquiryId: true },
  })
  if (!w) return
  const now = new Date()
  await opsDb.$transaction([
    opsDb.walkthrough.update({ where: { id: w.id }, data: { archivedAt: now } }),
    opsDb.enquiry.updateMany({
      where: { ...(w.enquiryId ? { id: w.enquiryId } : {}), isDryRun: true, closedAt: null },
      data: { closedReason: 'other', closeNote: 'First-day walk-through', closedAt: now },
    }),
  ])
}

/** The Owner closes the first-hour checklist (Today returns to normal). */
export async function dismissFirstHour(): Promise<void> {
  const row = await opsDb.settingsEntry.findUniqueOrThrow({
    where: { key: 'onboarding.first_hour_dismissed' },
    select: { version: true },
  })
  await opsDb.settingsEntry.update({
    where: { key: 'onboarding.first_hour_dismissed' },
    data: { value: { dismissed: true }, version: row.version + 1 },
  })
  revalidateSettings(['onboarding.first_hour_dismissed'])
}
