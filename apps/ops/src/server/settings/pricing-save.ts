import 'server-only'
import { opsDb, Prisma } from '@indus/ops-db'
import type { OpsUser } from '../../lib/access-core'
import { writeAudit } from '../../lib/audit'
import { SafeError } from '../../lib/safe-message'
import { getSetting } from './get'
import { settingSubjectId } from './subject-id'
import { revalidateSettings, SettingInvalidError, updateSettingInTx } from './update'

/**
 * Board 215 save (S34-T02), Owner only: every changed row in one transaction with its version check. The floor
 * and hard minimum are written through to the margin_floor guardrail (the setting is the source; the guardrail
 * follows), so the two never disagree. Category margins live on the trade rows, between the hard minimum and 60%.
 */
const MAX_CATEGORY_PCT = 60

export interface PricingSaveInput {
  pricing?: { value: unknown; version: number } | undefined
  landed?: { value: unknown; version: number } | undefined
  vat?: { value: unknown; version: number } | undefined
  fx?: { value: unknown; version: number } | undefined
  categories?: Array<{ tradeId: string; pct: number }> | undefined
}

export async function savePricingSettings(
  input: PricingSaveInput,
  user: OpsUser
): Promise<{ saved: number }> {
  if (user.role !== 'owner') throw new SafeError('Only the Owner changes pricing settings.')
  const current = input.pricing ? null : await getSetting('pricing.defaults')
  const keys: Array<'pricing.defaults' | 'landed.defaults' | 'vat' | 'fx'> = []
  try {
    await opsDb.$transaction(
      async (tx) => {
        let hardMin = current?.hardMinPct ?? 0
        if (input.pricing) {
          const out = await updateSettingInTx(
            tx,
            'pricing.defaults',
            input.pricing.value,
            input.pricing.version,
            user
          )
          keys.push('pricing.defaults')
          hardMin = out.after.hardMinPct
          const g = await tx.guardrail.findUnique({
            where: { key: 'margin_floor' },
            select: { params: true },
          })
          if (g)
            await tx.guardrail.update({
              where: { key: 'margin_floor' },
              data: {
                params: {
                  ...(g.params as Record<string, unknown>),
                  floorPct: out.after.floorPct,
                  hardMinPct: out.after.hardMinPct,
                } as Prisma.InputJsonValue,
                version: { increment: 1 },
                updatedById: user.id,
              },
            })
        }
        if (input.landed) {
          await updateSettingInTx(
            tx,
            'landed.defaults',
            input.landed.value,
            input.landed.version,
            user
          )
          keys.push('landed.defaults')
        }
        if (input.vat) {
          await updateSettingInTx(tx, 'vat', input.vat.value, input.vat.version, user)
          keys.push('vat')
        }
        if (input.fx) {
          await updateSettingInTx(tx, 'fx', input.fx.value, input.fx.version, user)
          keys.push('fx')
        }
        for (const c of input.categories ?? []) {
          if (c.pct < hardMin || c.pct > MAX_CATEGORY_PCT)
            throw new SafeError(
              `A category margin must be between ${hardMin}% and ${MAX_CATEGORY_PCT}%.`
            )
          const before = await tx.trade.findUnique({
            where: { id: c.tradeId },
            select: { name: true, defaultMarginPct: true },
          })
          if (!before) throw new SafeError('That category is no longer here.')
          await tx.trade.update({
            where: { id: c.tradeId },
            data: { defaultMarginPct: new Prisma.Decimal(c.pct) },
          })
          await writeAudit(tx, user.id, {
            subjectType: 'settings',
            subjectId: settingSubjectId(`trade.margin:${c.tradeId}`),
            kind: 'settings',
            field: 'defaultMarginPct',
            ...(before.defaultMarginPct === null
              ? {}
              : { before: Number(before.defaultMarginPct) }),
            after: c.pct,
            note: `${before.name} margin`,
            sensitive: true,
          })
        }
      },
      { maxWait: 20_000, timeout: 15_000 }
    )
  } catch (e) {
    if (e instanceof SettingInvalidError)
      throw new SafeError(Object.values(e.fieldErrors)[0] ?? 'A value is not valid.')
    throw e
  }
  revalidateSettings(keys)
  return { saved: keys.length + (input.categories?.length ?? 0) }
}
