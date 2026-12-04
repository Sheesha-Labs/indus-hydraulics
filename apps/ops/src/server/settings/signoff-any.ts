import 'server-only'
import { opsDb, type Prisma } from '@indus/ops-db'
import { AccessError, type OpsUser } from '../../lib/access-core'
import { writeAudit } from '../../lib/audit'
import { SafeError } from '../../lib/safe-message'
import { settingMeta } from '../../lib/settings-meta'
import { isSettingKey } from './registry'
import { markSignedOffInTx } from './signoff'
import { revalidateSettings, settingSubjectId } from './update'

/**
 * Sign-off across every table that carries signoffStatus (S34-T01, ADR-28), read from ops.signoff_awaiting. Each
 * table's row key and its page are whitelisted here (never taken from input); a settings row goes through the S03
 * settings sign-off. Only the Owner confirms. signoff-view.db.test.ts fails when a table gains signoffStatus but is
 * missing from the view or from this list.
 */
export const SIGNOFF_TABLES = {
  settings_entry: { where: 'key = $1', area: 'Settings', href: (k: string) => settingHref(k) },
  ai_budget: { where: 'month = $1::date', area: 'AI budget', href: () => '/assistant/cost' },
  ai_model_price: {
    where: `model = split_part($1, ':', 1) AND "effectiveFrom" = split_part($1, ':', 2)::date`,
    area: 'Model prices',
    href: () => '/assistant/cost',
  },
  holiday: { where: 'id = $1::uuid', area: 'Holidays', href: () => '/settings/sending#holidays' },
  autopilot_action_def: {
    where: 'key = $1',
    area: 'Autopilot actions',
    href: (k: string) => `/assistant/autopilot?action=${encodeURIComponent(k)}`,
  },
  autopilot_setting: {
    where: '"actionKey" = $1',
    area: 'Autopilot levels',
    href: (k: string) => `/assistant/autopilot?action=${encodeURIComponent(k)}`,
  },
  document_template: {
    where: 'id = $1::uuid',
    area: 'Document templates',
    href: () => '/settings/document-templates',
  },
  email_template: {
    where: 'key = $1',
    area: 'Email templates',
    href: (k: string) => `/settings/templates?template=${encodeURIComponent(k)}`,
  },
  guardrail: {
    where: 'key = $1',
    area: 'Guardrails',
    href: (k: string) => `/assistant/guardrails#${encodeURIComponent(k)}`,
  },
  number_sequence: {
    where: 'key = $1',
    area: 'Numbering',
    href: (k: string) => `/settings/numbering#${encodeURIComponent(k)}`,
  },
  own_bank_account: {
    where: 'id = $1::uuid',
    area: 'Bank accounts',
    href: () => '/settings/bank-accounts',
  },
  sending_rule: {
    where: 'kind::text = $1',
    area: 'Sending rules',
    href: () => '/settings/sending',
  },
  terms_clause: { where: 'id = $1::uuid', area: 'Offer terms', href: () => '/settings/terms' },
  terms_preset: { where: 'id = $1::uuid', area: 'Offer terms', href: () => '/settings/terms' },
  help_article: {
    where: 'slug = $1',
    area: 'Help content',
    href: (k: string) => `/settings/help-content#${encodeURIComponent(k)}`,
  },
} as const satisfies Record<string, { where: string; area: string; href: (k: string) => string }>

export type SignoffTable = keyof typeof SIGNOFF_TABLES
export const SIGNOFF_TABLE_NAMES = Object.keys(SIGNOFF_TABLES) as SignoffTable[]

function settingHref(key: string): string {
  return isSettingKey(key) ? settingMeta(key).href : '/settings/rules'
}

export interface AwaitingRow {
  sourceTable: SignoffTable
  rowKey: string
  label: string
  value: string | null
  area: string
  href: string
}

/** Every awaiting value, labelled and linked; settings rows take their label from the registry. */
export async function listAwaitingAll(): Promise<AwaitingRow[]> {
  const rows = await opsDb.signoffAwaiting.findMany({
    orderBy: [{ sourceTable: 'asc' }, { label: 'asc' }],
  })
  return rows.flatMap((r) => {
    const t = SIGNOFF_TABLES[r.sourceTable as SignoffTable]
    if (!t) return []
    const isSetting = r.sourceTable === 'settings_entry' && isSettingKey(r.rowKey)
    return [
      {
        sourceTable: r.sourceTable as SignoffTable,
        rowKey: r.rowKey,
        label: isSetting ? settingMeta(r.rowKey as never).label : r.label,
        value: r.valuePreview,
        area: t.area,
        href: t.href(r.rowKey),
      },
    ]
  })
}

/** The Owner confirms one awaiting value; a second confirm is a no-op. */
export async function confirmSignoffAny(
  input: { sourceTable: SignoffTable; rowKey: string },
  user: OpsUser
): Promise<{ confirmed: boolean }> {
  if (user.role !== 'owner') throw new AccessError('forbidden')
  const t = SIGNOFF_TABLES[input.sourceTable]
  if (!t) throw new SafeError('That value cannot be signed off here.')
  if (input.sourceTable === 'settings_entry') {
    if (!isSettingKey(input.rowKey)) throw new SafeError('That setting does not exist.')
    const key = input.rowKey
    const out = await opsDb.$transaction((tx) => markSignedOffInTx(tx, key, user))
    revalidateSettings([key])
    return { confirmed: !out.alreadySignedOff }
  }
  return opsDb.$transaction(async (tx: Prisma.TransactionClient) => {
    const n = await tx.$executeRawUnsafe(
      `UPDATE ops."${input.sourceTable}" SET "signoffStatus" = 'signed_off', "signedOffById" = $2::uuid, "signedOffAt" = now()
        WHERE ${t.where} AND "signoffStatus"::text = 'awaiting'`,
      input.rowKey,
      user.id
    )
    if (n > 0)
      await writeAudit(tx, user.id, {
        subjectType: 'settings',
        subjectId: settingSubjectId(`${input.sourceTable}:${input.rowKey}`),
        kind: 'settings_signoff',
        field: input.sourceTable,
        after: { rowKey: input.rowKey, signoffStatus: 'signed_off' },
        note: `Signed off · ${t.area}`,
      })
    return { confirmed: n > 0 }
  })
}
