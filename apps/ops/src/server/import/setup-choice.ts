import 'server-only'
import { opsDb } from '@indus/ops-db'
import type { ImportSourceKey } from '@indus/ops-core'
import { createImportJob, updateImportDraft } from './service'

/**
 * Board 81's choice (S20-T03): the setup draft import (draftKey 'setup'), or none for "Start fresh". The draft keeps
 * any folders and exclusions board 116 added to it.
 */
export async function saveSetupHistoryChoice(
  userId: string,
  choice: '12' | '24' | 'fresh',
  zoho: boolean
): Promise<{ jobId: string | null }> {
  const draft = await opsDb.importJob.findFirst({
    where: { draftKey: 'setup', status: 'draft' },
    select: { id: true },
  })
  if (choice === 'fresh' && !zoho) {
    if (draft) await opsDb.importJob.delete({ where: { id: draft.id } }).catch(() => undefined)
    return { jobId: null }
  }
  const sources: ImportSourceKey[] = [
    ...(choice === 'fresh' ? [] : (['gmail_sales', 'gmail_purchase'] as const)),
    ...(zoho ? (['zoho_books'] as const) : []),
  ]
  const monthsBack = choice === '12' ? 12 : 24
  if (draft) {
    await updateImportDraft(draft.id, { sources, monthsBack })
    return { jobId: draft.id }
  }
  const job = await createImportJob({ sources, monthsBack, userId, draftKey: 'setup' })
  return { jobId: job.id }
}

export async function setupHistoryChoice(): Promise<{
  choice: '12' | '24' | 'fresh'
  zoho: boolean
}> {
  const draft = await opsDb.importJob.findFirst({
    where: { draftKey: 'setup' },
    select: { sources: true, monthsBack: true },
  })
  if (!draft) return { choice: '12', zoho: true }
  const mail = draft.sources.includes('gmail_sales') || draft.sources.includes('gmail_purchase')
  return {
    choice: !mail ? 'fresh' : draft.monthsBack === 24 ? '24' : '12',
    zoho: draft.sources.includes('zoho_books'),
  }
}
