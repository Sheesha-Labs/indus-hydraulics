import Arrives from '../../../../components/skeleton/Arrives'
import ZohoCard from '../../../../components/settings/integrations/ZohoCard'
import { getZohoCard } from '../../../../data/zoho'
import { requireOpsUser } from '../../../../lib/access'
import { signInFor } from '../../../../lib/page-access'

/**
 * Settings › integrations (T7 body; the layout draws the header and sub-nav). S20 brings the Zoho Books card
 * (connect read-only, pin the organisation, dry-run push); the rest of board 218 arrives in S34.
 */
export default async function SettingsIntegrationsPage() {
  const user = await requireOpsUser().catch(signInFor(`/settings/integrations`))
  const zoho = await getZohoCard(user)
  return (
    <div className="flex flex-col gap-5">
      <ZohoCard zoho={zoho} />
      <Arrives
        sprint="S34"
        what="Board 218: Google and the website, and the health of every connection."
      />
    </div>
  )
}
