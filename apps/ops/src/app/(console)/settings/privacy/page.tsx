import BackupCard from '../../../../components/settings/BackupCard'
import PrivacyPanel from '../../../../components/settings/PrivacyPanel'
import SearchIndexCard from '../../../../components/settings/SearchIndexCard'
import { getBackupLines } from '../../../../data/backups'
import { indexHealth } from '../../../../data/search-index'
import { getPrivacyView } from '../../../../data/settings-privacy'
import { requireOpsUser } from '../../../../lib/access'
import { signInFor } from '../../../../lib/page-access'

/**
 * Board 217 · Data and privacy (T7 body, S34-T04): export everything, retention and the purge mode, mailbox
 * deletion and the audit export, where the data lives and the AI provider statement; the S31 search index card
 * below. S37-T04: the Backups card (weekly storage copy, monthly dump, restore drill). Everything that changes
 * something is the Owner's.
 */
export default async function SettingsPrivacyPage() {
  const user = await requireOpsUser().catch(signInFor('/settings/privacy'))
  const [view, index, backups] = [
    await getPrivacyView(),
    await indexHealth(),
    await getBackupLines(),
  ]
  return (
    <div className="flex flex-col gap-4">
      <PrivacyPanel v={view} isOwner={user.role === 'owner'} />
      <BackupCard lines={backups} isOwner={user.role === 'owner'} />
      <SearchIndexCard rows={index} canRebuild={user.role === 'owner'} />
    </div>
  )
}
