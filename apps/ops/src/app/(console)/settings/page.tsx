import { Note } from '@indus/ops-ui/card'
import SignoffList from '../../../components/settings/SignoffList'
import StatusList from '../../../components/settings/StatusList'
import { getSettingsHome } from '../../../data/settings-home'
import { requireOpsUser } from '../../../lib/access'
import { signInFor } from '../../../lib/page-access'

/**
 * Board 212 · Settings home (T7 body; the layout draws the header and sub-nav, S34-T01): one status card per
 * section, then — for the Owner — every default awaiting sign-off across every table, each linking to its field
 * and confirmable in place, and the ownership note. No primary action.
 */
export default async function SettingsPage() {
  const user = await requireOpsUser().catch(signInFor('/settings'))
  const home = await getSettingsHome(user)
  return (
    <div data-built="settings-home" className="flex flex-col gap-4">
      <StatusList lines={home.status} />
      <SignoffList
        areas={home.awaiting}
        total={home.awaitingTotal}
        carried={home.carried}
        defaultReviewOn={home.defaultReviewOn}
      />
      <section className="rounded-io-card border-io-line bg-io-card flex flex-col gap-2 border px-[18px] py-4">
        <span className="io-eyebrow">Ownership</span>
        <p className="text-io-ink-2 m-0 text-[12.5px] leading-[1.55]">
          Indus Operations owns its company, bank, document, numbering and email settings. The
          website admin keeps its own storefront settings; nothing here edits or depends on them.
        </p>
        <Note tone="plain">
          Values awaiting sign-off are in use; confirming one changes nothing but the tag.
        </Note>
      </section>
    </div>
  )
}
