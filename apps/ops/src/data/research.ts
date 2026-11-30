import 'server-only'
import {
  estimateRunCost,
  formatEstimate,
  REGION_LABEL,
  supplierTypeLabel,
  type Coverage,
  type FoundContact,
  type ResearchRegion,
} from '@indus/ops-core'
import { opsDb, Prisma } from '@indus/ops-db'
import type { OpsUser } from '../lib/access'
import { getCoverageGroups } from '../server/sourcing/coverage'
import { getSetting, getSettings } from '../server/settings/get'
import { LEVEL_LABEL } from './proposal-mapper'

/**
 * Board 122 · coverage gaps (S13-T03): each trade group with the known suppliers that cover it (uncovered, thin,
 * covered), its lines, any search for it, and the discovery panel (method, estimate, cap, the #11 level).
 */
export interface CoverageLine {
  no: number
  spec: string
}

export interface CoverageCard {
  id: string
  /** "Group 3 · ESP wellhead penetrators" */
  title: string
  name: string
  coverage: Coverage
  lines: CoverageLine[]
  /** "2 lines · #6, #7 · 5 kV, #4 AWG, 3-1/8" 5,000 psi" */
  summary: string
  suppliers: Array<{ id: string; label: string }>
  /** The latest search of this group: run id and how far it got. */
  research: { runId: string; status: string } | null
}

export interface CoverageView {
  enquiryId: string
  enquiryRef: string
  cards: CoverageCard[]
  total: number
  uncovered: number
  thin: number
  estimate: string
  capUsd: string
  capAwaitingSignoff: boolean
  levelLabel: string
  running: { runId: string } | null
  canStart: boolean
  /** ?gap=<groupId>: the group the page was opened for. */
  focus: string | null
}

const ORDER: Readonly<Record<Coverage, number>> = { uncovered: 0, thin: 1, covered: 2 }

const TYPE: Record<string, string> = {
  manufacturer: 'Manufacturer',
  principal: 'Principal',
  oem: 'OEM',
  distributor: 'Distributor',
  stockist: 'Stockist',
  trader: 'Trader',
  local_shop: 'Local shop',
  forwarder: 'Forwarder',
  marketplace: 'Marketplace store',
}

function shortSpec(description: string): string {
  const s = description.replace(/\s+/g, ' ').trim()
  return s.length > 48 ? `${s.slice(0, 46).trimEnd()}…` : s
}

export async function getCoverage(
  ref: string,
  focus: string | null,
  user: Pick<OpsUser, 'role'>
): Promise<CoverageView | null> {
  const e = await opsDb.enquiry.findUnique({
    where: { ref },
    select: {
      id: true,
      ref: true,
      stage: true,
      tradeGroups: {
        orderBy: { position: 'asc' },
        select: {
          id: true,
          lines: {
            where: { cancelledAt: null },
            orderBy: { no: 'asc' },
            select: { no: true, description: true },
          },
        },
      },
      researchRuns: {
        orderBy: { startedAt: 'desc' },
        take: 10,
        select: { id: true, status: true, groupIds: true },
      },
    },
  })
  if (!e) return null
  const [groups, [cap, regions], level, measured, entry] = await Promise.all([
    getCoverageGroups(e.id),
    getSettings(['research.cap', 'research.regions'] as const),
    opsDb.autopilotSetting.findUnique({ where: { actionKey: 'research_suppliers' }, select: { level: true } }),
    opsDb.researchSweep.findMany({
      where: { status: 'done' },
      orderBy: { endedAt: 'desc' },
      take: 200,
      select: { costUsd: true },
    }),
    opsDb.settingsEntry.findUnique({ where: { key: 'research.cap' }, select: { signoffStatus: true } }),
  ])
  const supplierIds = [...new Set(groups.flatMap((g) => g.suppliers.map((s) => s.supplierId)))]
  const companies = supplierIds.length
    ? await opsDb.company.findMany({
        where: { id: { in: supplierIds } },
        select: { id: true, name: true, city: true, supplierProfile: { select: { type: true } } },
      })
    : []
  const byId = new Map(companies.map((c) => [c.id, c]))
  const linesOf = new Map(e.tradeGroups.map((g) => [g.id, g.lines]))

  const cards: CoverageCard[] = groups
    .filter((g) => (linesOf.get(g.groupId) ?? []).length > 0)
    .map((g) => {
      const lines = (linesOf.get(g.groupId) ?? []).map((l) => ({ no: l.no, spec: shortSpec(l.description) }))
      const nos = lines.map((l) => `#${l.no}`)
      const run = e.researchRuns.find((r) => r.groupIds.includes(g.groupId))
      return {
        id: g.groupId,
        title: `Group ${g.position + 1} · ${g.name}`,
        name: g.name,
        coverage: g.coverage,
        lines,
        summary: [`${lines.length} line${lines.length === 1 ? '' : 's'}`, nos.join(', '), lines[0]?.spec]
          .filter(Boolean)
          .join(' · '),
        suppliers: g.suppliers.map((s) => {
          const c = byId.get(s.supplierId)
          const where = c?.city ? `${c.name}, ${c.city}` : (c?.name ?? s.name)
          const type = c?.supplierProfile?.type ? TYPE[c.supplierProfile.type] : null
          return { id: s.supplierId, label: type ? `${where} · ${type}` : where }
        }),
        research: run ? { runId: run.id, status: run.status } : null,
      }
    })
    .sort((a, b) => ORDER[a.coverage] - ORDER[b.coverage])

  const uncovered = cards.filter((c) => c.coverage === 'uncovered').length
  const thin = cards.filter((c) => c.coverage === 'thin').length
  const est = estimateRunCost({
    groups: uncovered + thin,
    regions: regions.order.length,
    capUsd: cap.perEnquiryUsd.toFixed(6),
    measuredSweepCosts: measured.map((m) => m.costUsd.toFixed(6)),
  })
  const running = e.researchRuns.find((r) => r.status === 'queued' || r.status === 'running')
  return {
    enquiryId: e.id,
    enquiryRef: e.ref,
    cards,
    total: cards.length,
    uncovered,
    thin,
    estimate: formatEstimate(est.lowUsd, est.highUsd),
    capUsd: cap.perEnquiryUsd.toFixed(2),
    capAwaitingSignoff: entry?.signoffStatus === 'awaiting',
    levelLabel: LEVEL_LABEL[level?.level ?? 'draft_and_ask'],
    running: running ? { runId: running.id } : null,
    canStart: ['new', 'qualifying', 'sourcing'].includes(e.stage) && (user.role === 'owner' || user.role === 'helper'),
    focus,
  }
}

export const regionLabel = (r: string) => REGION_LABEL[r as ResearchRegion] ?? r

// ── Board 123 · the run ──────────────────────────────────────────────────────────────────────────

export type CandidateChip = { label: string; tone: 'ok' | 'warn' | 'n' | 'acc' | 'bad' }

export function candidateChip(status: string, reason: string | null): CandidateChip {
  switch (status) {
    case 'found':
      return { label: 'Checking site…', tone: 'acc' }
    case 'verifying':
      return { label: 'Verifying contact…', tone: 'acc' }
    case 'verified':
      return { label: 'Verified · page', tone: 'ok' }
    case 'directory_only':
      return { label: 'Directory only', tone: 'warn' }
    case 'marketplace_only':
      return { label: 'Marketplace only', tone: 'warn' }
    case 'merged':
      return { label: 'Already known · merged', tone: 'n' }
    case 'not_suitable':
      return { label: reason ? `Not suitable · ${reason}` : 'Not suitable', tone: 'n' }
    case 'added':
      return { label: 'Added', tone: 'ok' }
    case 'added_to_rfq':
      return { label: 'On the RFQ', tone: 'ok' }
    default:
      return { label: 'Rejected', tone: 'n' }
  }
}

export interface RunGroup {
  id: string
  title: string
  name: string
  status: 'running' | 'done' | 'queued' | 'stopped' | 'cap' | 'failed'
  summary: string
  regions: Array<{ region: string; label: string; state: 'done' | 'now' | 'todo' | 'stopped' | 'cap' | 'failed' }>
  found: number
  currentSearchText: string | null
}

export interface RunBrief {
  groupTitle: string
  parts: string
  spec: string
  equivalents: string
  quantity: string
  deliverTo: string
}

export interface RunView {
  runId: string
  enquiryId: string
  enquiryRef: string
  status: string
  startedLabel: string
  startedBy: string | null
  groups: RunGroup[]
  current: RunGroup | null
  brief: RunBrief | null
  spentUsd: string
  capUsd: string
  capFraction: number
  candidates: Array<{ id: string; name: string; where: string; chip: CandidateChip; groupId: string | null }>
  candidateCount: number
  stopped: { at: string; spent: string; kept: number; resumeFrom: string | null; resumeLabel: string | null } | null
  cap: { unfinished: number; unfinishedGroups: string[]; nextRegions: string[]; extraAllowed: boolean } | null
  canStop: boolean
  isOwner: boolean
  live: boolean
}

const STATE_OF: Record<string, RunGroup['regions'][number]['state']> = {
  done: 'done',
  skipped_cached: 'done',
  running: 'now',
  queued: 'todo',
  stopped: 'stopped',
  budget_reached: 'cap',
  failed: 'failed',
}

const POLICY: Record<string, string> = {
  equivalents_allowed: 'Allowed',
  exact_only: 'Exact part only',
  unknown: 'Not decided',
}

const TIME = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Dubai', hour: '2-digit', minute: '2-digit', hour12: false })
const hhmm = (d: Date) => TIME.format(d)

export async function getResearchRun(
  ref: string,
  runId: string,
  user: Pick<OpsUser, 'role'>
): Promise<RunView | null> {
  const run = await opsDb.researchRun.findFirst({
    where: { id: runId, enquiry: { ref } },
    select: {
      id: true,
      status: true,
      startedAt: true,
      endedAt: true,
      stopRequestedAt: true,
      capUsd: true,
      extraAllowanceUsd: true,
      regionsOrder: true,
      resumeFromRegion: true,
      groupIds: true,
      enquiryId: true,
      enquiry: { select: { ref: true } },
      startedById: true,
      sweeps: {
        select: {
          tradeGroupId: true,
          region: true,
          status: true,
          costUsd: true,
          candidatesFound: true,
          currentSearchText: true,
          startedAt: true,
          endedAt: true,
        },
      },
      candidates: {
        where: { status: { not: 'rejected' } },
        orderBy: { createdAt: 'asc' },
        take: 50,
        select: {
          id: true,
          name: true,
          country: true,
          city: true,
          status: true,
          notSuitableReason: true,
          tradeGroupId: true,
        },
      },
      _count: { select: { candidates: { where: { status: { not: 'rejected' } } } } },
    },
  })
  if (!run) return null
  const [starter, groups] = await Promise.all([
    run.startedById
      ? opsDb.user.findUnique({ where: { id: run.startedById }, select: { initials: true } })
      : null,
    opsDb.tradeGroup.findMany({
    where: { id: { in: run.groupIds } },
    orderBy: { position: 'asc' },
    select: {
      id: true,
      name: true,
      position: true,
      lines: {
        where: { cancelledAt: null },
        orderBy: { no: 'asc' },
        select: {
          description: true,
          qty: true,
          uom: true,
          equivalentsPolicy: true,
          equivalentsDecidedAt: true,
          part: { select: { partNo: true } },
        },
      },
    },
  }),
  ])

  const order = run.regionsOrder
  const views: RunGroup[] = groups.map((g) => {
    const sweeps = run.sweeps
      .filter((s) => s.tradeGroupId === g.id)
      .sort((a, b) => order.indexOf(a.region) - order.indexOf(b.region))
    const regions = sweeps.map((s) => ({
      region: s.region,
      label: regionLabel(s.region),
      state: STATE_OF[s.status] ?? 'todo',
    }))
    const found = sweeps.reduce((n, s) => n + s.candidatesFound, 0)
    const done = regions.filter((r) => r.state === 'done').map((r) => r.label)
    const status: RunGroup['status'] = regions.some((r) => r.state === 'now')
      ? 'running'
      : regions.every((r) => r.state === 'done')
        ? 'done'
        : regions.some((r) => r.state === 'cap')
          ? 'cap'
          : regions.some((r) => r.state === 'stopped')
            ? 'stopped'
            : regions.every((r) => r.state === 'failed')
              ? 'failed'
              : regions.some((r) => r.state === 'done')
                ? 'running'
                : 'queued'
    const summary =
      status === 'done'
        ? `Done · ${found} found`
        : status === 'queued'
          ? 'Queued'
          : `${done.length ? `${done.join(', ')} done` : 'Starting'} · ${found} found`
    const now = sweeps.find((s) => s.status === 'running')
    return {
      id: g.id,
      title: `Group ${g.position + 1} · ${g.name}`,
      name: g.name,
      status,
      summary,
      regions,
      found,
      currentSearchText: now?.currentSearchText ?? sweeps.filter((s) => s.currentSearchText).at(-1)?.currentSearchText ?? null,
    }
  })

  const current =
    views.find((v) => v.status === 'running') ??
    views.find((v) => v.status === 'queued' || v.status === 'stopped' || v.status === 'cap') ??
    views[0] ??
    null
  const cg = current ? groups.find((g) => g.id === current.id) : null
  const first = cg?.lines[0]
  const policyLine = cg?.lines.find((l) => l.equivalentsPolicy !== 'unknown') ?? first
  const brief: RunBrief | null = cg
    ? {
        groupTitle: current!.title,
        parts: cg.lines.map((l) => l.part?.partNo).filter(Boolean).join(' · ') || '—',
        spec: first ? shortSpec(first.description) : '—',
        equivalents: policyLine
          ? `${POLICY[policyLine.equivalentsPolicy]}${policyLine.equivalentsDecidedAt ? ` · decided ${hhmm(policyLine.equivalentsDecidedAt)}` : ''}`
          : 'Not decided',
        quantity: first ? `${Number(first.qty.toString())} ${first.uom}` : '—',
        deliverTo: 'Dubai',
      }
    : null

  const spentD = run.sweeps.reduce((s, x) => s.plus(x.costUsd), new Prisma.Decimal(0))
  const capD = run.capUsd.plus(run.extraAllowanceUsd)
  const spent = spentD.toFixed(2)
  const live = run.status === 'queued' || run.status === 'running'
  const unfinished = views.filter((v) => v.status === 'cap')
  const stoppedAt = run.stopRequestedAt ?? run.endedAt
  const resumeFrom = run.resumeFromRegion
  return {
    runId: run.id,
    enquiryId: run.enquiryId,
    enquiryRef: run.enquiry.ref,
    status: run.status,
    startedLabel: run.startedAt ? `Started ${hhmm(run.startedAt)}` : 'Starting',
    startedBy: starter?.initials ?? null,
    groups: views,
    current,
    brief,
    spentUsd: spent,
    capUsd: capD.toFixed(2),
    // A bar width, not money: the fraction is only drawn.
    capFraction: capD.isZero() ? 0 : Math.min(1, spentD.div(capD).toNumber()),
    candidates: run.candidates.map((c) => ({
      id: c.id,
      name: c.name,
      where: [c.country === 'AE' ? 'UAE' : c.country, c.city].filter(Boolean).join(' · ') || '—',
      chip: candidateChip(c.status, c.notSuitableReason),
      groupId: c.tradeGroupId,
    })),
    candidateCount: run._count.candidates,
    stopped:
      run.status === 'stopped' && stoppedAt
        ? {
            at: hhmm(stoppedAt),
            spent,
            kept: run._count.candidates,
            resumeFrom,
            resumeLabel: resumeFrom ? `Resume from ${regionLabel(resumeFrom)}` : null,
          }
        : null,
    cap:
      run.status === 'budget_reached'
        ? {
            unfinished: unfinished.length,
            unfinishedGroups: unfinished.map((u) => u.title.split(' · ')[0]!),
            nextRegions: [
              ...new Set(
                run.sweeps.filter((s) => s.status === 'budget_reached').map((s) => regionLabel(s.region))
              ),
            ],
            extraAllowed: run.extraAllowanceUsd.isZero(),
          }
        : null,
    canStop: live && (user.role === 'owner' || user.role === 'helper'),
    isOwner: user.role === 'owner',
    live,
  }
}

// ── Board 124 · candidates of one group ──────────────────────────────────────────────────────────

export const CANDIDATE_FILTERS = {
  region: ['all', 'uae', 'gcc', 'india', 'oem_authorised', 'china'],
  type: ['all', 'manufacturer', 'distributor', 'stockist', 'trader', 'marketplace'],
  risk: ['any', 'none', 'high'],
} as const

export interface CandidateFilters {
  region: (typeof CANDIDATE_FILTERS.region)[number]
  type: (typeof CANDIDATE_FILTERS.type)[number]
  risk: (typeof CANDIDATE_FILTERS.risk)[number]
  verifiedOnly: boolean
}

export interface ContactRow {
  value: string
  verified: boolean
  label: string
  href: string | null
}

export interface CandidateView {
  id: string
  name: string
  priority: 'a' | 'b' | 'c' | null
  where: string
  typeLabel: string
  verdict: string | null
  lists: string | null
  email: ContactRow | null
  phone: ContactRow | null
  ships: string | null
  flags: Array<{ text: string; href: string }>
  state:
    | { kind: 'on_rfq'; ref: string }
    | { kind: 'known'; since: string; quotes: number; companyId: string }
    | { kind: 'open' }
  site: string | null
  status: string
  /** Board 127 "Contact unverifiable": a site of its own with no email or phone on any page. */
  formOnly: boolean
}

export interface CandidateStates {
  noCandidates: { detail: string } | null
  unreachable: { count: number; ids: string[] } | null
  allKnown: boolean
  allHighRisk: { detail: string; knownName: string | null } | null
  duplicates: Array<{ keepId: string; keepName: string; dropId: string; dropName: string; why: string }>
}

export interface CandidatesView {
  runId: string
  enquiryId: string
  enquiryRef: string
  group: { id: string; title: string; name: string; groupNo: string }
  rfq: { ref: string; recipients: number } | null
  candidates: CandidateView[]
  summary: string
  filters: CandidateFilters
  topA: number
  canAdd: boolean
  states: CandidateStates
}

const HIGH_FLAGS = new Set(['marketplace_only', 'grey_market', 'certificate_mismatch', 'copied_spec'])

function contactRow(cs: readonly FoundContact[], kind: 'email' | 'phone'): ContactRow | null {
  const k = cs.find((c) => c.kind === kind && c.verification === 'on_page') ?? cs.find((c) => c.kind === kind)
  if (!k) return null
  return {
    value: k.value,
    verified: k.verification === 'on_page',
    label: k.label ?? 'Page',
    href: k.verification === 'on_page' ? k.sourceUrl : null,
  }
}

export async function getCandidates(
  ref: string,
  runId: string,
  groupId: string,
  filters: CandidateFilters,
  user: Pick<OpsUser, 'role'>
): Promise<CandidatesView | null> {
  const run = await opsDb.researchRun.findFirst({
    where: { id: runId, enquiry: { ref }, groupIds: { has: groupId } },
    select: { id: true, enquiryId: true, enquiry: { select: { ref: true, stage: true } } },
  })
  if (!run) return null
  const [group, rows, wording, sweepCost] = await Promise.all([
    opsDb.tradeGroup.findUniqueOrThrow({
      where: { id: groupId },
      select: {
        id: true,
        name: true,
        position: true,
        rfqs: {
          where: { kind: 'primary', status: { notIn: ['released', 'withdrawn'] } },
          take: 1,
          select: { ref: true, _count: { select: { recipients: { where: { removedAt: null } } } } },
        },
      },
    }),
    opsDb.researchCandidate.findMany({
      where: {
        runId,
        tradeGroupId: groupId,
        status: { notIn: ['rejected', 'found', 'verifying'] },
      },
      orderBy: [{ priority: 'asc' }, { createdAt: 'asc' }],
      select: {
        id: true,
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
        facts: true,
        status: true,
        companyId: true,
        dedupeCompanyId: true,
        region: true,
      },
    }),
    getSetting('research.risk_wording'),
    opsDb.researchSweep.aggregate({ where: { runId, tradeGroupId: groupId }, _sum: { costUsd: true } }),
  ])
  const sweepStates = await opsDb.researchSweep.findMany({
    where: { runId, tradeGroupId: groupId },
    select: { status: true },
  })
  const finished = sweepStates.length > 0 && sweepStates.every((x) => !['queued', 'running'].includes(x.status))
  const knownIds = rows.filter((r) => r.status === 'merged').map((r) => r.dedupeCompanyId ?? r.companyId).filter((x): x is string => !!x)
  const known = knownIds.length
    ? await opsDb.company.findMany({
        where: { id: { in: knownIds } },
        select: { id: true, createdAt: true, _count: { select: { supplierQuotes: true } } },
      })
    : []
  const knownBy = new Map(known.map((k) => [k.id, k]))
  const rfq = group.rfqs[0] ?? null

  const all: CandidateView[] = rows.map((r) => {
    const contacts = (r.contacts ?? []) as unknown as FoundContact[]
    const facts = (r.facts ?? {}) as { website?: string | null; unbranded?: boolean }
    const flags = ((r.riskFlags ?? []) as Array<{ kind: string; evidenceUrl: string }>).filter((f) => f.evidenceUrl)
    const kId = r.dedupeCompanyId ?? r.companyId
    const k = r.status === 'merged' && kId ? knownBy.get(kId) : undefined
    return {
      id: r.id,
      name: r.name,
      priority: r.priority,
      where: [r.country === 'AE' ? 'UAE' : r.country, r.city].filter(Boolean).join(' · ') || '—',
      typeLabel: supplierTypeLabel(r.typeGuess, !!facts.unbranded),
      verdict: r.reason,
      lists: r.listsText,
      email: contactRow(contacts, 'email'),
      phone: contactRow(contacts, 'phone'),
      ships: r.shipsToUae,
      flags: flags.map((f) => ({
        text: (wording as Record<string, string>)[f.kind] ?? f.kind.replace(/_/g, ' '),
        href: f.evidenceUrl,
      })),
      state:
        r.status === 'added_to_rfq' && rfq
          ? { kind: 'on_rfq', ref: rfq.ref }
          : k
            ? { kind: 'known', since: String(k.createdAt.getUTCFullYear()), quotes: k._count.supplierQuotes, companyId: k.id }
            : { kind: 'open' },
      site: facts.website ?? null,
      status: r.status,
      formOnly:
        !!facts.website &&
        r.status !== 'merged' &&
        !contacts.some((x) => x.verification === 'on_page' && (x.kind === 'email' || x.kind === 'phone')),
    }
  })
  let list = all.filter((c) => {
    const row = rows.find((r) => r.id === c.id)!
    return (
      (filters.region === 'all' || row.region === filters.region) &&
      (filters.type === 'all' || row.typeGuess === filters.type)
    )
  })
  if (filters.verifiedOnly) list = list.filter((c) => c.email?.verified || c.phone?.verified)
  if (filters.risk === 'none') list = list.filter((c) => c.flags.length === 0)
  if (filters.risk === 'high')
    list = list.filter((c) =>
      ((rows.find((r) => r.id === c.id)?.riskFlags ?? []) as Array<{ kind: string }>).some((f) => HIGH_FLAGS.has(f.kind))
    )
  const by = (p: string) => list.filter((c) => c.priority === p).length

  // Board 127 states (on the unfiltered list).
  const open = all.filter((c) => c.state.kind !== 'known')
  const high = (id: string) =>
    ((rows.find((r) => r.id === id)?.riskFlags ?? []) as Array<{ kind: string }>).some((f) => HIGH_FLAGS.has(f.kind))
  const factsOf = (id: string) => (rows.find((r) => r.id === id)?.facts ?? {}) as { unreachable?: boolean; keepSeparate?: string[] }
  const unreachableIds = all.filter((c) => factsOf(c.id).unreachable).map((c) => c.id)
  const duplicates: CandidateStates['duplicates'] = []
  for (let i = 0; i < open.length; i++)
    for (let j = i + 1; j < open.length; j++) {
      const a = open[i]!
      const b = open[j]!
      if ((factsOf(a.id).keepSeparate ?? []).includes(b.id) || (factsOf(b.id).keepSeparate ?? []).includes(a.id)) continue
      const phone = (c: CandidateView) => (c.phone ? c.phone.value.replace(/\D/g, '').replace(/^00/, '') : null)
      const domain = (c: CandidateView) => (c.site ? c.site.replace(/^https?:\/\/(www\.)?/, '').split('/')[0] : null)
      const why =
        phone(a) && phone(a) === phone(b) ? 'share a phone number' : domain(a) && domain(a) === domain(b) ? 'share a website' : null
      if (why) duplicates.push({ keepId: a.id, keepName: a.name, dropId: b.id, dropName: b.name, why })
    }
  const knownOnRfq = await opsDb.supplierRfqRecipient.findFirst({
    where: { rfq: { tradeGroupId: groupId }, removedAt: null, firstContact: false },
    select: { supplier: { select: { name: true } } },
  })
  const states: CandidateStates = {
    noCandidates:
      finished && all.length === 0
        ? { detail: `Group ${group.position + 1} · ${group.name}. Every region searched; nothing matched the spec.` }
        : null,
    unreachable: unreachableIds.length ? { count: unreachableIds.length, ids: unreachableIds } : null,
    allKnown: all.length > 0 && open.length === 0,
    allHighRisk:
      open.length > 0 && open.every((c) => c.priority === 'c' && high(c.id))
        ? {
            detail: `${group.name}. ${open.length} candidate${open.length === 1 ? '' : 's'}, all C.`,
            knownName: knownOnRfq?.supplier.name ?? null,
          }
        : null,
    duplicates,
  }
  const cost = (sweepCost._sum.costUsd ?? new Prisma.Decimal(0)).toFixed(2)
  return {
    runId,
    enquiryId: run.enquiryId,
    enquiryRef: run.enquiry.ref,
    group: {
      id: group.id,
      title: `Group ${group.position + 1}`,
      name: group.name,
      groupNo: String(group.position + 1),
    },
    rfq: rfq ? { ref: rfq.ref, recipients: rfq._count.recipients } : null,
    candidates: list,
    summary: `${list.length} candidate${list.length === 1 ? '' : 's'} · A ${by('a')} · B ${by('b')} · C ${by('c')} · research cost USD ${cost}`,
    filters,
    topA: list.filter((c) => c.priority === 'a' && c.state.kind === 'open' && (c.email?.verified ?? false)).length,
    states,
    canAdd: ['new', 'qualifying', 'sourcing'].includes(run.enquiry.stage) && (user.role === 'owner' || user.role === 'helper'),
  }
}
