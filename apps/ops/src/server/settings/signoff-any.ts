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

/**
 * S37-T06 (ADR-28): "Carry…" on an awaiting value. The Owner keeps the default past launch with a note and a review
 * date no more than 180 days ahead; the row leaves the awaiting list and shows under Carried. A task reaches the
 * Owner's Today when the review date comes (runSignoffReview).
 */
export const CARRY_MAX_DAYS = 180

const KEY_EXPR: Record<SignoffTable, string> = {
  settings_entry: 'key',
  ai_budget: 'month::text',
  ai_model_price: `model || ':' || "effectiveFrom"::text`,
  holiday: 'id::text',
  autopilot_action_def: 'key',
  autopilot_setting: '"actionKey"',
  document_template: 'id::text',
  email_template: 'key',
  guardrail: 'key',
  number_sequence: 'key',
  own_bank_account: 'id::text',
  sending_rule: 'kind::text',
  terms_clause: 'id::text',
  terms_preset: 'id::text',
  help_article: 'slug',
}

/** The carry rules, pure: a note, and a review date after today and at most 180 days ahead. */
export function carryRefusal(note: string, reviewOn: string, today: string): string | null {
  if (!note.trim()) return 'Say why it is carried.'
  if (note.trim().length > 300) return 'Keep the note under 300 characters.'
  if (!/^\d{4}-\d{2}-\d{2}$/.test(reviewOn)) return 'Pick a review date.'
  const days = (Date.parse(`${reviewOn}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86_400_000
  if (days < 1) return 'The review date must be after today.'
  if (days > CARRY_MAX_DAYS) return `The review date must be within ${CARRY_MAX_DAYS} days.`
  return null
}

export async function carrySignoffAny(
  input: { sourceTable: SignoffTable; rowKey: string; note: string; reviewOn: string },
  user: OpsUser,
  today = new Date().toISOString().slice(0, 10)
): Promise<{ carried: boolean }> {
  if (user.role !== 'owner') throw new AccessError('forbidden')
  const t = SIGNOFF_TABLES[input.sourceTable]
  if (!t) throw new SafeError('That value cannot be carried here.')
  const refusal = carryRefusal(input.note, input.reviewOn, today)
  if (refusal) throw new SafeError(refusal)
  if (input.sourceTable === 'settings_entry' && !isSettingKey(input.rowKey))
    throw new SafeError('That setting does not exist.')
  const out = await opsDb.$transaction(async (tx: Prisma.TransactionClient) => {
    const n = await tx.$executeRawUnsafe(
      `UPDATE ops."${input.sourceTable}" SET "signoffStatus" = 'carried', "signoffNote" = $2, "signoffReviewOn" = $3::date,
         "signoffCarriedById" = $4::uuid
        WHERE ${t.where} AND "signoffStatus"::text = 'awaiting'`,
      input.rowKey,
      input.note.trim(),
      input.reviewOn,
      user.id
    )
    if (n > 0)
      await writeAudit(tx, user.id, {
        subjectType: 'settings',
        subjectId: settingSubjectId(`${input.sourceTable}:${input.rowKey}`),
        kind: 'settings_signoff',
        field: input.sourceTable,
        after: { rowKey: input.rowKey, signoffStatus: 'carried', reviewOn: input.reviewOn },
        note: `Carried · ${t.area} · review on ${input.reviewOn}`,
      })
    return { carried: n > 0 }
  })
  if (input.sourceTable === 'settings_entry' && isSettingKey(input.rowKey))
    revalidateSettings([input.rowKey])
  return out
}

export interface CarriedRow {
  sourceTable: SignoffTable
  rowKey: string
  label: string
  area: string
  href: string
  note: string | null
  reviewOn: string | null
  byInitials: string | null
}

/** Every carried value with its note, review date and who carried it, in one statement. */
export async function listCarriedAll(): Promise<CarriedRow[]> {
  const parts = SIGNOFF_TABLE_NAMES.map(
    (tbl) =>
      `SELECT '${tbl}' AS "sourceTable", ${KEY_EXPR[tbl]} AS "rowKey", "signoffNote" AS note,
         "signoffReviewOn"::text AS "reviewOn", "signoffCarriedById" AS "byId"
       FROM ops."${tbl}" WHERE "signoffStatus"::text = 'carried'`
  )
  const rows = await opsDb.$queryRawUnsafe<
    Array<{
      sourceTable: SignoffTable
      rowKey: string
      note: string | null
      reviewOn: string | null
      byInitials: string | null
    }>
  >(
    `SELECT c."sourceTable", c."rowKey", c.note, c."reviewOn", u.initials AS "byInitials"
       FROM (${parts.join(' UNION ALL ')}) c LEFT JOIN ops."user" u ON u.id = c."byId"
      ORDER BY c."reviewOn" NULLS LAST, c."sourceTable", c."rowKey"`
  )
  return rows.map((r) => {
    const t = SIGNOFF_TABLES[r.sourceTable]
    const label =
      r.sourceTable === 'settings_entry' && isSettingKey(r.rowKey)
        ? settingMeta(r.rowKey).label
        : r.rowKey
    return { ...r, label, area: t.area, href: t.href(r.rowKey) }
  })
}
