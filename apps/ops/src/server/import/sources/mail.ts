import 'server-only'
import { z } from 'zod'
import { env } from '../../../lib/env'
import { opsDb, type Prisma } from '@indus/ops-db'
import {
  allIndusQ,
  bareAddress,
  importConfidence,
  importExclusionsSchema,
  isExcluded,
  isPersonalDomain,
  type ImportSourceKey,
} from '@indus/ops-core'
import {
  fetchBatchResults,
  submitBatch,
  type BatchRequest,
  type BatchTransport,
} from '@indus/ops-ai'
import { emitEvent } from '../../../inngest/emit'
import { assistantBatchTransport } from '../../assistant/model'
import * as P1 from '../../assistant/prompts/import-classify.v1'
import * as P2 from '../../assistant/prompts/import-company.v1'
import * as P3 from '../../assistant/prompts/import-enquiry.v1'
import { startBackfill, type BackfillState } from '../../gmail/backfill'
import { importLedger } from '../budget'
import {
  customId,
  hashOfCustomId,
  sourceKeyHash,
  threadIdOfCustomId,
  IMPORT_BATCH_SUBMITTED,
  recordOpenBatch,
  registerBatchCheck,
  registerBatchResultHandler,
  type OpenBatch,
} from '../batches'
import { upsertCandidate } from '../candidates'
import type { StageJob, StagePageInput, StagePageResult } from '../types'
import type { StagePart } from './compose'

/**
 * sales@ and purchase@ as import sources (S20-T02b, 08-map-integrations §1.7, ADR-08, ADR-10).
 *
 * reading mail   the S04 backfill path: 12 or 24 months into the mail mirror with origin 'backfill' (nothing it
 *                contains can ever cause a send), the never-import list matched on every participant before any
 *                full fetch (gmail/backfill.ts). The stage waits until each mailbox's backfill is done.
 * companies      threads in the mirror, 100 a page: one company candidate per counterpart domain (volumes, seen
 *                range, contacts), a "Not a company?" candidate per personal address; then one Batches request per
 *                thread (import-classify@1, claude-haiku-5-5) whose verbatim evidence and type correct the guess.
 * enquiries      client-mailbox threads: an enquiry candidate with a status read by code (INDUS/Q sent → Quoted; a
 *                PO after it → Won; a regret → Lost; no answer in 30 days → No reply), every INDUS/Q in sales@ Sent
 *                recorded as numbering evidence (gmail_sent); lines through Batches (import-enquiry@1, claude-sonnet-
 *                5-5) and company names per domain (import-company@1).
 * attachments    INDUS/Q numbers in the file names of sales@ Sent attachments, as evidence.
 * Values (references, quantities) come from code reading the mail, never from a model's numbers.
 */
const THREADS_PAGE = 100
/**
 * Threads per Finding enquiries page. Each page is one Message Batch and the run waits for it to end (the poll
 * checks every 5 minutes), so the wait, not the work, sets the pace: 100 a page made ~70 waits for a 3-month
 * sales@ (2026-12-07). Threads average two messages, so 500 stay well inside one step's memory and 300 s.
 */
const ENQUIRY_THREADS_PAGE = 500
const NO_REPLY_DAYS = 30

type MailboxPick = {
  id: string
  address: string
  role: 'client' | 'supplier'
  source: ImportSourceKey
  status: string
}

/** Test seam: restrict the mailboxes read (a shared test database holds other tests' mailboxes). */
export const mailSource: { only?: readonly string[] } = {}

export async function jobMailboxes(job: Pick<StageJob, 'sources'>): Promise<MailboxPick[]> {
  const roles: Array<{ role: 'client' | 'supplier'; source: ImportSourceKey }> = []
  if (job.sources.includes('gmail_sales')) roles.push({ role: 'client', source: 'gmail_sales' })
  if (job.sources.includes('gmail_purchase'))
    roles.push({ role: 'supplier', source: 'gmail_purchase' })
  if (!roles.length) return []
  const boxes = await opsDb.mailbox.findMany({
    where: {
      role: { in: roles.map((r) => r.role) },
      ...(mailSource.only ? { id: { in: [...mailSource.only] } } : {}),
    },
    orderBy: { createdAt: 'asc' },
    select: { id: true, address: true, role: true, status: true },
  })
  return boxes.map((b) => ({
    ...b,
    role: b.role as 'client' | 'supplier',
    source: roles.find((r) => r.role === b.role)!.source,
  }))
}

const sinceOf = (job: StageJob) => new Date(Date.now() - job.monthsBack * 31 * 86_400_000)
const json = (v: unknown) => v as Prisma.InputJsonValue
/** A mailbox the backfill can read; disconnected, expired, revoked or still connecting pauses the stage. */
const live = (status: string) =>
  ['live', 'backfilling', 'behind', 'limit_reached', 'backfill_paused', 'resyncing'].includes(
    status
  )

// ── reading mail ────────────────────────────────────────────────────────────────────────────────────────

export async function mailBackfillPage(input: StagePageInput): Promise<StagePageResult> {
  const boxes = await jobMailboxes(input.job)
  let done = 0
  let total = 0
  let pending = false
  for (const b of boxes) {
    if (!live(b.status))
      return {
        done: input.stage.done,
        total: null,
        cursor: input.cursor,
        finished: false,
        blocked: 'mailbox',
      }
    const sync = await opsDb.mailboxSyncState.findUnique({
      where: { mailboxId: b.id },
      select: { backfillState: true },
    })
    const state = sync?.backfillState as BackfillState | null
    if (!state || state.months < input.job.monthsBack) {
      // The import's own exclusions travel with the backfill state. 'continue', not 'requested': the requested
      // handler would start the backfill again and drop them.
      await startBackfill(b.id, input.job.monthsBack, new Date(), {
        importExclusions: importExclusionsSchema.parse(input.job.exclusions ?? {}),
      })
      await emitEvent({
        name: 'ops/gmail.backfill.continue',
        data: { mailboxId: b.id },
      })
      pending = true
      continue
    }
    done += state.queued + state.skipped + state.alreadyStored
    total += Math.max(state.listed, state.queued + state.skipped + state.alreadyStored)
    if (state.phase !== 'done') pending = true
  }
  if (pending) return { done, total: total || null, cursor: null, finished: false, waitMs: 120_000 }
  // Listing is done, but each listed message is fetched by its own ops.gmail.message.fetch.backfill run in the bulk
  // lane, hours behind. Later stages read only stored mail, so the stage waits until the stored count stops growing.
  const stored = await storedBackfill(boxes.map((b) => b.id))
  const c = input.cursor as { stored?: number; since?: string } | null
  const grew = c?.stored === undefined || stored > c.stored
  const since = grew || !c?.since ? new Date().toISOString() : c.since
  if (Date.now() - Date.parse(since) < mailFetch.settledMs)
    return {
      done,
      total: total || null,
      cursor: { stored, since },
      finished: false,
      waitMs: 120_000,
    }
  return { done, total, cursor: null, finished: true }
}

/** How long the stored backfill count must stand still before the fetches count as finished (a test seam). */
export const mailFetch = { settledMs: 30 * 60_000 }

async function storedBackfill(mailboxIds: string[]): Promise<number> {
  return opsDb.mailMessage.count({ where: { mailboxId: { in: mailboxIds }, origin: 'backfill' } })
}

// ── thread digests ──────────────────────────────────────────────────────────────────────────────────────

type ThreadRow = {
  id: string
  mailboxId: string
  subject: string | null
  lastMessageAt: Date | null
  messages: Array<{
    id: string
    direction: string
    fromAddress: string
    fromName: string | null
    toAddresses: string[]
    ccAddresses: string[]
    subject: string | null
    bodyText: string | null
    snippet: string | null
    sentAt: Date
    attachments: Array<{ filename: string }>
  }>
}

async function threadsPage(
  mailboxIds: string[],
  since: Date,
  after: string | null,
  take = THREADS_PAGE
): Promise<ThreadRow[]> {
  return opsDb.mailThread.findMany({
    where: {
      mailboxId: { in: mailboxIds },
      lastMessageAt: { gte: since },
      ...(after ? { id: { gt: after } } : {}),
    },
    orderBy: { id: 'asc' },
    take,
    select: {
      id: true,
      mailboxId: true,
      subject: true,
      lastMessageAt: true,
      messages: {
        orderBy: { sentAt: 'asc' },
        take: 30,
        select: {
          id: true,
          direction: true,
          fromAddress: true,
          fromName: true,
          toAddresses: true,
          ccAddresses: true,
          subject: true,
          bodyText: true,
          snippet: true,
          sentAt: true,
          attachments: { select: { filename: true } },
        },
      },
    },
  })
}

const stripQuoted = (t: string) =>
  t
    .split('\n')
    .filter((l) => !l.trimStart().startsWith('>'))
    .join('\n')
    .split(/\n(?:On .{5,80} wrote:|-----Original Message-----|From: .+\nSent: )/)[0]!

export function threadDigest(t: ThreadRow, max = 8000): string {
  const parts = t.messages.slice(-6).map((m) => {
    const body = stripQuoted(m.bodyText ?? m.snippet ?? '')
      .trim()
      .slice(0, 1500)
    const files = m.attachments
      .map((a) => a.filename)
      .slice(0, 8)
      .join(', ')
    return `--- ${m.direction === 'outbound' ? 'SENT by the company' : 'RECEIVED'} ${m.sentAt.toISOString().slice(0, 10)}\nFrom: ${m.fromName ? `${m.fromName} ` : ''}<${m.fromAddress}>\nSubject: ${m.subject ?? ''}${files ? `\nAttachments: ${files}` : ''}\n\n${body}`
  })
  return parts.join('\n\n').slice(0, max)
}

const OWN = () => new Set([env().GOOGLE_WORKSPACE_DOMAIN.toLowerCase()])

function counterparts(t: ThreadRow, own: Set<string>): string[] {
  const all = t.messages.flatMap((m) => [m.fromAddress, ...m.toAddresses, ...m.ccAddresses])
  return [
    ...new Set(
      all
        .map((a) => bareAddress(a))
        .filter((a): a is string => !!a && !own.has(a.split('@')[1] ?? ''))
    ),
  ]
}

// ── companies ───────────────────────────────────────────────────────────────────────────────────────────

type DomainPayload = {
  name: string
  type: 'client' | 'supplier' | 'forwarder' | 'not_a_company'
  domains: string[]
  contacts: Array<{ name: string; email: string }>
  seen: { first: string | null; last: string | null }
  volume: { enquiries: number; rfqs: number; threads: number }
  threadIds: string[]
  signatures?: string[]
}

async function mergeCompany(
  jobId: string,
  source: ImportSourceKey,
  key: string,
  add: DomainPayload,
  personal: boolean
): Promise<void> {
  const existing = await opsDb.importCandidate.findUnique({
    where: {
      jobId_entity_sourceSystem_sourceKey: {
        jobId,
        entity: 'company',
        sourceSystem: source,
        sourceKey: key,
      },
    },
    select: { payload: true, status: true },
  })
  const prev = existing?.payload as DomainPayload | undefined
  const merged: DomainPayload = prev
    ? {
        ...prev,
        contacts: [
          ...prev.contacts,
          ...add.contacts.filter((c) => !prev.contacts.some((p) => p.email === c.email)),
        ].slice(0, 20),
        seen: {
          first: [prev.seen.first, add.seen.first].filter(Boolean).sort()[0] ?? null,
          last: [prev.seen.last, add.seen.last].filter(Boolean).sort().at(-1) ?? null,
        },
        volume: {
          enquiries: prev.volume.enquiries + add.volume.enquiries,
          rfqs: prev.volume.rfqs + add.volume.rfqs,
          threads:
            prev.volume.threads + add.threadIds.filter((t) => !prev.threadIds.includes(t)).length,
        },
        threadIds: [...new Set([...prev.threadIds, ...add.threadIds])].slice(-50),
      }
    : add
  await upsertCandidate({
    jobId,
    entity: 'company',
    sourceSystem: source,
    sourceKey: key,
    payload: json(merged),
    confidence: personal
      ? 'unsure'
      : importConfidence({ domainMatch: true, sourcesAgree: merged.volume.threads >= 3 ? 2 : 1 }),
  })
}

export async function mailCompaniesPage(input: StagePageInput): Promise<StagePageResult> {
  const boxes = await jobMailboxes(input.job)
  const c = (input.cursor as { after: string | null } | null) ?? { after: null }
  const rows = await threadsPage(
    boxes.map((b) => b.id),
    sinceOf(input.job),
    c.after
  )
  const own = OWN()
  for (const b of boxes) own.add(b.address.split('@')[1] ?? '')
  const exclusions = importExclusionsSchema.parse(input.job.exclusions ?? {})
  let skipped = 0
  const requests: BatchRequest[] = []
  for (const t of rows) {
    const box = boxes.find((b) => b.id === t.mailboxId)!
    const first = t.messages[0]
    if (
      first &&
      isExcluded(
        { from: first.fromAddress, to: first.toAddresses, cc: first.ccAddresses },
        exclusions
      ).excluded
    ) {
      skipped += 1
      continue
    }
    const people = counterparts(t, own)
    const byDomain = new Map<string, string[]>()
    for (const p of people) {
      const d = p.split('@')[1]!
      byDomain.set(isPersonalDomain(d) ? `person:${p}` : `domain:${d}`, [
        ...(byDomain.get(d) ?? []),
        p,
      ])
    }
    const when = t.messages.map((m) => m.sentAt.toISOString()).sort()
    for (const [key, emails] of byDomain) {
      const personal = key.startsWith('person:')
      const domain = personal ? key.slice(7).split('@')[1]! : key.slice(7)
      const names = t.messages
        .filter((m) => emails.includes(bareAddress(m.fromAddress) ?? ''))
        .map((m) => m.fromName)
        .filter((n): n is string => !!n)
      await mergeCompany(
        input.job.id,
        box.source,
        key,
        {
          name: personal
            ? (names[0] ?? key.slice(7))
            : domain.split('.').slice(0, -1).join('.') || domain,
          type: personal ? 'not_a_company' : box.role === 'client' ? 'client' : 'supplier',
          domains: personal ? [] : [domain],
          contacts: (personal ? emails : emails.slice(0, 5)).map((e) => ({
            name: names[0] ?? '',
            email: e,
          })),
          seen: { first: when[0] ?? null, last: when.at(-1) ?? null },
          volume: {
            enquiries: box.role === 'client' ? 1 : 0,
            rfqs: box.role === 'supplier' ? 1 : 0,
            threads: 1,
          },
          threadIds: [t.id],
        },
        personal
      )
    }
    requests.push({
      customId: customId('finding_companies', t.id),
      params: {
        model: P1.MODEL,
        // 600 cut a quarter of the 3-month import's answers off mid-JSON (2026-12-06): the signature and three
        // evidence quotes can each run to 400 characters.
        maxTokens: 1500,
        effort: 'low',
        system: P1.SYSTEM_PARTS,
        jsonSchema: schemaOf(P1.importClassifySchema),
        user: P1.importClassifyUser({ mailboxRole: box.role, thread: threadDigest(t) }),
      },
    })
  }
  const next = rows.length === THREADS_PAGE ? rows.at(-1)!.id : null
  const waitForBatch = await submitImportBatch(
    input.job.id,
    'finding_companies',
    'classify',
    P1.PROMPT_VERSION,
    requests
  )
  return {
    done: input.stage.done + rows.length,
    total: null,
    cursor: { after: next ?? rows.at(-1)?.id ?? c.after },
    finished: next === null,
    counters: { threadsRead: rows.length, skippedSenders: skipped },
    ...(waitForBatch ? { waitForBatch } : {}),
  }
}

// ── enquiries ───────────────────────────────────────────────────────────────────────────────────────────

const RFQ_WORDS =
  /\b(rfq|request for quot|quotation|please quote|enquiry|inquiry|price request|best price|offer)\b/i
const PO_WORDS = /\b(p\.?o\.?|lpo|purchase order|order confirmation|please proceed)\b/i
const LOST_WORDS =
  /\b(regret|not proceed|awarded to|lost|cancel(l)?ed the requirement|no longer required)\b/i

/** The status of a past client thread, read by code (board 119). Null when it is not an enquiry. */
export function threadStatus(t: Pick<ThreadRow, 'subject' | 'messages'>, now = Date.now()) {
  const quoteAt = t.messages.find(
    (m) =>
      m.direction === 'outbound' &&
      allIndusQ(
        `${m.subject ?? ''}\n${m.bodyText ?? ''}\n${m.attachments.map((a) => a.filename).join(' ')}`
      ).length
  )
  const after = quoteAt
    ? t.messages.filter((m) => m.direction === 'inbound' && m.sentAt > quoteAt.sentAt)
    : []
  const text = (m: ThreadRow['messages'][number]) =>
    `${m.subject ?? ''}\n${(m.bodyText ?? m.snippet ?? '').slice(0, 3000)}\n${m.attachments.map((a) => a.filename).join(' ')}`
  const asked = t.messages.some((m) => m.direction === 'inbound' && RFQ_WORDS.test(text(m)))
  if (!quoteAt) return asked ? { status: 'open' as const, poSeen: false } : null
  if (after.some((m) => PO_WORDS.test(text(m)))) return { status: 'won' as const, poSeen: true }
  if (after.some((m) => LOST_WORDS.test(text(m)))) return { status: 'lost' as const, poSeen: false }
  if (!after.length && now - quoteAt.sentAt.getTime() > NO_REPLY_DAYS * 86_400_000)
    return { status: 'no_reply' as const, poSeen: false }
  return { status: 'quoted' as const, poSeen: false }
}

export async function mailEnquiriesPage(input: StagePageInput): Promise<StagePageResult> {
  const boxes = (await jobMailboxes(input.job)).filter((b) => b.role === 'client')
  if (!boxes.length)
    return { done: input.stage.done, total: input.stage.done, cursor: null, finished: true }
  const c = (input.cursor as { after: string | null; named?: boolean } | null) ?? { after: null }
  // First page: one company-naming request per domain with signatures, from the classify results.
  if (!c.named) {
    const waitForBatch = await submitCompanyNaming(input.job.id)
    return {
      done: input.stage.done,
      total: null,
      cursor: { after: null, named: true },
      finished: false,
      ...(waitForBatch ? { waitForBatch } : {}),
    }
  }
  const rows = await threadsPage(
    boxes.map((b) => b.id),
    sinceOf(input.job),
    c.after,
    ENQUIRY_THREADS_PAGE
  )
  const own = OWN()
  for (const b of boxes) own.add(b.address.split('@')[1] ?? '')
  let made = 0
  const observations: Prisma.ExternalNumberObservationCreateManyInput[] = []
  const requests: BatchRequest[] = []
  for (const t of rows) {
    for (const m of t.messages.filter((x) => x.direction === 'outbound'))
      for (const n of allIndusQ(`${m.subject ?? ''}\n${m.bodyText ?? ''}`))
        observations.push({
          sequenceKey: 'quotation',
          formatted: n.canonical,
          value: BigInt(n.value),
          source: 'gmail_sent',
          sourceRef: `gmail:sales:${m.id}`,
          observedAt: m.sentAt,
        })
    const st = threadStatus(t)
    if (!st) continue
    const people = counterparts(t, own)
    const domain = people.map((p) => p.split('@')[1]!).find((d) => !isPersonalDomain(d))
    const indusQ = [
      ...new Set(
        t.messages.flatMap((m) =>
          allIndusQ(`${m.subject ?? ''}\n${m.bodyText ?? ''}`).map((n) => n.canonical)
        )
      ),
    ]
    await upsertCandidate({
      jobId: input.job.id,
      entity: 'enquiry',
      sourceSystem: 'gmail_sales',
      sourceKey: `gmail:sales:${t.id}`,
      payload: json({
        title: t.subject ?? 'Past enquiry',
        clientRef: null,
        date: t.messages[0]?.sentAt.toISOString() ?? null,
        companyKey: domain ? `domain:${domain}` : null,
        indusQ,
        lines: [],
        status: st.status,
        poSeen: st.poSeen,
        threadId: t.id,
        messages: t.messages.length,
      }),
      evidence: json({ sources: ['mail'] }),
      confidence: importConfidence({
        domainMatch: !!domain,
        poOrInvoiceSeen: st.poSeen,
        sourcesAgree: indusQ.length ? 2 : 1,
      }),
    })
    made += 1
    requests.push({
      customId: customId('finding_enquiries', t.id),
      params: {
        model: P3.MODEL,
        maxTokens: 4000,
        effort: 'medium',
        system: P3.SYSTEM_PARTS,
        jsonSchema: schemaOf(P3.importEnquirySchema),
        user: P3.importEnquiryUser({ thread: threadDigest(t, 12_000) }),
      },
    })
  }
  if (observations.length)
    await opsDb.externalNumberObservation.createMany({ data: observations, skipDuplicates: true })
  const next = rows.length === ENQUIRY_THREADS_PAGE ? rows.at(-1)!.id : null
  const waitForBatch = await submitImportBatch(
    input.job.id,
    'finding_enquiries',
    'enquiry',
    P3.PROMPT_VERSION,
    requests
  )
  return {
    done: input.stage.done + rows.length,
    total: null,
    cursor: { after: next ?? rows.at(-1)?.id ?? c.after, named: true },
    finished: next === null,
    counters: { enquiriesFound: made, sentObservations: observations.length },
    ...(waitForBatch ? { waitForBatch } : {}),
  }
}

// ── attachments ─────────────────────────────────────────────────────────────────────────────────────────

export async function mailAttachmentsPage(input: StagePageInput): Promise<StagePageResult> {
  const boxes = (await jobMailboxes(input.job)).filter((b) => b.role === 'client')
  if (!boxes.length)
    return { done: input.stage.done, total: input.stage.done, cursor: null, finished: true }
  const c = (input.cursor as { after: string | null } | null) ?? { after: null }
  const rows = await opsDb.mailAttachment.findMany({
    where: {
      message: {
        mailboxId: { in: boxes.map((b) => b.id) },
        direction: 'outbound',
        sentAt: { gte: sinceOf(input.job) },
      },
      filename: { contains: 'Q', mode: 'insensitive' },
      ...(c.after ? { id: { gt: c.after } } : {}),
    },
    orderBy: { id: 'asc' },
    take: 500,
    select: { id: true, filename: true, message: { select: { id: true, sentAt: true } } },
  })
  const observations = rows.flatMap((a) =>
    allIndusQ(a.filename).map((n) => ({
      sequenceKey: 'quotation',
      formatted: n.canonical,
      value: BigInt(n.value),
      source: 'gmail_sent' as const,
      sourceRef: `gmail:sales:${a.message.id}`,
      observedAt: a.message.sentAt,
    }))
  )
  if (observations.length)
    await opsDb.externalNumberObservation.createMany({ data: observations, skipDuplicates: true })
  const next = rows.length === 500 ? rows.at(-1)!.id : null
  return {
    done: input.stage.done + rows.length,
    total: null,
    cursor: { after: next },
    finished: next === null,
    counters: { attachmentsRead: rows.length },
  }
}

// ── Batches ─────────────────────────────────────────────────────────────────────────────────────────────

/** Test seam: the Batches transport (null without the API key: the code-only path still makes candidates). */
export const mailBatches: { transport?: () => BatchTransport | null } = {}
const transport = () => (mailBatches.transport ?? assistantBatchTransport)()

function schemaOf(schema: z.ZodType): Record<string, unknown> {
  return z.toJSONSchema(schema) as Record<string, unknown>
}

async function submitImportBatch(
  jobId: string,
  stage: OpenBatch['stage'],
  task: string,
  promptVersion: string,
  requests: BatchRequest[]
): Promise<string | null> {
  const t = transport()
  if (!t || !requests.length) return null
  const out = await submitBatch({
    requests,
    purpose: task === 'classify' ? 'classify' : 'extract',
    ledger: importLedger(jobId),
    transport: t,
  })
  if (!out.ok) return null
  await recordOpenBatch(jobId, {
    batchId: out.batchId,
    stage,
    reservationId: out.reservationId,
    promptVersion,
    submittedAt: new Date().toISOString(),
    task,
  })
  await emitEvent({
    name: IMPORT_BATCH_SUBMITTED,
    id: `import-batch:${out.batchId}`,
    data: { jobId, batchId: out.batchId },
  })
  return out.batchId
}

/**
 * The domain candidates of a job grouped by domain. A domain seen in both mailboxes has a candidate per mailbox
 * (gmail_sales, gmail_purchase), and a batch refuses two requests with the same custom id, so naming asks once per
 * domain with the signatures of every candidate and writes the answer to all of them.
 */
async function domainGroups(jobId: string) {
  const rows = await opsDb.importCandidate.findMany({
    where: { jobId, entity: 'company', status: 'pending', sourceKey: { startsWith: 'domain:' } },
    select: { id: true, sourceKey: true, payload: true },
    orderBy: { id: 'asc' },
  })
  const groups = new Map<string, Array<{ id: string; payload: DomainPayload }>>()
  for (const r of rows) {
    const domain = r.sourceKey.slice(7)
    groups.set(domain, [
      ...(groups.get(domain) ?? []),
      { id: r.id, payload: r.payload as DomainPayload },
    ])
  }
  return groups
}

const signaturesOf = (cands: Array<{ payload: DomainPayload }>) =>
  [...new Set(cands.flatMap((c) => c.payload.signatures ?? []))].slice(0, 8)

async function submitCompanyNaming(jobId: string): Promise<string | null> {
  const requests = [...(await domainGroups(jobId))]
    .map(([domain, cands]) => ({ domain, signatures: signaturesOf(cands) }))
    .filter((r) => r.signatures.length)
    .map((r) => ({
      customId: customId('finding_enquiries', `co-${r.domain}`),
      params: {
        model: P2.MODEL,
        maxTokens: 300,
        effort: 'low' as const,
        system: P2.SYSTEM_PARTS,
        jsonSchema: schemaOf(P2.importCompanySchema),
        user: P2.importCompanyUser({ domain: r.domain, snippets: r.signatures }),
      },
    }))
  return submitImportBatch(jobId, 'finding_enquiries', 'company', P2.PROMPT_VERSION, requests)
}

/** A quote the model returned must appear in the thread, or it is not evidence. */
const verbatim = (quote: string | null | undefined, text: string) =>
  !!quote && text.replace(/\s+/g, ' ').includes(quote.replace(/\s+/g, ' ').trim())

async function threadText(threadId: string): Promise<string> {
  const ms = await opsDb.mailMessage.findMany({
    where: { threadId },
    select: { subject: true, bodyText: true, snippet: true },
  })
  return ms.map((m) => `${m.subject ?? ''}\n${m.bodyText ?? m.snippet ?? ''}`).join('\n')
}

registerBatchCheck(async (b) => {
  const t = transport()
  if (!t) return 'ended'
  return (await t.retrieve(b.batchId)).status === 'ended' ? 'ended' : 'in_progress'
})

registerBatchResultHandler('classify', async (jobId, b) => {
  const t = transport()
  if (!t) return { handled: 0 }
  const out = await fetchBatchResults({
    batchId: b.batchId,
    reservationId: b.reservationId,
    purpose: 'classify',
    promptVersion: b.promptVersion,
    zod: P1.importClassifySchema,
    ledger: importLedger(jobId),
    transport: t,
  })
  let handled = 0
  for (const r of out.results ?? []) {
    if (!r.ok) continue
    const threadId = threadIdOfCustomId(r.customId)
    if (!threadId) continue
    const text = await threadText(threadId)
    const sig = verbatim(r.data.counterpart.signatureQuote, text)
      ? r.data.counterpart.signatureQuote
      : null
    const cands = await opsDb.importCandidate.findMany({
      where: {
        jobId,
        entity: 'company',
        status: 'pending',
        payload: { path: ['threadIds'], array_contains: [threadId] },
      },
      select: { id: true, payload: true, sourceKey: true },
    })
    for (const c of cands) {
      const p = c.payload as DomainPayload
      const type =
        r.data.counterpart.type !== 'unknown' && !c.sourceKey.startsWith('person:')
          ? r.data.counterpart.type
          : p.type
      await opsDb.importCandidate.update({
        where: { id: c.id },
        data: {
          payload: json({
            ...p,
            type,
            signatures: [...new Set([...(p.signatures ?? []), ...(sig ? [sig] : [])])].slice(0, 8),
          }),
          evidence: json(
            r.data.evidence
              .filter((e) => verbatim(e.quote, text))
              .map((e) => e.quote)
              .slice(0, 3)
          ),
          ...(sig && !c.sourceKey.startsWith('person:') ? { confidence: 'sure' } : {}),
        },
      })
    }
    handled += 1
  }
  return { handled }
})

registerBatchResultHandler('company', async (jobId, b) => {
  const t = transport()
  if (!t) return { handled: 0 }
  const out = await fetchBatchResults({
    batchId: b.batchId,
    reservationId: b.reservationId,
    purpose: 'extract',
    promptVersion: b.promptVersion,
    zod: P2.importCompanySchema,
    ledger: importLedger(jobId),
    transport: t,
  })
  // The custom id carries a hash of `co-<domain>`: match it against the job's pending domain candidates, all of
  // them when the domain was read from both mailboxes.
  const byHash = new Map(
    [...(await domainGroups(jobId))].map(([domain, cands]) => [
      sourceKeyHash(`co-${domain}`),
      cands,
    ])
  )
  let handled = 0
  for (const r of out.results ?? []) {
    if (!r.ok) continue
    const hash = hashOfCustomId(r.customId)
    const cands = hash ? byHash.get(hash) : undefined
    if (!cands) continue
    // The name is kept only when the quote it came from is one of the signatures read from the mail.
    const quote = r.data.quote.trim()
    if (!signaturesOf(cands).some((s) => s.includes(quote) || quote.includes(s.trim()))) continue
    for (const c of cands)
      await opsDb.importCandidate.update({
        where: { id: c.id },
        data: {
          payload: json({
            ...c.payload,
            name: r.data.name,
            country: r.data.country,
            type: r.data.type,
          }),
        },
      })
    handled += 1
  }
  return { handled }
})

const QTY = /(\d+(?:[.,]\d+)?)\s*([A-Za-z]{1,8})?/

registerBatchResultHandler('enquiry', async (jobId, b) => {
  const t = transport()
  if (!t) return { handled: 0 }
  const out = await fetchBatchResults({
    batchId: b.batchId,
    reservationId: b.reservationId,
    purpose: 'extract',
    promptVersion: b.promptVersion,
    zod: P3.importEnquirySchema,
    ledger: importLedger(jobId),
    transport: t,
  })
  let handled = 0
  for (const r of out.results ?? []) {
    if (!r.ok) continue
    const threadId = threadIdOfCustomId(r.customId)
    if (!threadId) continue
    const text = await threadText(threadId)
    const lines = r.data.lines
      .filter((l) => verbatim(l.quote, text))
      .map((l, i) => {
        const q =
          l.quantityQuote && verbatim(l.quantityQuote, text) ? QTY.exec(l.quantityQuote) : null
        return {
          position: i + 1,
          description: l.description,
          ...(l.partNumberQuote && verbatim(l.partNumberQuote, text)
            ? { partNumber: l.partNumberQuote.trim() }
            : {}),
          ...(q ? { qty: q[1]!.replace(',', '.'), ...(q[2] ? { uom: q[2] } : {}) } : {}),
          quote: l.quote,
        }
      })
    const c = await opsDb.importCandidate.findFirst({
      where: { jobId, entity: 'enquiry', sourceKey: `gmail:sales:${threadId}`, status: 'pending' },
      select: { id: true, payload: true },
    })
    if (!c) continue
    const ref =
      r.data.clientRefQuote && verbatim(r.data.clientRefQuote, text)
        ? r.data.clientRefQuote.trim()
        : null
    await opsDb.importCandidate.update({
      where: { id: c.id },
      data: {
        payload: json({ ...(c.payload as object), lines, ...(ref ? { clientRef: ref } : {}) }),
      },
    })
    handled += 1
  }
  return { handled }
})

export const MAIL_PARTS: {
  reading: StagePart
  companies: StagePart
  enquiries: StagePart
  attachments: StagePart
} = {
  reading: {
    name: 'mail · backfill',
    sources: ['gmail_sales', 'gmail_purchase'],
    run: mailBackfillPage,
  },
  companies: {
    name: 'mail · companies',
    sources: ['gmail_sales', 'gmail_purchase'],
    run: mailCompaniesPage,
  },
  enquiries: { name: 'mail · enquiries', sources: ['gmail_sales'], run: mailEnquiriesPage },
  attachments: {
    name: 'mail · sent attachments',
    sources: ['gmail_sales'],
    run: mailAttachmentsPage,
  },
}
