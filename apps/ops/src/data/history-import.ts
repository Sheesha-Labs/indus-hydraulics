import 'server-only'
import { opsDb } from '@indus/ops-db'
import { exclusionSummary, importExclusionsSchema, type ImportExclusions, type ImportSourceKey } from '@indus/ops-core'
import type { OpsUser } from '../lib/access-core'
import { getSetting } from '../server/settings/get'
import { droppedFolders } from '../server/import/uploads'

/**
 * Board 116 · Import setup (S20-T03). The active job (a running or paused job sends the page to its progress), the
 * draft being set up, its exclusions (the never-import addresses to the Owner only: the Helper sees a count), the
 * folders dropped so far, the budget and whether an earlier import already read the old admin.
 */
export type ImportSetupData = {
  activeJobId: string | null
  draft: {
    id: string | null
    sources: ImportSourceKey[]
    monthsBack: 12 | 24
    budgetUsd: number
    exclusions: { senderRules: ImportExclusions['senderRules']; neverImport: string[]; neverImportDomains: string[] } | null
    ruleCount: number
    neverCount: number
    folders: Array<{ folder: string; files: number }>
  }
  previousLegacy: { at: string } | null
  isOwner: boolean
}

const DEFAULT_SOURCES: ImportSourceKey[] = ['gmail_sales', 'gmail_purchase', 'zoho_books', 'legacy_admin']

export async function getImportSetup(user: OpsUser): Promise<ImportSetupData> {
  const [active, draft, prevLegacy, defaults] = await Promise.all([
    opsDb.importJob.findFirst({ where: { status: { in: ['running', 'paused'] } }, orderBy: { createdAt: 'desc' }, select: { id: true } }),
    opsDb.importJob.findFirst({
      where: { status: 'draft' },
      orderBy: { createdAt: 'desc' },
      select: { id: true, sources: true, monthsBack: true, budgetUsd: true, exclusions: true },
    }),
    opsDb.importJob.findFirst({
      where: { sources: { has: 'legacy_admin' }, status: { in: ['reviewing', 'finished'] } },
      orderBy: { finishedAt: 'desc' },
      select: { finishedAt: true },
    }),
    getSetting('history_import'),
  ])
  const isOwner = user.role === 'owner'
  const x = importExclusionsSchema.parse(draft?.exclusions ?? {})
  const sum = exclusionSummary(x)
  return {
    activeJobId: active?.id ?? null,
    draft: {
      id: draft?.id ?? null,
      sources: (draft?.sources as ImportSourceKey[] | undefined) ?? DEFAULT_SOURCES,
      monthsBack: draft?.monthsBack === 12 ? 12 : draft ? 24 : (defaults.monthsDefault as 12 | 24),
      budgetUsd: draft ? Number(draft.budgetUsd) : defaults.budgetUsd,
      exclusions: isOwner ? { senderRules: x.senderRules, neverImport: x.neverImport, neverImportDomains: x.neverImportDomains } : null,
      ruleCount: sum.rules,
      neverCount: sum.neverImport,
      folders: draft ? await droppedFolders(draft.id) : [],
    },
    previousLegacy: prevLegacy?.finishedAt ? { at: prevLegacy.finishedAt.toISOString() } : null,
    isOwner,
  }
}
