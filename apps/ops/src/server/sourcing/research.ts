import 'server-only'
import { createHash } from 'node:crypto'
import {
  BriefNotSafeError,
  buildBrief,
  extractCandidates,
  fetchContacts,
  fetchEvidencePages,
  IdentifierInQueryError,
  runSweep,
  SourceTexts,
  type BriefLine,
  type CheckedCandidate,
  type EquivalentsPolicy,
  type ExecutedQuery,
  type NotedCandidate,
  type AiLedger,
  type PageFetcher,
  type Transport,
} from '@indus/ops-ai'
import {
  capState,
  matchDirectory,
  planSubCaps,
  priorityFor,
  riskFlags,
  type Evidence,
  type FoundContact,
  type KnownCompany,
  type ResearchRegion,
} from '@indus/ops-core'
import { opsDb, Prisma, type $Enums } from '@indus/ops-db'
import { SafeError } from '../../lib/safe-message'
import { aiLedger } from '../assistant/ai-ledger'
import { requestActionQuietly } from '../assistant/request'
import { bumpCounters, recordCounterKey } from '../assistant/live-counter'
import { assistantTransport } from '../assistant/model'
import * as extractPrompt from '../assistant/prompts/research-extract.v1'
import * as sweepPrompt from '../assistant/prompts/research-sweep.v1'
import { writeTracked } from '../assistant/write-tracked'
import { clientDenyTerms } from '../identity/facts'
import { raiseNotification } from '../notify/raise'
import { getSetting, getSettings } from '../settings/get'
import { sentDescriptionOf } from './draft-rfq'
import { safePageFetcher } from './page-fetch'

/**
 * Supplier research (S13-T02, boards 122–127): a run per enquiry, a sweep per (trade group × region) in the regions
 * order, candidates recorded as the model finds them, then extracted, verified on the supplier's own pages, and
 * prioritised. Spend is capped per enquiry (research.cap) with per-group sub-caps recomputed before every sweep;
 * the Owner may allow the extra once. Stop takes effect before the next model turn; resume re-queues from a region.
 *
 * No database transaction is ever open across a model call or a fetch (ADR-04): every write here is a short query
 * or a short transaction of its own.
 */
export const RESEARCH_REQUESTED = 'ops/research.requested' as const
export const RESEARCH_STOP_REQUESTED = 'ops/research.stop.requested' as const

export type SweepStatus =
  'queued' | 'running' | 'done' | 'stopped' | 'budget_reached' | 'failed' | 'skipped_cached'

/** The live key the run page (123) and the suppliers tab (122) follow. */
export function researchLiveKey(enquiryRef: string) {
  return recordCounterKey(`${enquiryRef}.research`)
}

type Actor = { kind: $Enums.ActorKind; id?: string | null }
type Tx = Prisma.TransactionClient

// ── Briefs ───────────────────────────────────────────────────────────────────────────────────────

export interface GroupBrief {
  groupId: string
  name: string
  briefText: string
  signature: string
}

function groupPolicy(policies: readonly $Enums.EquivalentsPolicy[]): EquivalentsPolicy {
  if (policies.includes('exact_only')) return 'exact_only'
  if (policies.length && policies.every((p) => p === 'equivalents_allowed'))
    return 'equivalents_allowed'
  return 'unknown'
}

/** The briefs for the chosen groups, each checked against the client deny list; any hit refuses the whole run. */
export async function buildGroupBriefs(
  enquiryId: string,
  groupIds: readonly string[]
): Promise<GroupBrief[]> {
  const [groups, deny] = await Promise.all([
    opsDb.tradeGroup.findMany({
      where: { enquiryId, id: { in: [...groupIds] } },
      orderBy: { position: 'asc' },
      select: {
        id: true,
        name: true,
        lines: {
          where: { cancelledAt: null },
          orderBy: { no: 'asc' },
          select: {
            no: true,
            description: true,
            qty: true,
            uom: true,
            requestedMake: true,
            clientPartNo: true,
            clientItemCode: true,
            equivalentsPolicy: true,
            doNotOfferPartNos: true,
            part: { select: { partNo: true } },
          },
        },
      },
    }),
    clientDenyTerms(enquiryId),
  ])
  if (groups.length !== groupIds.length)
    throw new SafeError('One of those groups is no longer on this enquiry.')
  return groups.map((g) => {
    const lines: BriefLine[] = g.lines.map((l) => ({
      lineNo: l.no,
      partNumber: l.part?.partNo ?? null,
      description: sentDescriptionOf(l.description, [l.clientPartNo, l.clientItemCode], ''),
      qty: Number(l.qty.toString()).toString(),
      uom: l.uom,
      make: l.requestedMake?.trim() || null,
    }))
    try {
      const b = buildBrief({
        groupName: g.name,
        lines,
        policy: groupPolicy(g.lines.map((l) => l.equivalentsPolicy)),
        doNotOffer: [...new Set(g.lines.flatMap((l) => l.doNotOfferPartNos))],
        deny: deny.terms,
      })
      return { groupId: g.id, name: g.name, briefText: b.text, signature: b.signature }
    } catch (e) {
      if (e instanceof BriefNotSafeError)
        throw new SafeError(
          `The brief for ${g.name} would name the client (${e.findings.map((f) => f.kind.replace('_', ' ')).join(', ')}). Edit the lines first.`
        )
      throw e
    }
  })
}

// ── Starting, stopping, resuming, extending ──────────────────────────────────────────────────────

/** What a run is created with, read before its transaction (no read through the pool inside it). */
export interface RunSettings {
  capUsd: string
  regions: string[]
  minSweepUsd: string
}

export async function researchRunSettings(): Promise<RunSettings> {
  const [cap, regions, limits] = await getSettings([
    'research.cap',
    'research.regions',
    'research.limits',
  ] as const)
  return {
    capUsd: cap.perEnquiryUsd.toFixed(6),
    regions: [...regions.order],
    minSweepUsd: limits.minSweepUsd.toFixed(6),
  }
}

/** Creates the run and its queued sweeps. Called inside the caller's transaction; reads nothing else; sends nothing. */
export async function createResearchRun(
  tx: Tx,
  i: {
    enquiryId: string
    briefs: readonly GroupBrief[]
    settings: RunSettings
    startedById: string | null
    actionId: string | null
    actor: Actor
  }
): Promise<{ runId: string }> {
  const { capUsd } = i.settings
  const plan = planSubCaps({
    capUsd,
    extraAllowanceUsd: '0',
    spentUsd: '0',
    minSweepUsd: i.settings.minSweepUsd,
    groups: i.briefs.map((b) => ({ id: b.groupId, remainingRegions: i.settings.regions.length })),
  })
  const run = await tx.researchRun.create({
    data: {
      enquiryId: i.enquiryId,
      status: 'queued',
      briefs: i.briefs as unknown as Prisma.InputJsonValue,
      regionsOrder: i.settings.regions,
      capUsd,
      startedById: i.startedById,
      actionId: i.actionId,
      groupIds: i.briefs.map((b) => b.groupId),
    },
    select: { id: true },
  })
  await tx.researchSweep.createMany({
    data: i.briefs.flatMap((b) =>
      i.settings.regions.map((region) => ({
        runId: run.id,
        enquiryId: i.enquiryId,
        tradeGroupId: b.groupId,
        region,
        subCapUsd: plan.get(b.groupId)?.sweepCapUsd ?? '0',
        signature: b.signature,
      }))
    ),
  })
  await writeTracked(
    tx,
    {
      actor: i.actor,
      actionId: i.actionId,
      enquiryId: i.enquiryId,
      subjectType: 'research_run',
      subjectId: run.id,
      changes: [
        {
          field: 'research',
          before: null,
          after: `${i.briefs.length} group${i.briefs.length === 1 ? '' : 's'} · cap USD ${capUsd.slice(0, -4)}`,
          kind: 'decision',
        },
      ],
    },
    async () => undefined
  )
  return { runId: run.id }
}

export function researchRequestedEvent(runId: string, enquiryId: string, attempt = 0) {
  return {
    name: RESEARCH_REQUESTED,
    id: `research:${runId}:${attempt}`,
    data: { runId, enquiryId },
  }
}

async function enquiryRef(enquiryId: string): Promise<string> {
  const e = await opsDb.enquiry.findUniqueOrThrow({
    where: { id: enquiryId },
    select: { ref: true },
  })
  return e.ref
}

/** A person clicked Find suppliers (board 122): the click is the approval. Returns the run id; sends the event. */
export async function startResearchRun(i: {
  enquiryId: string
  groupIds: readonly string[]
  startedById: string
  emit: (e: ReturnType<typeof researchRequestedEvent>) => Promise<unknown>
}): Promise<{ runId: string }> {
  if (!i.groupIds.length) throw new SafeError('Choose at least one group.')
  const briefs = await buildGroupBriefs(i.enquiryId, i.groupIds)
  const running = await opsDb.researchRun.findFirst({
    where: { enquiryId: i.enquiryId, status: { in: ['queued', 'running'] } },
    select: { id: true },
  })
  if (running) throw new SafeError('A search is already running for this enquiry.')
  const settings = await researchRunSettings()
  const { runId } = await opsDb.$transaction((tx) =>
    createResearchRun(tx, {
      enquiryId: i.enquiryId,
      briefs,
      settings,
      startedById: i.startedById,
      actionId: null,
      actor: { kind: 'user', id: i.startedById },
    })
  )
  await bumpCounters([researchLiveKey(await enquiryRef(i.enquiryId))])
  try {
    await i.emit(researchRequestedEvent(runId, i.enquiryId))
  } catch {
    // Never leave a run queued that nothing will pick up.
    await opsDb.researchRun.update({
      where: { id: runId },
      data: {
        status: 'failed',
        endedAt: new Date(),
        stoppedReason: 'The search could not be started',
      },
    })
    throw new SafeError('The search could not be started. Try again in a minute.')
  }
  await requestEquivalentsQuestions(i.enquiryId, i.groupIds)
  return { runId }
}

/**
 * S13-T06 (board 125): a line that names a brand, with no decision on equivalents yet, gets the decide_equivalent
 * card (always asks) when research starts for its group. Quietly: a card that cannot be queued is asked again next
 * time research starts.
 */
export async function requestEquivalentsQuestions(
  enquiryId: string,
  groupIds: readonly string[]
): Promise<number> {
  const lines = await opsDb.enquiryLine.findMany({
    where: {
      enquiryId,
      tradeGroupId: { in: [...groupIds] },
      cancelledAt: null,
      equivalentsPolicy: 'unknown',
      OR: [{ requestedMake: { not: null } }, { part: { brand: { not: '' } } }],
    },
    select: { id: true, updatedAt: true },
  })
  let n = 0
  for (const l of lines)
    if (
      await requestActionQuietly({
        actionKey: 'decide_equivalent',
        subjectType: 'enquiry_line',
        subjectId: l.id,
        enquiryId,
        trigger: 'research.started',
        origin: 'live',
        sourceVersion: `brand:${l.updatedAt.getTime()}`,
      })
    )
      n++
  return n
}

export async function stopResearchRun(runId: string, userId: string): Promise<void> {
  const run = await opsDb.researchRun.findUniqueOrThrow({
    where: { id: runId },
    select: { enquiryId: true, status: true, enquiry: { select: { ref: true } } },
  })
  if (run.status !== 'queued' && run.status !== 'running') return
  await opsDb.$transaction((tx) =>
    writeTracked(
      tx,
      {
        actor: { kind: 'user', id: userId },
        enquiryId: run.enquiryId,
        subjectType: 'research_run',
        subjectId: runId,
        changes: [{ field: 'stopRequestedAt', before: null, after: 'stop', kind: 'decision' }],
      },
      (t) =>
        t.researchRun.updateMany({
          where: { id: runId, stopRequestedAt: null },
          data: { stopRequestedAt: new Date(), stopRequestedById: userId },
        })
    )
  )
  await bumpCounters([researchLiveKey(run.enquiry.ref)])
}

/** Re-queues every sweep that did not finish, from `fromRegion` on, and clears the stop flag. */
export async function resumeResearchRun(
  runId: string,
  fromRegion: ResearchRegion,
  userId: string,
  emit: (e: ReturnType<typeof researchRequestedEvent>) => Promise<unknown>
): Promise<void> {
  const run = await opsDb.researchRun.findUniqueOrThrow({
    where: { id: runId },
    select: {
      enquiryId: true,
      status: true,
      regionsOrder: true,
      enquiry: { select: { ref: true } },
    },
  })
  if (run.status === 'queued' || run.status === 'running')
    throw new SafeError('This search is still running.')
  const from = run.regionsOrder.indexOf(fromRegion)
  if (from < 0) throw new SafeError('That region is not part of this search.')
  const regions = run.regionsOrder.slice(from)
  let attempt = 0
  await opsDb.$transaction(async (tx) => {
    const r = await tx.researchSweep.updateMany({
      where: { runId, region: { in: regions }, status: { in: ['stopped', 'queued', 'failed'] } },
      data: { status: 'queued', error: null },
    })
    if (r.count === 0) throw new SafeError('Nothing is left to search from there.')
    attempt = await tx.researchSweep.count({ where: { runId } })
    await writeTracked(
      tx,
      {
        actor: { kind: 'user', id: userId },
        enquiryId: run.enquiryId,
        subjectType: 'research_run',
        subjectId: runId,
        changes: [{ field: 'status', before: run.status, after: 'queued', kind: 'decision' }],
        note: `Resume from ${fromRegion}`,
      },
      (t) =>
        t.researchRun.update({
          where: { id: runId },
          data: {
            status: 'queued',
            stopRequestedAt: null,
            stopRequestedById: null,
            resumeFromRegion: fromRegion,
            endedAt: null,
            stoppedReason: null,
          },
        })
    )
  })
  await bumpCounters([researchLiveKey(run.enquiry.ref)])
  await emit(researchRequestedEvent(runId, run.enquiryId, Date.now() + attempt))
}

/**
 * "Allow USD 3 more for this enquiry" (board 127): Owner only, once per run without a reason; a second extension
 * needs a typed reason. Re-queues the sweeps the cap stopped.
 */
export async function extendResearchCap(
  runId: string,
  user: { id: string; role: string },
  reason: string | null,
  emit: (e: ReturnType<typeof researchRequestedEvent>) => Promise<unknown>
): Promise<{ extraAllowanceUsd: string }> {
  if (user.role !== 'owner') throw new SafeError('Only the Owner can allow more research spend.')
  const [run, cap] = await Promise.all([
    opsDb.researchRun.findUniqueOrThrow({
      where: { id: runId },
      select: {
        enquiryId: true,
        status: true,
        extraAllowanceUsd: true,
        enquiry: { select: { ref: true } },
      },
    }),
    getSetting('research.cap'),
  ])
  if (run.status === 'queued' || run.status === 'running')
    throw new SafeError('This search is still running.')
  const already = run.extraAllowanceUsd.greaterThan(0)
  if (already && (!reason || reason.trim().length < 5))
    throw new SafeError('A second extension needs a reason (at least 5 characters).')
  const next = run.extraAllowanceUsd.plus(cap.allowMoreUsd).toFixed(6)
  await opsDb.$transaction(async (tx) => {
    await writeTracked(
      tx,
      {
        actor: { kind: 'user', id: user.id },
        enquiryId: run.enquiryId,
        subjectType: 'research_run',
        subjectId: runId,
        changes: [
          {
            field: 'extraAllowanceUsd',
            before: run.extraAllowanceUsd.toFixed(6),
            after: next,
            kind: 'money',
          },
        ],
        note: reason?.trim() || null,
      },
      (t) =>
        t.researchRun.update({
          where: { id: runId },
          data: { extraAllowanceUsd: next, status: 'queued', endedAt: null, stoppedReason: null },
        })
    )
    await tx.researchSweep.updateMany({
      where: { runId, status: 'budget_reached' },
      data: { status: 'queued' },
    })
  })
  await bumpCounters([researchLiveKey(run.enquiry.ref)])
  await emit(researchRequestedEvent(runId, run.enquiryId, Date.now()))
  return { extraAllowanceUsd: next }
}

// ── Candidates ───────────────────────────────────────────────────────────────────────────────────

export async function knownSuppliers(): Promise<KnownCompany[]> {
  const rows = await opsDb.company.findMany({
    where: { isSupplier: true, mergedIntoId: null },
    select: {
      id: true,
      name: true,
      website: true,
      domains: true,
      country: true,
      phone: true,
      contacts: { where: { archivedAt: null }, select: { phone: true } },
    },
  })
  return rows.map((r) => ({
    companyId: r.id,
    name: r.name,
    website: r.website,
    domains: r.domains,
    country: r.country,
    phones: [r.phone, ...r.contacts.map((c) => c.phone)].filter((p): p is string => !!p),
  }))
}

/**
 * The note_candidate tool, server side: one row per (sweep, name), idempotent; a directory duplicate is recorded as
 * merged with the company it duplicates, so the model can move on.
 */
export async function recordCandidate(
  sweep: { id: string; runId: string; tradeGroupId: string; region: string; enquiryRef: string },
  noted: NotedCandidate,
  known: readonly KnownCompany[]
): Promise<{ recorded: boolean; alreadyKnown: boolean }> {
  const dup = matchDirectory(
    {
      name: noted.name,
      website: noted.website,
      country: noted.country?.toUpperCase() ?? null,
      phones: [],
    },
    known
  )
  const r = await opsDb.researchCandidate.createMany({
    data: [
      {
        runId: sweep.runId,
        sweepId: sweep.id,
        tradeGroupId: sweep.tradeGroupId,
        name: noted.name.trim(),
        country: noted.country?.toUpperCase() ?? null,
        city: noted.city,
        typeGuess: noted.typeGuess,
        listsText: noted.listsText,
        region: noted.regionFound,
        status: dup ? 'merged' : 'found',
        dedupeCompanyId: dup?.companyId ?? null,
        companyId: dup?.companyId ?? null,
        contacts: [],
        sourceUrls: [...new Set(noted.evidence.map((e) => e.url))],
        evidence: noted.evidence.map((e) => ({ ...e, verified: false })) as Prisma.InputJsonValue,
        facts: {
          website: noted.website,
          possibleContactPages: noted.possibleContactPages,
        } as Prisma.InputJsonValue,
      },
    ],
    skipDuplicates: true,
  })
  if (r.count) {
    await opsDb.researchSweep.update({
      where: { id: sweep.id },
      data: { candidatesFound: { increment: 1 } },
    })
    await bumpCounters([researchLiveKey(sweep.enquiryRef)])
  }
  return { recorded: r.count > 0, alreadyKnown: !!dup }
}

interface CandidateFacts {
  website?: string | null
  possibleContactPages?: string[]
  exactPart?: boolean
  authorised?: boolean
  localStock?: boolean
  unbranded?: boolean
  verdict?: string
  namedContacts?: { kind: 'email' | 'phone' | 'person'; value: string; url: string }[]
  marketplaceUrls?: string[]
  riskSignals?: { kind: string; url: string; quote: string }[]
}

/** Writes what the extraction found onto the noted rows (matched by name), and any extracted-only row it adds. */
export async function applyExtraction(
  sweep: { id: string; runId: string; tradeGroupId: string; region: string },
  candidates: readonly CheckedCandidate[]
): Promise<number> {
  let n = 0
  for (const c of candidates) {
    const facts: CandidateFacts = {
      website: c.website,
      possibleContactPages: c.possibleContactPages,
      exactPart: c.exactPart,
      authorised: c.authorised,
      localStock: c.localStock,
      unbranded: c.unbranded,
      verdict: c.verdict,
      namedContacts: c.namedContacts,
      marketplaceUrls: c.marketplaceUrls,
      riskSignals: c.riskSignals,
    }
    const evidence = [
      ...c.verifiedEvidence.map((e) => ({ ...e, verified: true })),
      ...c.pendingEvidence.map((e) => ({ ...e, verified: false })),
    ]
    const existing = await opsDb.researchCandidate.findFirst({
      where: { sweepId: sweep.id, name: { equals: c.name.trim(), mode: 'insensitive' } },
      select: { id: true, status: true },
    })
    const data = {
      typeGuess: c.type,
      listsText: c.lists,
      reason: c.verdict,
      shipsToUae: c.shipsToUae,
      city: c.city,
      country: c.country?.toUpperCase() ?? null,
      evidence: evidence as Prisma.InputJsonValue,
      sourceUrls: [...new Set(evidence.map((e) => e.url))],
      facts: facts as Prisma.InputJsonValue,
    }
    if (existing) {
      await opsDb.researchCandidate.update({ where: { id: existing.id }, data })
    } else {
      await opsDb.researchCandidate.createMany({
        data: [
          {
            runId: sweep.runId,
            sweepId: sweep.id,
            tradeGroupId: sweep.tradeGroupId,
            name: c.name.trim(),
            region: sweep.region,
            contacts: [],
            ...data,
          },
        ],
        skipDuplicates: true,
      })
    }
    n++
  }
  return n
}

type StoredEvidence = Evidence & { verified: boolean }

/**
 * Verify one candidate (board 124): fetch its own pages (contacts, evidence), re-check pending quotes against them,
 * compute risk flags and priority. No checkable evidence → rejected (never shown). No own site → marketplace only.
 * No verified contact → directory only. Otherwise verified.
 */
export async function verifyCandidate(
  candidateId: string,
  deps: { fetchPage?: PageFetcher; now?: () => Date } = {}
): Promise<$Enums.CandidateStatus> {
  const c = await opsDb.researchCandidate.findUniqueOrThrow({
    where: { id: candidateId },
    select: {
      id: true,
      status: true,
      name: true,
      typeGuess: true,
      evidence: true,
      facts: true,
      run: { select: { enquiry: { select: { ref: true } } } },
    },
  })
  if (c.status !== 'found') return c.status
  const [limits, grey] = await getSettings(['research.limits', 'research.grey_market'] as const)
  const facts = (c.facts ?? {}) as CandidateFacts
  const evidence = (c.evidence ?? []) as unknown as StoredEvidence[]
  await opsDb.researchCandidate.update({ where: { id: c.id }, data: { status: 'verifying' } })

  let contacts: FoundContact[] = []
  let pageSources = new SourceTexts()
  let unreachable = false
  if (facts.website) {
    const r = await fetchContacts({
      website: facts.website,
      pages: facts.possibleContactPages ?? [],
      evidenceUrls: evidence.filter((e) => !e.verified).map((e) => e.url),
      named: facts.namedContacts ?? [],
      userAgent: limits.userAgent,
      pageCap: limits.contactPageCap,
      fetchPage: deps.fetchPage ?? safePageFetcher(),
      ...(deps.now ? { now: deps.now } : {}),
    })
    contacts = r.contacts
    pageSources = r.sources
    // Board 127 "Sources unreachable": nothing could be read (failed, or closed to us by robots.txt).
    unreachable = r.pages.length > 0 && !r.pages.some((x) => x.outcome === 'ok')
  } else {
    contacts = (facts.namedContacts ?? []).map((n) => ({
      kind: n.kind,
      value: n.value,
      verification: 'directory_only' as const,
      sourceUrl: n.url || null,
      fetchedAt: null,
      label: 'Directory',
    }))
  }

  // Evidence on other sites (a directory, a locator, a listing): Ops reads the page itself to check the quote.
  const stillPending = evidence
    .filter((e) => !e.verified && !pageSources.supports(e.url, e.quote))
    .map((e) => e.url)
  if (stillPending.length)
    pageSources.merge(
      await fetchEvidencePages(stillPending, {
        userAgent: limits.userAgent,
        cap: 3,
        fetchPage: deps.fetchPage ?? safePageFetcher(),
      })
    )
  const checked = evidence.map((e) => ({
    ...e,
    verified: e.verified || pageSources.supports(e.url, e.quote),
  }))
  const flags = riskFlags({
    website: facts.website ?? null,
    marketplaceUrls: facts.marketplaceUrls ?? [],
    brandsSold: [],
    authorisedBrands: [],
    greyMarketBrands: grey.brands,
    certificates: [],
    oemClaim: null,
    oemLocatorConfirmed: false,
    modelSignals: (facts.riskSignals ?? []).filter(
      (s) =>
        pageSources.supports(s.url, s.quote) || checked.some((e) => e.verified && e.url === s.url)
    ),
  })
  const priority = priorityFor({
    type: c.typeGuess,
    exactPart: !!facts.exactPart,
    authorised: !!facts.authorised,
    localStock: !!facts.localStock,
    ownWebsite: !!facts.website,
    contacts,
    flags,
  })
  const status: $Enums.CandidateStatus = !checked.some((e) => e.verified)
    ? 'rejected'
    : !facts.website
      ? 'marketplace_only'
      : contacts.some((x) => x.verification === 'on_page' && x.kind !== 'person')
        ? 'verified'
        : 'directory_only'

  await opsDb.researchCandidate.update({
    where: { id: c.id },
    data: {
      status,
      priority: status === 'rejected' ? null : priority.priority,
      contacts: contacts as unknown as Prisma.InputJsonValue,
      riskFlags: flags as unknown as Prisma.InputJsonValue,
      evidence: checked as unknown as Prisma.InputJsonValue,
      ...(status === 'rejected'
        ? { reason: 'No evidence of the part on a page Ops could check' }
        : {}),
    },
  })
  await bumpCounters([researchLiveKey(c.run.enquiry.ref)])
  return status
}

// ── One sweep (called from a step of ops.research.run) ───────────────────────────────────────────

export interface SweepOutcome {
  status: SweepStatus
  costUsd: string
  candidateIds: string[]
  error: string | null
}

async function runCost(runId: string): Promise<Prisma.Decimal> {
  const a = await opsDb.researchSweep.aggregate({ where: { runId }, _sum: { costUsd: true } })
  return a._sum.costUsd ?? new Prisma.Decimal(0)
}

/** The sweep's sub-cap for now, from what is left on the run (roll-over). */
async function currentSubCap(runId: string, sweepId: string): Promise<string> {
  const [run, sweeps, limits] = await Promise.all([
    opsDb.researchRun.findUniqueOrThrow({
      where: { id: runId },
      select: { capUsd: true, extraAllowanceUsd: true },
    }),
    opsDb.researchSweep.findMany({
      where: { runId },
      select: { id: true, tradeGroupId: true, status: true, costUsd: true },
    }),
    getSetting('research.limits'),
  ])
  const spent = sweeps.reduce((s, x) => s.plus(x.costUsd), new Prisma.Decimal(0))
  const remaining = new Map<string, number>()
  for (const s of sweeps)
    if (s.status === 'queued')
      remaining.set(s.tradeGroupId, (remaining.get(s.tradeGroupId) ?? 0) + 1)
  const me = sweeps.find((s) => s.id === sweepId)!
  const plan = planSubCaps({
    capUsd: run.capUsd.toFixed(6),
    extraAllowanceUsd: run.extraAllowanceUsd.toFixed(6),
    spentUsd: spent.toFixed(6),
    minSweepUsd: limits.minSweepUsd.toFixed(6),
    groups: [...remaining].map(([id, n]) => ({ id, remainingRegions: n })),
  })
  return plan.get(me.tradeGroupId)?.sweepCapUsd ?? '0.000000'
}

/** Is the run over its cap (with any extension)? */
export async function runCapReached(runId: string): Promise<boolean> {
  const run = await opsDb.researchRun.findUniqueOrThrow({
    where: { id: runId },
    select: { capUsd: true, extraAllowanceUsd: true },
  })
  return (
    capState(
      (await runCost(runId)).toFixed(6),
      run.capUsd.toFixed(6),
      run.extraAllowanceUsd.toFixed(6)
    ) === 'reached'
  )
}

async function isStopRequested(runId: string): Promise<boolean> {
  const r = await opsDb.researchRun.findUnique({
    where: { id: runId },
    select: { stopRequestedAt: true },
  })
  return !!r?.stopRequestedAt
}

function sha(s: string): string {
  return createHash('sha256').update(s).digest('hex')
}

/**
 * Runs one queued sweep: cache → model sweep → extraction. Verification of the candidates is separate (its own
 * steps), so a sweep fits the 300 s step. Returns the new candidate ids to verify.
 */
export interface SweepDeps {
  deadlineMs?: number
  transport?: Transport
  ledger?: AiLedger
}

export async function runOneSweep(sweepId: string, deps: SweepDeps = {}): Promise<SweepOutcome> {
  const transport = deps.transport ?? assistantTransport()
  const ledger = deps.ledger ?? aiLedger
  const sweep = await opsDb.researchSweep.findUniqueOrThrow({
    where: { id: sweepId },
    select: {
      id: true,
      runId: true,
      enquiryId: true,
      tradeGroupId: true,
      region: true,
      status: true,
      signature: true,
      run: { select: { briefs: true, actionId: true, enquiry: { select: { ref: true } } } },
    },
  })
  if (sweep.status !== 'queued')
    return {
      status: sweep.status as SweepStatus,
      costUsd: '0.000000',
      candidateIds: [],
      error: null,
    }
  const ref = sweep.run.enquiry.ref
  const region = sweep.region as ResearchRegion
  const brief = (sweep.run.briefs as unknown as GroupBrief[]).find(
    (b) => b.groupId === sweep.tradeGroupId
  )
  if (!brief) throw new Error(`no brief for group ${sweep.tradeGroupId}`)
  const [limits] = await getSettings(['research.limits'] as const)

  // 1 The cache: the same signature searched in this region within research.limits cacheDays.
  if (sweep.signature && limits.cacheDays > 0) {
    const hit = await opsDb.researchCache.findFirst({
      where: { signature: sweep.signature, region, expiresAt: { gt: new Date() } },
      select: { candidates: true, sourceRunId: true },
    })
    if (hit) {
      const cached = hit.candidates as unknown as Array<Record<string, unknown> & { name: string }>
      await opsDb.researchCandidate.createMany({
        data: cached.map(
          (c) =>
            ({
              ...c,
              runId: sweep.runId,
              sweepId: sweep.id,
              tradeGroupId: sweep.tradeGroupId,
              status: 'found',
            }) as Prisma.ResearchCandidateCreateManyInput
        ),
        skipDuplicates: true,
      })
      const ids = await opsDb.researchCandidate.findMany({
        where: { sweepId: sweep.id },
        select: { id: true },
      })
      await opsDb.researchSweep.update({
        where: { id: sweep.id },
        data: {
          status: 'skipped_cached',
          candidatesFound: ids.length,
          startedAt: new Date(),
          endedAt: new Date(),
        },
      })
      await bumpCounters([researchLiveKey(ref)])
      return {
        status: 'skipped_cached',
        costUsd: '0.000000',
        candidateIds: ids.map((x) => x.id),
        error: null,
      }
    }
  }

  // 2 The model sweep. Nothing holds a connection across the call.
  const subCapUsd = await currentSubCap(sweep.runId, sweep.id)
  await opsDb.researchSweep.update({
    where: { id: sweep.id },
    data: { status: 'running', subCapUsd, startedAt: new Date() },
  })
  await opsDb.researchRun.update({
    where: { id: sweep.runId },
    data: { status: 'running', currentRegion: region, startedAt: new Date() },
  })
  await bumpCounters([researchLiveKey(ref)])
  const [deny, known] = await Promise.all([clientDenyTerms(sweep.enquiryId), knownSuppliers()])
  const where = {
    id: sweep.id,
    runId: sweep.runId,
    tradeGroupId: sweep.tradeGroupId,
    region,
    enquiryRef: ref,
  }

  let status: SweepStatus
  let cost = '0.000000'
  let turns = 0
  let error: string | null = null
  let transcript = ''
  let noted: NotedCandidate[] = []
  let sources = new SourceTexts()
  try {
    const r = await runSweep({
      brief: brief.briefText,
      region,
      system: sweepPrompt.SYSTEM_PARTS,
      promptVersion: sweepPrompt.PROMPT_VERSION,
      limits: {
        webSearchUses: limits.webSearchUses,
        webFetchUses: limits.webFetchUses,
        maxTurns: limits.maxTurnsPerSweep,
      },
      subCapUsd,
      deny: deny.terms,
      shouldStop: () => isStopRequested(sweep.runId),
      onCandidate: (c) => recordCandidate(where, c, known),
      onQueries: async (q: readonly ExecutedQuery[]) => {
        await opsDb.$executeRaw`
          UPDATE ops.research_sweep
             SET queries = queries || ${JSON.stringify(q)}::jsonb,
                 "currentSearchText" = ${q.filter((x) => x.kind === 'search').at(-1)?.text ?? null}::text
           WHERE id = ${sweep.id}::uuid`
        await bumpCounters([researchLiveKey(ref)])
      },
      actionId: sweep.run.actionId,
      enquiryId: sweep.enquiryId,
      deadlineMs: deps.deadlineMs ?? 200_000,
      ledger,
      transport,
    })
    cost = r.costUsd
    turns = r.turns
    transcript = r.transcriptText
    noted = r.noted
    sources = r.sources
    status =
      r.status === 'budget_paused'
        ? 'stopped'
        : r.status === 'stopped'
          ? 'stopped'
          : r.status === 'budget_reached'
            ? 'done'
            : r.status
    error = r.status === 'budget_paused' || r.status === 'failed' ? r.reason : null
  } catch (e) {
    if (e instanceof IdentifierInQueryError) {
      cost = e.partial.costUsd
      turns = e.partial.turns
      await opsDb.identifierCheckRun.createMany({
        data: [
          {
            direction: 'query',
            subjectType: 'research_run',
            subjectId: sweep.runId,
            enquiryId: sweep.enquiryId,
            inputSha256: sha(e.query.text),
            checkVersion: 'identity-det@1',
            deterministicFindings: e.findings as unknown as Prisma.InputJsonValue,
            modelVerdict: 'skipped',
            passed: false,
          },
        ],
        skipDuplicates: true,
      })
      await opsDb.researchSweep.update({
        where: { id: sweep.id },
        data: {
          status: 'failed',
          costUsd: cost,
          turns,
          error: 'A search named the client',
          endedAt: new Date(),
        },
      })
      throw e
    }
    await opsDb.researchSweep.update({
      where: { id: sweep.id },
      data: { status: 'queued', error: e instanceof Error ? e.message.slice(0, 300) : 'failed' },
    })
    throw e
  }

  // 3 The structured pass over what was found (Sonnet).
  if (noted.length) {
    const x = await extractCandidates({
      noted,
      transcriptText: transcript,
      sources,
      brief: brief.briefText,
      system: extractPrompt.SYSTEM_PARTS,
      promptVersion: extractPrompt.PROMPT_VERSION,
      maxCandidates: limits.maxCandidatesPerSweep,
      actionId: sweep.run.actionId,
      enquiryId: sweep.enquiryId,
      ledger,
      transport,
    })
    cost = new Prisma.Decimal(cost).plus(x.costUsd).toFixed(6)
    if (x.ok) await applyExtraction(where, x.candidates)
  }

  await opsDb.researchSweep.update({
    where: { id: sweep.id },
    data: { status, costUsd: cost, turns, error, endedAt: new Date() },
  })
  await opsDb.researchRun.update({
    where: { id: sweep.runId },
    data: { costUsd: (await runCost(sweep.runId)).toFixed(6) },
  })
  const ids = await opsDb.researchCandidate.findMany({
    where: { sweepId: sweep.id, status: 'found' },
    select: { id: true },
  })
  await bumpCounters([researchLiveKey(ref)])
  return { status, costUsd: cost, candidateIds: ids.map((i) => i.id), error }
}

/** After a sweep's candidates are verified: what it found goes into the cache for the next enquiry with this spec. */
export async function cacheSweep(sweepId: string): Promise<void> {
  const [sweep, limits] = await Promise.all([
    opsDb.researchSweep.findUniqueOrThrow({
      where: { id: sweepId },
      select: { runId: true, region: true, signature: true, status: true },
    }),
    getSetting('research.limits'),
  ])
  if (!sweep.signature || sweep.status !== 'done' || limits.cacheDays <= 0) return
  const rows = await opsDb.researchCandidate.findMany({
    where: {
      sweepId,
      status: { in: ['verified', 'directory_only', 'marketplace_only', 'merged'] },
    },
    select: {
      name: true,
      country: true,
      city: true,
      typeGuess: true,
      priority: true,
      reason: true,
      listsText: true,
      shipsToUae: true,
      riskFlags: true,
      contacts: true,
      sourceUrls: true,
      region: true,
      evidence: true,
      facts: true,
      dedupeCompanyId: true,
      companyId: true,
    },
  })
  const expiresAt = new Date(Date.now() + limits.cacheDays * 86_400_000)
  await opsDb.researchCache.upsert({
    where: { signature_region: { signature: sweep.signature, region: sweep.region } },
    create: {
      signature: sweep.signature,
      region: sweep.region,
      candidates: rows as unknown as Prisma.InputJsonValue,
      sourceRunId: sweep.runId,
      expiresAt,
    },
    update: {
      candidates: rows as unknown as Prisma.InputJsonValue,
      sourceRunId: sweep.runId,
      expiresAt,
    },
  })
}

/** Ends the run: done, stopped (by a person) or budget_reached, and tells the Owner what was found. */
export async function finishRun(runId: string): Promise<{ status: $Enums.ResearchRunStatus }> {
  const run = await opsDb.researchRun.findUniqueOrThrow({
    where: { id: runId },
    select: {
      enquiryId: true,
      stopRequestedAt: true,
      groupIds: true,
      regionsOrder: true,
      enquiry: { select: { ref: true } },
      sweeps: { select: { status: true, tradeGroupId: true, region: true } },
      _count: {
        select: {
          candidates: {
            where: { status: { in: ['verified', 'directory_only', 'marketplace_only', 'merged'] } },
          },
        },
      },
    },
  })
  const cost = (await runCost(runId)).toFixed(2)
  const queued = run.sweeps.filter((s) => s.status === 'queued')
  const reached = queued.length > 0 && (await runCapReached(runId))
  if (reached)
    await opsDb.researchSweep.updateMany({
      where: { runId, status: 'queued' },
      data: { status: 'budget_reached' },
    })
  const failed = run.sweeps.some((s) => s.status === 'failed')
  const status: $Enums.ResearchRunStatus = run.stopRequestedAt
    ? 'stopped'
    : reached
      ? 'budget_reached'
      : failed && run.sweeps.every((s) => s.status === 'failed')
        ? 'failed'
        : 'done'
  const firstOpen = run.sweeps
    .filter((s) => s.status === 'stopped' || s.status === 'queued')
    .sort((a, b) => run.regionsOrder.indexOf(a.region) - run.regionsOrder.indexOf(b.region))[0]
  await opsDb.researchRun.update({
    where: { id: runId },
    data: {
      status,
      endedAt: new Date(),
      currentRegion: null,
      stoppedReason:
        status === 'stopped'
          ? 'Stopped by a person'
          : status === 'budget_reached'
            ? 'Cap reached'
            : null,
      resumeFromRegion: status === 'stopped' ? (firstOpen?.region ?? null) : null,
      costUsd: (await runCost(runId)).toFixed(6),
    },
  })
  const n = run._count.candidates
  const groups = run.groupIds.length
  const url = `/enquiries/${run.enquiry.ref}/suppliers/research/${runId}`
  await raiseNotification({
    event: status === 'budget_reached' ? 'budget_threshold' : 'other',
    severity: status === 'budget_reached' ? 'warning' : 'info',
    title:
      status === 'budget_reached'
        ? `Research cap reached on ${run.enquiry.ref}`
        : `Found ${n} candidate${n === 1 ? '' : 's'} for ${groups} group${groups === 1 ? '' : 's'} · USD ${cost}`,
    ...(status === 'budget_reached'
      ? {
          body: `${new Set(run.sweeps.filter((s) => s.status === 'queued' || s.status === 'budget_reached').map((s) => s.tradeGroupId)).size} groups unfinished. Allow more or use the candidates found.`,
        }
      : {}),
    dedupeKey: `research:${runId}:${status}`,
    actionUrl: url,
    subjectType: 'research_run',
    subjectId: runId,
    enquiryId: run.enquiryId,
  })
  await bumpCounters([researchLiveKey(run.enquiry.ref)])
  return { status }
}
