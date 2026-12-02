import 'server-only'
import * as Sentry from '@sentry/nextjs'
import {
  decideDuplicate,
  decideWebsiteClient,
  matchableDomain,
  scoreSpam,
  websiteCompanyName,
  websiteMatchLabel,
  type DuplicateDecision,
  type SpamFilter,
  type WebsiteClientMatch,
  type WebsiteMatchRow,
} from '@indus/ops-core'
import { opsDb, Prisma, type $Enums } from '@indus/ops-db'
import { parseSubmission, type WebsiteSubmission } from '@indus/intake'
import { SafeError } from '../../lib/safe-message'
import { TX_OPTIONS } from '../../lib/tx-options'
import { uuid7 } from '../../lib/uuid7'
import { writeTracked } from '../assistant/write-tracked'
import { allocateEnquiryRef } from '../enquiry/from-batch'
import { getSettingEntries } from '../settings/get'
import { callbackSchedule } from './callbacks'
import { markConsumed, readEvent } from './inbox'

/**
 * One website outbox row → the right Ops records, exactly once (S19-T03, C25, ADR-23). Called by the fast event
 * (`ops.intake.consume`) and by the two-minute sweep (`ops.intake.sweep`); whichever commits first wins, because
 * the claim (`markConsumed`) and the records are one transaction and `website_submission.deliveryId` is unique.
 *
 *   invalid payload   website_submission rejected with the contract's summary; consumed; Sentry event
 *   test row          consumed, intake_monitor.lastTestOkAt; no records, no mail
 *   spam              website_submission spam with its score and reasons; no enquiry, no acknowledgement
 *   website RFQ       client matched or created; merged with a call-back minutes apart, joined to an open enquiry
 *                     of the same visitor within the duplicate window, or a new enquiry (receivedVia website_rfq,
 *                     created at once so the acknowledgement can quote its ref); catalogue lines written Sure; the
 *                     message and files become a website intake batch that #5 reads (lines land when it settles)
 *   call-back         a callback_request with its one-working-hour promise; merged with an RFQ minutes apart, or
 *                     joined to the visitor's open enquiry or lead
 *
 * The transaction writes at most a dozen rows and holds no network call. Everything after it — copying the
 * visitor's files, queuing the extraction, the acknowledgement, the quick read — is `followUp`, run by the caller
 * after commit (each step idempotent).
 */

type Tx = Prisma.TransactionClient

export type ProcessOutcome =
  | { status: 'missing' }
  | { status: 'already'; submissionId: string | null }
  | { status: 'rejected'; submissionId: string; error: string }
  | { status: 'test' }
  | { status: 'spam'; submissionId: string; score: number }
  | {
      status: 'recorded'
      submissionId: string
      kind: 'website_rfq' | 'callback'
      decision: DuplicateDecision['kind']
      match: string
      followUp: FollowUp
    }

/** What the caller does after commit (plain data: it crosses an Inngest step). */
export interface FollowUp {
  submissionId: string
  kind: 'website_rfq' | 'callback'
  enquiryId: string | null
  enquiryRef: string | null
  /** A new enquiry: announce it (ops/enquiry.created) and ask for the quick read. */
  enquiryCreated: boolean
  /** The website intake batch #5 reads, when there is text or a file. */
  batchId: string | null
  message: string | null
  attachments: WebsiteSubmission['attachments']
  callbackRequestId: string | null
  /** A new enquiry with nothing to read: #7 asks for part numbers or nameplate photos. */
  askForLines: boolean
  /** The visitor's acknowledgement is due (not for spam or merges the first message already acknowledged). */
  acknowledge: boolean
}

interface IntakeSettings {
  spamFilter: SpamFilter
  windowDays: number
  maxUploadMb: number
  mergeMinutes: number
  promiseMinutes: number
}

async function loadSettings(): Promise<IntakeSettings> {
  const [intake, spam, callback] = await getSettingEntries([
    'intake',
    'intake.spam',
    'intake.callback',
  ] as const)
  return {
    spamFilter: spam.value.filter,
    windowDays: intake.value.duplicateWindowDays,
    maxUploadMb: intake.value.maxUploadMb,
    mergeMinutes: callback.value.mergeMinutes,
    promiseMinutes: callback.value.promiseMinutes,
  }
}

const OPEN_STAGES: $Enums.EnquiryStage[] = [
  'new',
  'qualifying',
  'sourcing',
  'quotes_in',
  'pricing',
  'quoted',
  'negotiation',
]

/** The directory rows the visitor's email, phone and domain point at (reads only, before the transaction). */
async function matchRows(s: WebsiteSubmission): Promise<WebsiteMatchRow[]> {
  const email = s.contact.email
  const phone = s.contact.phoneE164 ?? null
  const domain = matchableDomain(email)
  const [byEmail, byPhone, byDomain] = await Promise.all([
    opsDb.contact.findMany({
      where: { email: { equals: email, mode: 'insensitive' }, archivedAt: null },
      take: 5,
      select: { id: true, company: { select: { id: true, name: true, mergedIntoId: true } } },
    }),
    phone
      ? opsDb.contact.findMany({
          where: { phone, archivedAt: null },
          take: 5,
          select: { id: true, company: { select: { id: true, name: true, mergedIntoId: true } } },
        })
      : [],
    domain
      ? opsDb.company.findMany({
          where: { domains: { has: domain }, archivedAt: null, mergedIntoId: null },
          take: 5,
          select: { id: true, name: true },
        })
      : [],
  ])
  const live = <T extends { company: { mergedIntoId: string | null } }>(rows: T[]) =>
    rows.filter((r) => !r.company.mergedIntoId)
  return [
    ...live(byEmail).map((c) => ({
      companyId: c.company.id,
      companyName: c.company.name,
      contactId: c.id,
      basis: 'contact_email' as const,
    })),
    ...live(byPhone).map((c) => ({
      companyId: c.company.id,
      companyName: c.company.name,
      contactId: c.id,
      basis: 'contact_phone' as const,
    })),
    ...byDomain.map((c) => ({
      companyId: c.id,
      companyName: c.name,
      contactId: null,
      basis: 'domain' as const,
    })),
  ]
}

/** The visitor's recent submissions, open enquiries and open leads (same email or phone). */
async function recentFor(s: WebsiteSubmission, contactIds: string[], since: Date) {
  const email = s.contact.email
  const phone = s.contact.phoneE164 ?? null
  // One flat query (no nested Prisma.sql fragment: across a dev reload the fragment's class no longer matches
  // and it would be sent as a JSON parameter).
  const [recent, enquiries, leads] = await Promise.all([
    opsDb.$queryRaw<
      Array<{
        id: string
        kind: 'website_rfq' | 'callback'
        receivedAt: Date
        enquiryId: string | null
        callbackRequestId: string | null
      }>
    >`SELECT "id"::text AS "id", "kind", "receivedAt", "enquiryId"::text AS "enquiryId",
             "callbackRequestId"::text AS "callbackRequestId"
      FROM ops.website_submission
      WHERE "receivedAt" >= ${since} AND "status" IN ('enquiry_created', 'merged', 'received')
        AND (lower("payload"->'contact'->>'email') = ${email}
             OR (${phone}::text IS NOT NULL AND "payload"->'contact'->>'phoneE164' = ${phone}))
      ORDER BY "receivedAt" DESC LIMIT 20`,
    opsDb.enquiry.findMany({
      where: {
        closedAt: null,
        stage: { in: OPEN_STAGES },
        receivedAt: { gte: since },
        OR: [
          ...(contactIds.length ? [{ contactId: { in: contactIds } }] : []),
          {
            websiteSubmissions: {
              some: { payload: { path: ['contact', 'email'], equals: email } },
            },
          },
        ],
      },
      orderBy: { receivedAt: 'desc' },
      take: 5,
      select: { id: true, ref: true, receivedAt: true },
    }),
    opsDb.lead.findMany({
      where: {
        stage: { in: ['new', 'contacted', 'qualified'] },
        OR: [
          { email: { equals: email, mode: 'insensitive' } },
          ...(phone ? [{ phone }] : []),
          ...(contactIds.length ? [{ contactId: { in: contactIds } }] : []),
        ],
      },
      orderBy: { createdAt: 'desc' },
      take: 3,
      select: { id: true, ref: true },
    }),
  ])
  return { recent, enquiries, leads }
}

const SYSTEM = { kind: 'system' as const }

/** A website enquiry with no lines yet: the ref is allocated in this transaction (C5). */
export async function createWebsiteEnquiry(
  tx: Tx,
  i: {
    clientId: string | null
    contactId: string | null
    title: string
    receivedAt: Date
    via: $Enums.ReceivedVia
    now: Date
    note: string
  }
): Promise<{ id: string; ref: string }> {
  const id = uuid7(i.now.getTime())
  const { ref } = await allocateEnquiryRef(tx, id, i.now)
  await writeTracked(
    tx,
    {
      actor: SYSTEM,
      enquiryId: id,
      subjectType: 'enquiry',
      subjectId: id,
      changes: [{ field: 'stage', before: null, after: 'new', kind: 'status' }],
      note: `Created ${ref} · ${i.note}`,
    },
    (t) =>
      t.enquiry.create({
        data: {
          id,
          ref,
          title: i.title.slice(0, 200) || ref,
          clientId: i.clientId,
          contactId: i.contactId,
          receivedVia: i.via,
          receivedAt: i.receivedAt,
          origin: 'ops',
        },
      })
  )
  return { id, ref }
}

/** Catalogue lines the visitor picked: written Sure, the text exactly as they typed it. */
async function writeCatalogueLines(
  tx: Tx,
  enquiryId: string,
  lines: WebsiteSubmission['lines']
): Promise<number> {
  const picked = lines.filter((l) => l.productId && l.qty)
  if (!picked.length) return 0
  const last = await tx.enquiryLine.findFirst({
    where: { enquiryId },
    orderBy: { no: 'desc' },
    select: { no: true },
  })
  const start = (last?.no ?? 0) + 1
  await writeTracked(
    tx,
    {
      actor: SYSTEM,
      enquiryId,
      subjectType: 'enquiry',
      subjectId: enquiryId,
      changes: [
        { field: 'lines', before: start - 1, after: start - 1 + picked.length, kind: 'quantity' },
      ],
      note: `${picked.length} catalogue line${picked.length === 1 ? '' : 's'} from the website form`,
    },
    (t) =>
      t.enquiryLine.createMany({
        data: picked.map((l, n) => ({
          enquiryId,
          no: start + n,
          description: l.text,
          clientPartNo: l.sku ?? null,
          qty: new Prisma.Decimal(l.qty!),
          uom: l.uom ?? 'EA',
          catalogueProductId: l.productId ?? null,
          extractionConfidence: 'sure' as const,
          matchConfidence: 'sure' as const,
        })),
      })
  )
  return picked.length
}

function titleOf(s: WebsiteSubmission): string {
  const first =
    s.lines[0]?.text ?? s.message?.split('\n').find((l) => l.trim() && !/^\w[\w ]*:/.test(l))
  const who = s.contact.company?.trim() || s.contact.name
  return (first?.trim() ? `${first.trim().slice(0, 120)}` : `Website enquiry from ${who}`).slice(
    0,
    200
  )
}

/** Files the contract allows, minus those from a bucket not in Settings or over the upload cap. */
export function splitAttachments(
  files: WebsiteSubmission['attachments'],
  buckets: readonly string[],
  maxUploadMb: number
): {
  accepted: WebsiteSubmission['attachments']
  refused: Array<{ filename: string; size: number; why: string }>
} {
  const accepted: WebsiteSubmission['attachments'] = []
  const refused: Array<{ filename: string; size: number; why: string }> = []
  const cap = maxUploadMb * 1024 * 1024
  for (const f of files) {
    if (!buckets.includes(f.bucket))
      refused.push({
        filename: f.filename,
        size: f.size,
        why: 'not from the website’s upload store',
      })
    else if (f.size > cap)
      refused.push({
        filename: f.filename,
        size: f.size,
        why: `${(f.size / 1024 / 1024).toFixed(0)} MB · over the ${maxUploadMb} MB limit`,
      })
    else accepted.push(f)
  }
  return { accepted, refused }
}

export async function processIntakeEvent(
  id: string,
  deps: { now?: Date; buckets?: readonly string[] } = {}
): Promise<ProcessOutcome> {
  const now = deps.now ?? new Date()
  const row = await readEvent(id)
  if (!row) return { status: 'missing' }
  if (row.consumedAt) return { status: 'already', submissionId: row.consumerRef }

  const parsed = parseSubmission(row.payload)
  if (!parsed.success) {
    const submissionId = await opsDb.$transaction(async (tx) => {
      const sub = await tx.websiteSubmission.upsert({
        where: { deliveryId: id },
        create: {
          deliveryId: id,
          payload: row.payload as Prisma.InputJsonValue,
          status: 'rejected',
          rejectReason: parsed.error.slice(0, 1_000),
          kind: row.kind === 'callback' ? 'callback' : 'website_rfq',
          receivedAt: row.createdAt,
        },
        update: {},
        select: { id: true },
      })
      await markConsumed(tx, id, sub.id)
      return sub.id
    }, TX_OPTIONS)
    Sentry.captureMessage('website submission refused by the intake contract', {
      level: 'warning',
      tags: { intake_event: id },
      extra: { error: parsed.error },
    })
    return { status: 'rejected', submissionId, error: parsed.error }
  }
  const s = parsed.data

  if (s.test) {
    await opsDb.$transaction(async (tx) => {
      if (await markConsumed(tx, id, 'test'))
        // The row is seeded by the migration; ops_app may only UPDATE it.
        await tx.intakeMonitor.updateMany({
          where: { id: 1 },
          data: { lastTestOkAt: now, updatedAt: now },
        })
    }, TX_OPTIONS)
    return { status: 'test' }
  }

  const settings = await loadSettings()
  const buckets =
    deps.buckets ?? (await getSettingEntries(['intake.sources'] as const))[0].value.buckets
  const receivedAt = row.createdAt
  const spam = scoreSpam(
    {
      name: s.contact.name,
      email: s.contact.email,
      company: s.contact.company ?? null,
      message: [s.message, s.callback?.description].filter(Boolean).join('\n') || null,
      lineCount: s.lines.length,
      attachmentCount: s.attachments.length,
    },
    settings.spamFilter
  )

  const base = {
    deliveryId: id,
    payload: s as unknown as Prisma.InputJsonValue,
    kind: s.kind,
    receivedAt,
    legacyId: `${s.legacy.table}:${s.legacy.id}`,
    spamScore: new Prisma.Decimal(spam.score),
  }

  if (spam.spam) {
    try {
      const submissionId = await opsDb.$transaction(async (tx) => {
        const sub = await tx.websiteSubmission.create({
          data: { ...base, status: 'spam', spamReason: spam.reasons.join('; ').slice(0, 500) },
          select: { id: true },
        })
        if (!(await markConsumed(tx, id, sub.id))) throw new AlreadyConsumed()
        return sub.id
      }, TX_OPTIONS)
      return { status: 'spam', submissionId, score: spam.score }
    } catch (e) {
      if (isRace(e)) return { status: 'already', submissionId: null }
      throw e
    }
  }

  const { match, decision, accepted, refused, due } = await plan(
    s,
    receivedAt,
    now,
    settings,
    buckets
  )

  try {
    const followUp = await opsDb.$transaction(
      (tx) => record(tx, { id, s, base, match, decision, accepted, refused, now, due }),
      TX_OPTIONS
    )
    return {
      status: 'recorded',
      submissionId: followUp.submissionId,
      kind: s.kind,
      decision: decision.kind,
      match: websiteMatchLabel(match),
      followUp,
    }
  } catch (e) {
    if (isRace(e)) return { status: 'already', submissionId: null }
    throw e
  }
}

/** Who the visitor is, what the submission joins, which files Ops may copy and the call-back promise. */
async function plan(
  s: WebsiteSubmission,
  receivedAt: Date,
  now: Date,
  settings: IntakeSettings,
  buckets: readonly string[]
) {
  const match = decideWebsiteClient(await matchRows(s))
  const since = new Date(now.getTime() - settings.windowDays * 86_400_000)
  const knownContacts = match.kind === 'matched' && match.contactId ? [match.contactId] : []
  const { recent, enquiries, leads } = await recentFor(s, knownContacts, since)
  const decision = decideDuplicate({
    kind: s.kind,
    receivedAt,
    recent,
    openEnquiries: enquiries,
    openLeads: leads,
    windowDays: settings.windowDays,
    mergeMinutes: settings.mergeMinutes,
  })
  const { accepted, refused } = splitAttachments(s.attachments, buckets, settings.maxUploadMb)
  const due = await callbackSchedule(receivedAt)
  return { match, decision, accepted, refused, due }
}

/**
 * "Not spam" (board 238): a person restores a submission the filter closed. It is recorded as if it had just
 * arrived (client, enquiry or call-back, intake batch), on the same submission row, and the caller runs the
 * same follow-ups. The receipt time stays the visitor's.
 */
export async function restoreSpamSubmission(
  submissionId: string,
  by: { id: string },
  deps: { now?: Date } = {}
): Promise<FollowUp> {
  const now = deps.now ?? new Date()
  const sub = await opsDb.websiteSubmission.findUnique({
    where: { id: submissionId },
    select: { id: true, status: true, payload: true, receivedAt: true, deliveryId: true },
  })
  if (!sub || sub.status !== 'spam') throw new SafeError('That submission is not in spam.')
  const parsed = parseSubmission(sub.payload)
  if (!parsed.success) throw new SafeError('That submission could not be read.')
  const s = parsed.data
  const settings = await loadSettings()
  const buckets = (await getSettingEntries(['intake.sources'] as const))[0].value.buckets
  const p = await plan(s, sub.receivedAt, now, settings, buckets)
  return opsDb.$transaction(async (tx) => {
    const claimed = await tx.websiteSubmission.updateMany({
      where: { id: sub.id, status: 'spam' },
      data: { status: 'received', spamReason: null },
    })
    if (claimed.count !== 1) throw new SafeError('Someone restored it a moment ago.')
    const f = await record(tx, {
      id: sub.deliveryId,
      s,
      base: {
        deliveryId: sub.deliveryId,
        payload: s as unknown as Prisma.InputJsonValue,
        kind: s.kind,
        receivedAt: sub.receivedAt,
        legacyId: `${s.legacy.table}:${s.legacy.id}`,
        spamScore: new Prisma.Decimal(0),
      },
      ...p,
      now,
      existingId: sub.id,
    })
    const subject = f.enquiryId
      ? { subjectType: 'enquiry' as const, subjectId: f.enquiryId }
      : f.callbackRequestId
        ? { subjectType: 'callback_request' as const, subjectId: f.callbackRequestId }
        : null
    if (subject)
      await writeTracked(
        tx,
        {
          actor: { kind: 'user', id: by.id },
          enquiryId: f.enquiryId,
          ...subject,
          changes: [
            { field: 'website submission', before: 'spam', after: 'not spam', kind: 'status' },
          ],
          note: 'Not spam: restored from the spam filter',
        },
        async () => undefined
      )
    return f
  }, TX_OPTIONS)
}

class AlreadyConsumed extends Error {}

function isRace(e: unknown): boolean {
  return (
    e instanceof AlreadyConsumed ||
    (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002')
  )
}

async function ensureClient(
  tx: Tx,
  s: WebsiteSubmission,
  match: WebsiteClientMatch
): Promise<{ companyId: string | null; contactId: string | null }> {
  if (match.kind === 'unsure') return { companyId: null, contactId: null }
  const contactData = {
    name: s.contact.name,
    firstName: s.contact.name.split(/\s+/)[0] ?? null,
    email: s.contact.email,
    phone: s.contact.phoneE164 ?? null,
    sourceKind: 'website_form' as const,
  }
  if (match.kind === 'matched') {
    if (match.contactId) return { companyId: match.companyId, contactId: match.contactId }
    const c = await tx.contact.create({
      data: { ...contactData, companyId: match.companyId },
      select: { id: true },
    })
    return { companyId: match.companyId, contactId: c.id }
  }
  const domain = matchableDomain(s.contact.email)
  const company = await tx.company.create({
    data: {
      name: websiteCompanyName(s.contact),
      isClient: true,
      source: s.kind === 'callback' ? 'callback' : 'website',
      ...(domain ? { domains: [domain], primaryDomain: domain } : {}),
      ...(s.contact.phoneCountry ? { country: s.contact.phoneCountry } : {}),
    },
    select: { id: true },
  })
  const c = await tx.contact.create({
    data: { ...contactData, companyId: company.id, isPreferred: true },
    select: { id: true },
  })
  return { companyId: company.id, contactId: c.id }
}

async function record(
  tx: Tx,
  i: {
    id: string
    s: WebsiteSubmission
    base: {
      deliveryId: string
      payload: Prisma.InputJsonValue
      kind: 'website_rfq' | 'callback'
      receivedAt: Date
      legacyId: string
      spamScore: Prisma.Decimal
    }
    match: WebsiteClientMatch
    decision: DuplicateDecision
    accepted: WebsiteSubmission['attachments']
    refused: Array<{ filename: string; size: number; why: string }>
    now: Date
    due: { dueAt: Date; alertAt: Date; afterHours: boolean }
    /** "Not spam": record onto this existing submission (already consumed) instead of a new one. */
    existingId?: string
  }
): Promise<FollowUp> {
  const { s, decision } = i
  const sub = i.existingId
    ? await tx.websiteSubmission.update({
        where: { id: i.existingId },
        data: i.refused.length ? { attachmentsRefused: i.refused as Prisma.InputJsonValue } : {},
        select: { id: true },
      })
    : await tx.websiteSubmission.create({
        data: {
          ...i.base,
          status: 'received',
          ...(i.refused.length ? { attachmentsRefused: i.refused as Prisma.InputJsonValue } : {}),
        },
        select: { id: true },
      })
  if (!i.existingId && !(await markConsumed(tx, i.id, sub.id))) throw new AlreadyConsumed()
  const client = await ensureClient(tx, s, i.match)

  const text = [s.message, ...s.lines.filter((l) => !l.productId).map((l) => l.text)]
    .filter((t): t is string => !!t?.trim())
    .join('\n\n')
  const hasReadable = !!text.trim() || i.accepted.length > 0

  if (s.kind === 'callback') {
    const cb = s.callback!
    const joinEnquiry =
      decision.kind === 'merge'
        ? decision.enquiryId
        : decision.kind === 'join_enquiry'
          ? decision.enquiryId
          : null
    const callback = await tx.callbackRequest.create({
      data: {
        receivedAt: i.base.receivedAt,
        name: s.contact.name,
        email: s.contact.email,
        phoneE164: s.contact.phoneE164 ?? '',
        phoneCountry: s.contact.phoneCountry ?? 'AE',
        category: cb.category ?? null,
        description: cb.description ?? null,
        surface: cb.surface,
        trigger: cb.trigger,
        pageUrl: s.page.url ?? null,
        pageTitle: s.page.title ?? null,
        referrer: s.page.referrer ?? null,
        market: s.page.market ?? null,
        utm: s.campaign as Prisma.InputJsonValue,
        ipHash: s.ipHash ?? null,
        deskOpen: cb.deskOpen,
        dueAt: i.due.dueAt,
        alertAt: i.due.alertAt,
        afterHours: i.due.afterHours,
        legacyId: s.legacy.id,
        websiteSubmissionId: sub.id,
        companyId: client.companyId,
        contactId: client.contactId,
        ...(joinEnquiry ? { enquiryId: joinEnquiry } : {}),
        ...(decision.kind === 'join_lead' ? { leadId: decision.leadId } : {}),
      },
      select: { id: true },
    })
    const merged = decision.kind !== 'new'
    await tx.websiteSubmission.update({
      where: { id: sub.id },
      data: {
        status: merged ? 'merged' : 'received',
        callbackRequestId: callback.id,
        companyId: client.companyId,
        contactId: client.contactId,
        ...(joinEnquiry ? { enquiryId: joinEnquiry, duplicateOfEnquiryId: joinEnquiry } : {}),
        ...(decision.kind === 'join_lead' ? { leadId: decision.leadId } : {}),
      },
    })
    if (joinEnquiry) await note(tx, joinEnquiry, 'Call-back requested on the website', 'link')
    return {
      submissionId: sub.id,
      kind: 'callback',
      enquiryId: joinEnquiry,
      enquiryRef: null,
      enquiryCreated: false,
      batchId: null,
      message: null,
      attachments: [],
      callbackRequestId: callback.id,
      askForLines: false,
      // An RFQ a few minutes earlier already acknowledged this visitor.
      acknowledge: decision.kind !== 'merge' || !decision.enquiryId,
    }
  }

  // A website RFQ: join an open enquiry, or the enquiry an earlier call-back already has, or a new one.
  const target =
    decision.kind === 'join_enquiry'
      ? { id: decision.enquiryId, ref: decision.ref, created: false }
      : decision.kind === 'merge' && decision.enquiryId
        ? {
            id: decision.enquiryId,
            ref: (
              await tx.enquiry.findUniqueOrThrow({
                where: { id: decision.enquiryId },
                select: { ref: true },
              })
            ).ref,
            created: false,
          }
        : {
            ...(await createWebsiteEnquiry(tx, {
              clientId: client.companyId,
              contactId: client.contactId,
              title: titleOf(s),
              receivedAt: i.base.receivedAt,
              via: 'website_rfq',
              now: i.now,
              note: `website ${s.form.replace('_', ' ')} form`,
            })),
            created: true,
          }
  const catalogue = await writeCatalogueLines(tx, target.id, s.lines)
  if (!target.created) await note(tx, target.id, 'Website form again', 'other')

  // A call-back minutes earlier: it now belongs to this enquiry (the call opens it).
  if (decision.kind === 'merge') {
    if (decision.callbackRequestId)
      await tx.callbackRequest.updateMany({
        where: { id: decision.callbackRequestId, enquiryId: null },
        data: { enquiryId: target.id },
      })
    await tx.websiteSubmission.updateMany({
      where: { id: decision.withSubmissionId, enquiryId: null },
      data: { enquiryId: target.id, status: 'merged' },
    })
  }

  const batch = hasReadable
    ? await tx.intakeBatch.create({
        data: {
          source: 'website',
          clientCompanyId: client.companyId,
          contactId: client.contactId,
          enquiryId: target.id,
        },
        select: { id: true },
      })
    : null

  await tx.websiteSubmission.update({
    where: { id: sub.id },
    data: {
      status: target.created ? 'enquiry_created' : 'merged',
      enquiryId: target.id,
      companyId: client.companyId,
      contactId: client.contactId,
      ...(target.created ? {} : { duplicateOfEnquiryId: target.id }),
    },
  })

  return {
    submissionId: sub.id,
    kind: 'website_rfq',
    enquiryId: target.id,
    enquiryRef: target.ref,
    enquiryCreated: target.created,
    batchId: batch?.id ?? null,
    message: text || null,
    attachments: i.accepted,
    callbackRequestId: decision.kind === 'merge' ? decision.callbackRequestId : null,
    askForLines: target.created && !hasReadable && catalogue === 0,
    acknowledge: true,
  }
}

async function note(tx: Tx, enquiryId: string, text: string, kind: $Enums.ActivityKind) {
  await writeTracked(
    tx,
    {
      actor: SYSTEM,
      enquiryId,
      subjectType: 'enquiry',
      subjectId: enquiryId,
      changes: [{ field: 'website', before: null, after: text, kind }],
      note: text,
    },
    async () => undefined
  )
}
