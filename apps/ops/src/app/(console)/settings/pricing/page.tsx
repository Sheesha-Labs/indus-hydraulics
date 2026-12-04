import PricingForm from '../../../../components/settings/PricingForm'
import { getPricingSettings } from '../../../../data/settings-pricing'
import { requireOpsUser } from '../../../../lib/access'
import { signInFor } from '../../../../lib/page-access'

/**
 * Board 215 · Pricing, VAT and FX (T7 body, S34-T02): default margin, floor (C12: 12%), hard minimum, rounding,
 * price guard and per-category margins; landed-cost fallbacks; the three VAT treatments; the FX source, lock and
 * reprice alert with the latest rate and a manual rate. The Owner edits; a Helper reads.
 */
export default async function SettingsPricingPage() {
  const user = await requireOpsUser().catch(signInFor('/settings/pricing'))
  const view = await getPricingSettings()
  return <PricingForm view={view} canEdit={user.role === 'owner'} />
}
