import SearchIndexCard from '../../../../components/settings/SearchIndexCard'
import Arrives from '../../../../components/skeleton/Arrives'
import { indexHealth } from '../../../../data/search-index'
import { requireOpsUser } from '../../../../lib/access'
import { signInFor } from '../../../../lib/page-access'

/**
 * Settings › privacy (T7 body; the layout draws the header and sub-nav). S31 adds the search index card; S34
 * builds export, retention and deletion.
 */
export default async function SettingsPrivacyPage() {
  const user = await requireOpsUser().catch(signInFor(`/settings/privacy`))
  return (
    <div className="flex flex-col gap-4">
      <SearchIndexCard rows={await indexHealth()} canRebuild={user.role === 'owner'} />
      <Arrives sprint="S34" what="Board 217: export, retention and deletion." />
    </div>
  )
}
