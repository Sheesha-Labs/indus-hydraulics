import 'server-only'
import {
  estimateRunCost,
  formatEstimate,
  REGION_LABEL,
  type Coverage,
  type ResearchRegion,
} from '@indus/ops-core'
import { opsDb } from '@indus/ops-db'
import type { OpsUser } from '../lib/access'
import { getCoverageGroups } from '../server/sourcing/coverage'
import { getSettings } from '../server/settings/get'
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
