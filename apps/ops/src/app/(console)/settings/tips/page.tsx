import ResetTipsButton from '../../../../components/settings/ResetTipsButton'
import { requireOpsUser } from '../../../../lib/access'
import { signInFor } from '../../../../lib/page-access'

/** Settings · Show tips again (S34-T01; S35 adds the tips themselves): bring back the tips you dismissed. */
export default async function SettingsTipsPage() {
  await requireOpsUser().catch(signInFor('/settings/tips'))
  return (
    <section
      data-built="settings-tips"
      className="rounded-io-card border-io-line bg-io-card flex flex-col items-start gap-3 border px-[18px] py-4"
    >
      <h2 className="m-0 text-[15px] font-medium">Show tips again</h2>
      <p className="text-io-ink-2 m-0 text-[12.5px]">Tips you dismissed come back once each.</p>
      <ResetTipsButton />
    </section>
  )
}
