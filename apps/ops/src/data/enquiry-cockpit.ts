import 'server-only'
import {
  milestones,
  resolveEnquiryHeader,
  resolveHeaderState,
  TENDER_STATUS_WORD,
  workingDaysBetween,
  wallTime,
  type EnquiryHeaderCounts,
  type EnquiryStage,
  type EnquiryTab,
  type HeaderChipTone,
  type HeaderMeta,
  type HolidayRow,
  type RecordHeaderState,
  type TenderHeaderInfo,
  type TenderStatusValue,
} from '@indus/ops-core'
import { opsDb, Prisma } from '@indus/ops-db'
import { cache } from 'react'
import { getSetting } from '../server/settings/get'

/**
 * The enquiry cockpit read (S09-T01, 05 §6.2): the record layout and every tab page share it through React
 * cache(), so a request reads the enquiry once. Two statements, whatever the tab:
 *   (a) the enquiry with client, contact, owner, line counts by status, open client questions, RFQs sent,
 *       quotes captured, the order, the client thread and the AE holidays up to the deadline;
 *   (b) the last three done Assistant actions and the number of proposals waiting.
 * The header (stage track, CTA, chip, did, need) comes from resolveEnquiryHeader for the tab shown.
 */

export interface CockpitViewer {
  role: 'owner' | 'helper'
  canSeeMargins: boolean
}

export interface EnquiryCockpit {
  id: string
  ref: string
  version: number
  stage: EnquiryStage
  isTender: boolean
  title: string
  clientId: string | null
  clientName: string | null
  contactName: string | null
  ownerId: string | null
  ownerInitials: string | null
  clientRef: string | null
  receivedAt: Date
  deadline: Date | null
  revertBy: Date | null
  decisionBy: Date | null
  chosenPath: string | null
  threadId: string | null
  orderRef: string | null
  counts: EnquiryHeaderCounts
  pending: number
  done: string[]
  /** The deadline in working days from today (AE calendar), null without a deadline. */
  workingDaysLeft: number | null
  viewer: CockpitViewer
  /** The header for one tab (the CTA can differ by tab). */
  header: (tab: EnquiryTab) => RecordHeaderState
}

interface RowA {
  id: string
  ref: string
  version: number
  stage: EnquiryStage
  isTender: boolean
  title: string
  clientId: string | null
  clientName: string | null
  contactName: string | null
  ownerId: string | null
  ownerInitials: string | null
  clientRef: string | null
  receivedAt: Date
  deadline: Date | null
  revertBy: Date | null
  decisionBy: Date | null
  chosenPath: string | null
  threadId: string | null
  orderRef: string | null
  linesTotal: number
  held: number
  noSource: number
  toFollow: number
  rfqsSent: number
  quotesCaptured: number
  openQuestions: number
  questionLines: number
  groupsNoSupplier: number
  supplierQuestionsOpen: number
  openPoChecks: number
  holidays: HolidayRow[] | null
  /** S32: the tender row as JSON (dates as ISO strings), null when the enquiry is not a tender. */
  tender: TenderJson | null
}

interface TenderJson {
  tenderRef: string
  buyerName: string | null
  submissionMethod: 'portal' | 'email' | 'hand_delivery'
  issuedAt: string | null
  tqDeadline: string | null
  siteVisitAt: string | null
  clarificationsCloseAt: string | null
  closingAt: string
  buyerTimezone: string
  bidValidityDays: number | null
  status: TenderStatusValue
}

const VIA: Readonly<Record<TenderJson['submissionMethod'], string>> = {
  portal: 'via procurement portal',
  email: 'by email',
  hand_delivery: 'by hand delivery',
}

const TENDER_CHIP_TONE: Readonly<Record<TenderStatusValue, HeaderChipTone>> = {
  preparing: 'warn',
  submitted: 'acc',
  under_evaluation: 'acc',
  clarification_requested: 'warn',
  awarded: 'ok',
  not_awarded: 'n',
  withdrawn: 'n',
  missed: 'bad',
}

function tenderHeader(t: TenderJson, clientName: string | null, alertHours: number, now: Date): TenderHeaderInfo {
  const d = (v: string | null) => (v ? new Date(v) : null)
  return {
    closingAt: t.closingAt,
    renderedAt: now.toISOString(),
    alertHours,
    subtitle: `${t.buyerName ?? clientName ?? 'Buyer not set'} · ${VIA[t.submissionMethod]}`,
    milestones: milestones(
      {
        issuedAt: d(t.issuedAt),
        tqDeadline: d(t.tqDeadline),
        siteVisitAt: d(t.siteVisitAt),
        clarificationsCloseAt: d(t.clarificationsCloseAt),
        closingAt: new Date(t.closingAt),
        buyerTimezone: t.buyerTimezone,
        bidValidityDays: t.bidValidityDays,
      },
      now
    ),
    ...(t.status === 'preparing'
      ? {}
      : { statusChip: { label: TENDER_STATUS_WORD[t.status], tone: TENDER_CHIP_TONE[t.status] } }),
  }
}

const DAY = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Dubai', day: 'numeric', month: 'short' })
export const fmtDay = (d: Date) => DAY.format(d).replace('Sept', 'Sep')

const cal = (d: Date) => {
  const w = wallTime(d, 'Asia/Dubai')
  return { year: w.year, month: w.month, day: w.day }
}

async function readA(ref: string): Promise<RowA | null> {
  const rows = await opsDb.$queryRaw<RowA[]>(Prisma.sql`
    SELECT e.id, e.ref, e.version, e.stage::text AS stage, e."isTender", e.title,
           e."clientId", c.name AS "clientName", ct.name AS "contactName",
           e."ownerId", u.initials AS "ownerInitials", e."clientRef", e."receivedAt", e.deadline,
           e."revertBy", e."decisionBy", e."chosenPath"::text AS "chosenPath",
           (SELECT t.id FROM ops.mail_thread t JOIN ops.mailbox m ON m.id = t."mailboxId"
             WHERE t."enquiryId" = e.id ORDER BY (m.role = 'client') DESC, t."lastMessageAt" DESC NULLS LAST
             LIMIT 1) AS "threadId",
           (SELECT o.ref FROM ops."order" o WHERE o."enquiryId" = e.id ORDER BY o."createdAt" LIMIT 1) AS "orderRef",
           l.total AS "linesTotal", l.held, l."noSource", l."toFollow",
           (SELECT count(*)::int FROM ops.supplier_rfq r WHERE r."enquiryId" = e.id AND r.status IN ('sent', 'closed')) AS "rfqsSent",
           (SELECT count(*)::int FROM ops.supplier_quote q WHERE q."enquiryId" = e.id AND q.status = 'confirmed') AS "quotesCaptured",
           q.open AS "openQuestions", q.lines AS "questionLines",
           (SELECT count(*)::int FROM ops.trade_group g
             WHERE g."enquiryId" = e.id
               AND EXISTS (SELECT 1 FROM ops.enquiry_line gl WHERE gl."tradeGroupId" = g.id AND gl."cancelledAt" IS NULL)
               AND NOT EXISTS (
                 SELECT 1 FROM ops.supplier_rfq_recipient rr JOIN ops.supplier_rfq sr ON sr.id = rr."rfqId"
                  WHERE sr."tradeGroupId" = g.id AND sr.status NOT IN ('released', 'withdrawn')
                    AND rr."removedAt" IS NULL AND rr.status <> 'withdrawn')) AS "groupsNoSupplier",
           (SELECT count(*)::int FROM ops.supplier_question sq
              JOIN ops.supplier_rfq_recipient sqr ON sqr.id = sq."recipientId"
              JOIN ops.supplier_rfq sqf ON sqf.id = sqr."rfqId"
             WHERE sqf."enquiryId" = e.id AND sq.status IN ('received', 'bundled', 'relayed')) AS "supplierQuestionsOpen",
           (SELECT count(*)::int FROM ops.po_check pc WHERE pc."enquiryId" = e.id AND pc.status IN ('open', 'ready')) AS "openPoChecks",
           (SELECT json_agg(json_build_object('country', h.country, 'date', to_char(h.date, 'YYYY-MM-DD'),
                                              'kind', h.kind, 'hoursStart', h."hoursStart", 'hoursEnd', h."hoursEnd"))
              FROM ops.holiday h
             WHERE h.country = 'AE' AND e.deadline IS NOT NULL
               AND h.date BETWEEN (now() - interval '2 days')::date AND (e.deadline + interval '1 day')::date) AS holidays,
           (SELECT json_build_object('tenderRef', t."tenderRef", 'buyerName', coalesce(bc.name, t."buyerName"),
                                     'submissionMethod', t."submissionMethod", 'issuedAt', t."issuedAt",
                                     'tqDeadline', t."tqDeadline", 'siteVisitAt', t."siteVisitAt",
                                     'clarificationsCloseAt', t."clarificationsCloseAt", 'closingAt', t."closingAt",
                                     'buyerTimezone', t."buyerTimezone", 'bidValidityDays', t."bidValidityDays",
                                     'status', t.status)
              FROM ops.tender t LEFT JOIN ops.company bc ON bc.id = t."buyerCompanyId"
             WHERE t."enquiryId" = e.id) AS tender
      FROM ops.enquiry e
      LEFT JOIN ops.company c ON c.id = e."clientId"
      LEFT JOIN ops.contact ct ON ct.id = e."contactId"
      LEFT JOIN ops."user" u ON u.id = e."ownerId"
      CROSS JOIN LATERAL (
        SELECT count(*)::int AS total,
               count(*) FILTER (WHERE el.status = 'held')::int AS held,
               count(*) FILTER (WHERE el.status = 'no_source')::int AS "noSource",
               count(*) FILTER (WHERE el.status = 'to_follow')::int AS "toFollow"
          FROM ops.enquiry_line el WHERE el."enquiryId" = e.id) l
      CROSS JOIN LATERAL (
        SELECT count(*)::int AS open, count(DISTINCT cq."lineId")::int AS lines
          FROM ops.client_question cq WHERE cq."enquiryId" = e.id AND cq.status = 'sent') q
     WHERE e.ref = ${ref}`)
  return rows[0] ?? null
}

/** S17: actions whose headlines carry margins (pricing): left out of the strip for a viewer without margins. */
const MARGIN_ACTIONS = ['price_quotation']

async function readB(
  enquiryId: string,
  margins: boolean
): Promise<{ pending: number; done: string[] }> {
  const hide = margins ? [] : MARGIN_ACTIONS
  const rows = await opsDb.$queryRaw<Array<{ pending: number; done: string[] | null }>>(Prisma.sql`
    SELECT (SELECT count(*)::int FROM ops.assistant_action a
             WHERE a."enquiryId" = ${enquiryId}::uuid AND a.state IN ('proposed', 'later')
               -- Only Review cards wait for a person here: the quick read (hint) shows on its own card.
               AND a.surface = 'review') AS pending,
           (SELECT array_agg(d.headline) FROM (
              SELECT a.headline FROM ops.assistant_action a
               WHERE a."enquiryId" = ${enquiryId}::uuid AND a.state = 'done'
                 AND NOT (a."actionKey" = ANY(${hide}::text[]))
               ORDER BY coalesce(a."decidedAt", a."updatedAt") DESC LIMIT 3) d) AS done`)
  return { pending: rows[0]?.pending ?? 0, done: rows[0]?.done ?? [] }
}

function deadlineMeta(a: RowA, left: number | null): HeaderMeta {
  if (!a.deadline) return { label: 'Client deadline', value: 'Not stated' }
  const when = fmtDay(a.deadline)
  if (left === null || left < 0) return { label: 'Client deadline', value: `${when} · passed`, tone: 'bad' }
  return {
    label: 'Client deadline',
    value: `${when} · ${left} working day${left === 1 ? '' : 's'} left`,
    ...(left <= 2 ? { tone: 'bad' as const } : {}),
  }
}

async function load(ref: string, role: CockpitViewer['role'], canSeeMargins: boolean): Promise<EnquiryCockpit | null> {
  const a = await readA(ref)
  if (!a) return null
  const [b, weekends, alertHours] = await Promise.all([
    readB(a.id, role === 'owner' || canSeeMargins),
    getSetting('calendar.country_weekends'),
    a.tender
      ? getSetting('tenders')
          .then((t) => t.closingDayAlertHours)
          .catch(() => 24)
      : Promise.resolve(24),
  ])
  const now = new Date()
  const tender = a.isTender && a.tender ? tenderHeader(a.tender, a.clientName, alertHours, now) : null
  const left = a.deadline
    ? a.deadline.getTime() < now.getTime()
      ? -1
      : workingDaysBetween(cal(now), cal(a.deadline), 'AE', a.holidays ?? [], weekends)
    : null
  const counts: EnquiryHeaderCounts = {
    linesTotal: a.linesTotal,
    held: a.held,
    noSource: a.noSource,
    toFollow: a.toFollow,
    rfqsSent: a.rfqsSent,
    quotesCaptured: a.quotesCaptured,
    openQuestions: a.openQuestions,
    questionLines: a.questionLines,
    groupsNoSupplier: a.groupsNoSupplier,
    supplierQuestionsOpen: a.supplierQuestionsOpen,
    openPoChecks: a.openPoChecks,
  }
  const meta: readonly [HeaderMeta, HeaderMeta, HeaderMeta, HeaderMeta] = [
    { label: 'Client', value: a.clientName ?? 'Not set' },
    { label: 'Client ref', value: a.clientRef ?? '—' },
    { label: 'Received', value: fmtDay(a.receivedAt) },
    deadlineMeta(a, left),
  ]
  const header = (tab: EnquiryTab): RecordHeaderState => {
    const r = resolveEnquiryHeader({
      id: a.id,
      ref: a.ref,
      stage: a.stage,
      tab,
      counts,
      done: b.done,
      pending: b.pending,
      viewerRole: role,
      orderRef: a.orderRef,
    })
    return resolveHeaderState({
      kind: a.isTender ? 'tender' : 'enquiry',
      ref: a.ref,
      clientName: a.clientName ?? 'Client not set',
      clientHref: a.clientId ? `/clients/${a.clientId}` : '/clients',
      title: tender && a.tender ? `${a.title} · ${a.tender.tenderRef}` : a.title,
      ...(tender ? { tender } : {}),
      meta,
      stage: a.stage,
      ...(r.chip ? { chip: r.chip } : {}),
      cta: r.cta,
      did: r.did,
      needCount: r.need?.count ?? 0,
      needHref: r.need?.href,
      needLink: r.need?.label ? { href: r.need.href, label: r.need.label } : undefined,
      ...(a.threadId ? { threadHref: `/mail/all/${a.threadId}` } : {}),
    })
  }
  return {
    id: a.id,
    ref: a.ref,
    version: a.version,
    stage: a.stage,
    isTender: a.isTender,
    title: a.title,
    clientId: a.clientId,
    clientName: a.clientName,
    contactName: a.contactName,
    ownerId: a.ownerId,
    ownerInitials: a.ownerInitials,
    clientRef: a.clientRef,
    receivedAt: a.receivedAt,
    deadline: a.deadline,
    revertBy: a.revertBy,
    decisionBy: a.decisionBy,
    chosenPath: a.chosenPath,
    threadId: a.threadId,
    orderRef: a.orderRef,
    counts,
    pending: b.pending,
    done: b.done,
    workingDaysLeft: left,
    viewer: { role, canSeeMargins: role === 'owner' || canSeeMargins },
    header,
  }
}

/** One read per request per viewer (React cache keys on the primitive arguments). */
export const getEnquiryCockpit = cache(
  (ref: string, role: CockpitViewer['role'] = 'helper', canSeeMargins = false) =>
    load(ref, role, canSeeMargins)
)
