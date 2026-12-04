import IntegrationCards from '../../../../components/settings/IntegrationCards'
import ZohoCard from '../../../../components/settings/integrations/ZohoCard'
import { getZohoCard } from '../../../../data/zoho'
import { requireOpsUser } from '../../../../lib/access'
import { signInFor } from '../../../../lib/page-access'
import { getIntegrationsStatus } from '../../../../server/integrations/status'

/**
 * Board 218 · Integrations (T7 body, S34-T05): Google Workspace, Zoho Books, the website, the FX source, Anthropic
 * and Resend, each with its state, last sync and recovery; the S20 Zoho Books connection below. No primary; checks
 * spend no model tokens and never show a key.
 */
export default async function SettingsIntegrationsPage() {
  const user = await requireOpsUser().catch(signInFor('/settings/integrations'))
  const [cards, zoho] = [await getIntegrationsStatus(), await getZohoCard(user)]
  return (
    <div data-built="settings-integrations" className="flex flex-col gap-5">
      <IntegrationCards cards={cards} isOwner={user.role === 'owner'} />
      <ZohoCard zoho={zoho} />
    </div>
  )
}
