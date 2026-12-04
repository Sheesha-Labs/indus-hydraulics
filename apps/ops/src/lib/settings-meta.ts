// Settings key → where it is edited (S34-T01, board 212). Pure: the sign-off list links each awaiting value to its
// field, and the "Other rules" page renders every key that has no designed page. settings-meta.test.ts checks every
// registry key has a home and every home is in the sub-nav.
import {
  SETTING_KEYS,
  SETTINGS,
  type SettingKey,
  type SettingSection,
} from '../server/settings/registry'

export interface SettingMeta {
  key: SettingKey
  /** The page, without the anchor. */
  page: string
  /** `${page}#${anchor}` — the field's id on that page. */
  href: string
  label: string
  section: SettingSection
  ownerOnly: boolean
}

/** Longest prefix wins; a key matches `x` exactly or `x.<anything>`. */
const PAGES: ReadonlyArray<readonly [string, string]> = [
  ['company', '/settings/company'],
  ['currency', '/settings/pricing'],
  ['fx', '/settings/pricing'],
  ['vat', '/settings/pricing'],
  ['pricing', '/settings/pricing'],
  ['landed', '/settings/pricing'],
  ['quotation.defaults', '/settings/pricing'],
  ['compare', '/settings/pricing'],
  ['reports.currency', '/settings/pricing'],
  ['assistant.budget', '/assistant/cost'],
  ['assistant.mode', '/assistant/autopilot'],
  ['rfq', '/settings/sending'],
  ['send', '/settings/sending'],
  ['undo', '/settings/sending'],
  ['system_email', '/settings/sending'],
  ['visitor', '/settings/sending'],
  ['calendar', '/settings/sending'],
  ['mail', '/settings/mailboxes'],
  ['mailbox', '/settings/mailboxes'],
  ['intake', '/settings/intake'],
  ['notify', '/settings/notifications'],
  ['documents.reminders', '/settings/documents'],
  ['supplier_docs', '/settings/documents'],
  ['zoho', '/settings/accounting'],
  ['invoices', '/settings/accounting'],
  ['retention', '/settings/privacy'],
  ['privacy', '/settings/privacy'],
  ['export', '/settings/privacy'],
  ['history_import', '/history-import'],
  ['auth', '/settings/team'],
  ['pipeline.probability', '/settings/follow-up'],
]

export const RULES_PAGE = '/settings/rules'

const anchorOf = (key: string) => key.replace(/[^a-z0-9]+/gi, '-')

export function pageFor(key: string): string {
  let best: readonly [string, string] | null = null
  for (const p of PAGES)
    if ((key === p[0] || key.startsWith(`${p[0]}.`)) && (!best || p[0].length > best[0].length))
      best = p
  return best ? best[1] : RULES_PAGE
}

export function settingMeta(key: SettingKey): SettingMeta {
  const d = SETTINGS[key]
  const page = pageFor(key)
  return {
    key,
    page,
    href: `${page}#${anchorOf(key)}`,
    label: d.label,
    section: d.section,
    ownerOnly: d.ownerOnly,
  }
}

export const SETTING_META: readonly SettingMeta[] = SETTING_KEYS.map(settingMeta)

/** The keys the "Other rules" page renders (no designed page), by section. */
export function rulesKeys(): SettingMeta[] {
  return SETTING_META.filter((m) => m.page === RULES_PAGE && m.key !== 'setup.progress')
}

export const SECTION_LABEL: Readonly<Record<SettingSection, string>> = {
  company: 'Company',
  money: 'Money',
  assistant: 'Assistant',
  documents: 'Documents',
  enquiries: 'Enquiries',
  access: 'Access',
  sending: 'Sending',
  data: 'Data',
  setup: 'Setup',
}

const words = (k: string) =>
  k
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/[_.]/g, ' ')
    .toLowerCase()

/** A short, readable value for a list: "12%", "On", "5 years", "margin 18 · floor 12 · …". */
export function displayValue(v: unknown, depth = 0): string {
  if (v === null || v === undefined) return '—'
  if (typeof v === 'boolean') return v ? 'On' : 'Off'
  if (typeof v === 'number') return String(v)
  if (typeof v === 'string') return v.length > 60 ? `${v.slice(0, 57)}…` : v
  if (Array.isArray(v))
    return v.length <= 4 ? v.map((x) => displayValue(x, depth + 1)).join(', ') : `${v.length} items`
  if (typeof v === 'object') {
    const e = Object.entries(v as Record<string, unknown>)
    if (e.length === 1 && depth === 0) return displayValue(e[0]![1], depth + 1)
    if (depth > 0) return `${e.length} fields`
    const shown = e.slice(0, 3).map(([k, x]) => `${words(k)} ${displayValue(x, depth + 1)}`)
    return e.length > 3 ? `${shown.join(' · ')} · …` : shown.join(' · ')
  }
  return String(v)
}
