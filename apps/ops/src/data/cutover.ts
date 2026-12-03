import 'server-only'
import {
  cutoverState,
  signoffState,
  type CutoverEvidence,
  type CutoverState,
  type CutoverStepStatus,
  type SignoffState,
} from '@indus/ops-core'
import { opsDb } from '@indus/ops-db'
import type { OpsUser } from '../lib/access-core'
import { readIntakeRoute } from '../server/intake/inbox'
import { peek } from '../server/numbering/allocate'

/**
 * Board 237 · Cutover from the website admin (S21-T01). The seven steps in one query, the people named on them,
 * the website's intake route and, once INDUS/Q is seeded, the next number for step 2's label.
 */
export type CutoverStepView = {
  key: string
  position: number
  label: string
  status: CutoverStepStatus
  ownerOnly: boolean
  signoff: SignoffState
  startedAt: string | null
  doneAt: string | null
  doneBy: string | null
  signedOffAt: string | null
  signedOffBy: string | null
  evidence: CutoverEvidence | null
  rollbackNote: string | null
  rollbackSql: string | null
  rolledBack: { at: string; reason: string } | null
}

export type CutoverChecklistData = {
  steps: CutoverStepView[]
  state: CutoverState
  route: 'admin' | 'both' | 'ops'
  nextQuotation: string | null
  isOwner: boolean
  /** The OWNER card: who runs the checklist (the Helper, else the Owner) and who signs off. */
  people: { runs: string | null; signs: string | null }
}

export async function getCutoverChecklist(user: OpsUser): Promise<CutoverChecklistData> {
  const [rows, route, nextQuotation, team] = await Promise.all([
    opsDb.checklistItem.findMany({ where: { checklist: 'cutover' }, orderBy: { position: 'asc' } }),
    readIntakeRoute(),
    peek(opsDb, 'quotation', '').catch(() => null),
    opsDb.user.findMany({ where: { status: 'active' }, select: { name: true, role: true }, orderBy: { createdAt: 'asc' } }),
  ])
  const ids = [...new Set(rows.flatMap((r) => [r.doneById, r.signedOffById]).filter((x): x is string => !!x))]
  const people = ids.length
    ? new Map(
        (await opsDb.user.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } })).map(
          (u) => [u.id, u.name]
        )
      )
    : new Map<string, string>()
  const steps: CutoverStepView[] = rows.map((r) => {
    const status = r.status as CutoverStepStatus
    const detail = (r.detail ?? null) as { rolledBackAt?: string; reason?: string } | null
    return {
      key: r.key,
      position: r.position,
      label: r.key === 'numbering' && nextQuotation ? `${r.label} · ${nextQuotation.replace(/^INDUS\//, '')}` : r.label,
      status,
      ownerOnly: r.ownerOnly,
      signoff: signoffState({ ownerOnly: r.ownerOnly, status, signedOffAt: r.signedOffAt }),
      startedAt: r.startedAt?.toISOString() ?? null,
      doneAt: r.doneAt?.toISOString() ?? null,
      doneBy: r.doneById ? (people.get(r.doneById) ?? null) : null,
      signedOffAt: r.signedOffAt?.toISOString() ?? null,
      signedOffBy: r.signedOffById ? (people.get(r.signedOffById) ?? null) : null,
      evidence: (r.evidence ?? null) as CutoverEvidence | null,
      rollbackNote: r.rollbackNote,
      rollbackSql: r.rollbackSql,
      rolledBack:
        status === 'rolled_back' && detail?.rolledBackAt
          ? { at: detail.rolledBackAt, reason: detail.reason ?? '' }
          : null,
    }
  })
  return {
    steps,
    state: cutoverState(
      rows.map((r) => ({ key: r.key, ownerOnly: r.ownerOnly, status: r.status as CutoverStepStatus, signedOffAt: r.signedOffAt })),
      route
    ),
    route,
    nextQuotation,
    isOwner: user.role === 'owner',
    people: {
      runs: team.find((u) => u.role === 'helper')?.name.split(' ')[0] ?? team.find((u) => u.role === 'owner')?.name.split(' ')[0] ?? null,
      signs: team.find((u) => u.role === 'owner')?.name.split(' ')[0] ?? null,
    },
  }
}
