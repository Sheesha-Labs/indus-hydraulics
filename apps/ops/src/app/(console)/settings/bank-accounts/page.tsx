import { redirect } from 'next/navigation'
import { requireOpsUser } from '../../../../lib/access'
import { signInFor } from '../../../../lib/page-access'

/**
 * Settings › Bank accounts: the bank block lives with the company documents (board 213, S11-T07), where the Owner
 * confirms it from his own Zoho estimate. One home, so this path opens it.
 */
export default async function SettingsBankAccountsPage() {
  await requireOpsUser().catch(signInFor(`/settings/bank-accounts`))
  redirect('/settings/documents#bank-block')
}
