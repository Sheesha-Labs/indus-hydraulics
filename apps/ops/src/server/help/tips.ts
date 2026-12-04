import 'server-only'
import { TIP_KEYS, tipSlug, tipText, type TipKey } from '@indus/ops-core'
import { opsDb } from '@indus/ops-db'
import { getSetting } from '../settings/get'
import { getHelpContent } from './content'

/**
 * Guided tips (S35-T03) for the shell: each tip's text (the Owner's help_article copy, else the fallback, with
 * the undo window filled from the `undo` setting) and the keys this person has dismissed. One read each.
 */
export interface ShellTips {
  copy: Partial<Record<TipKey, string>>
  dismissed: TipKey[]
}

export async function getShellTips(userId: string): Promise<ShellTips> {
  const [content, undo, rows] = await Promise.all([
    getHelpContent(),
    getSetting('undo'),
    opsDb.tipState.findMany({ where: { userId }, select: { tipKey: true } }),
  ])
  const vars = { undo_minutes: undo.sendWindowMinutes }
  const copy: Partial<Record<TipKey, string>> = {}
  for (const k of TIP_KEYS) copy[k] = tipText(k, content.tips[tipSlug(k)], vars)
  const known = new Set<string>(TIP_KEYS)
  return { copy, dismissed: rows.map((r) => r.tipKey).filter((k): k is TipKey => known.has(k)) }
}

/** "Got it": recorded once per person and tip; returns every key now dismissed. */
export async function dismissTip(userId: string, tipKey: TipKey): Promise<TipKey[]> {
  await opsDb.tipState.upsert({
    where: { userId_tipKey: { userId, tipKey } },
    create: { userId, tipKey },
    update: {},
  })
  const rows = await opsDb.tipState.findMany({ where: { userId }, select: { tipKey: true } })
  const known = new Set<string>(TIP_KEYS)
  return rows.map((r) => r.tipKey).filter((k): k is TipKey => known.has(k))
}
