import PreferencesForm from '../../../../components/notifications/PreferencesForm'
import { preferencesPage } from '../../../../data/notification-preferences'
import { requireOpsUser } from '../../../../lib/access'
import { signInFor } from '../../../../lib/page-access'

/**
 * Board 181 · Settings › Notifications (T7 body; the layout draws the header, whose actions slot carries Save
 * while the form is changed). What reaches this person, how and when, and their phones.
 */
export default async function SettingsNotificationsPage() {
  const user = await requireOpsUser().catch(signInFor('/settings/notifications'))
  return <PreferencesForm page={await preferencesPage(user.id)} />
}
