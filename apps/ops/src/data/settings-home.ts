import 'server-only'
import { z } from 'zod'
import { SECTION_LABEL, rulesKeys } from '../lib/settings-meta'
import {
  listAwaitingAll,
  listCarriedAll,
  type AwaitingRow,
  type CarriedRow,
} from '../server/settings/signoff-any'
import { getSettingsStatus, type StatusLine } from '../server/settings/status'
import { opsDb } from '@indus/ops-db'
import { SETTINGS, settingDef, type SettingKey } from '../server/settings/registry'
import type { OpsUser } from '../lib/access-core'

/**
 * Settings home (board 212) and Other rules (S34-T01). Home: the status lines (one CTE query) and, for the
 * Owner, every value awaiting sign-off grouped by area (one view read). Rules: every typed setting with no
 * designed page, with its JSON schema for the generated form (one read).
 */
export interface AwaitingArea {
  area: string
  count: number
  items: AwaitingRow[]
}

export interface SettingsHome {
  status: StatusLine[]
  awaiting: AwaitingArea[]
  awaitingTotal: number
  /** S37-T06: defaults the Owner carried past launch, soonest review first. */
  carried: CarriedRow[]
  /** The Carry form's suggested review date: 90 days from today. */
  defaultReviewOn: string
}

/** Items shown per area before "and n more". */
const PER_AREA = 6

export async function getSettingsHome(user: Pick<OpsUser, 'role'>, now = new Date()): Promise<SettingsHome> {
  const status = await getSettingsStatus()
  const defaultReviewOn = new Date(now.getTime() + 90 * 86_400_000).toISOString().slice(0, 10)
  if (user.role !== 'owner') return { status, awaiting: [], awaitingTotal: 0, carried: [], defaultReviewOn }
  const [rows, carried] = await Promise.all([listAwaitingAll(), listCarriedAll()])
  const by = new Map<string, AwaitingRow[]>()
  for (const r of rows) by.set(r.area, [...(by.get(r.area) ?? []), r])
  const awaiting = [...by].map(([area, items]) => ({ area, count: items.length, items: items.slice(0, PER_AREA) }))
  return { status, awaiting, awaitingTotal: rows.length, carried, defaultReviewOn }
}

export interface RuleEntry {
  key: SettingKey
  label: string
  value: unknown
  version: number
  awaiting: boolean
  /** JSON schema of the value, for the generated form (no raw JSON editing). */
  schema: Record<string, unknown>
}

export interface RuleGroup {
  section: string
  entries: RuleEntry[]
}

export async function getRulesSettings(): Promise<RuleGroup[]> {
  const metas = rulesKeys()
  const rows = await opsDb.settingsEntry.findMany({
    where: { key: { in: metas.map((m) => m.key) } },
    select: { key: true, value: true, version: true, signoffStatus: true },
  })
  const byKey = new Map(rows.map((r) => [r.key, r]))
  const groups = new Map<string, RuleEntry[]>()
  for (const m of metas) {
    const row = byKey.get(m.key)
    if (!row) continue
    const section = SECTION_LABEL[m.section]
    groups.set(section, [
      ...(groups.get(section) ?? []),
      {
        key: m.key,
        label: SETTINGS[m.key].label,
        value: row.value,
        version: row.version,
        awaiting: row.signoffStatus === 'awaiting',
        // zod 4.6 returns schema objects with a non-plain prototype; a client component accepts plain objects only.
        schema: JSON.parse(
          JSON.stringify(z.toJSONSchema(settingDef(m.key).schema, { unrepresentable: 'any', io: 'input' }))
        ) as Record<string, unknown>,
      },
    ])
  }
  return [...groups].map(([section, entries]) => ({ section, entries }))
}
