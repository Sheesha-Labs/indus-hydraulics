import { EmptyState } from '@indus/ops-ui/states'
import CadenceEditor from '../../../../components/settings/follow-up/CadenceEditor'
import RuleEditor from '../../../../components/settings/RuleEditor'
import { settingEntries } from '../../../../data/settings-home'
import { requireOpsUser } from '../../../../lib/access'
import { signInFor } from '../../../../lib/page-access'
import { listCadences } from '../../../../server/followup/cadences'

/**
 * Settings › Follow-up cadence (T7 body; the layout draws the header and sub-nav). How a sent quotation is kept
 * warm: one card per cadence (New client, Active, Key account, Tender), each with its steps and what happens after
 * the last one, and the pipeline's win probabilities by stage. A tender always follows Tender; a client follows the
 * cadence chosen on its profile, else New client until its first won order and Active after. Owner edits.
 */
export default async function SettingsFollowUpPage() {
  const user = await requireOpsUser().catch(signInFor(`/settings/follow-up`))
  const canEdit = user.role === 'owner'
  const [cadences, rules] = await Promise.all([
    listCadences(),
    settingEntries(['pipeline.probability']),
  ])
  return (
    <div data-built="settings-follow-up" className="flex flex-col gap-6">
      <section className="flex flex-col gap-3">
        <h2 className="io-eyebrow m-0 font-normal">Cadences</h2>
        <p className="text-io-ink-2 m-0 max-w-[720px] text-[12.5px]">
          Reminders go to the enquiry’s owner; client emails are drafted for approval and never
          mention the quotation’s validity. Counting skips weekends and UAE holidays.
        </p>
        {cadences.length ? (
          cadences.map((c) => <CadenceEditor key={c.id} c={c} canEdit={canEdit} />)
        ) : (
          <EmptyState
            title="No cadences yet"
            text="The four cadences are seeded with the database; none is there, so nothing is followed up."
            align="left"
          />
        )}
      </section>
      {rules.length ? (
        <section className="flex flex-col gap-3">
          <h2 className="io-eyebrow m-0 font-normal">Pipeline</h2>
          {rules.map((e) => (
            <RuleEditor
              key={e.key}
              settingKey={e.key}
              label={e.label}
              schema={e.schema}
              value={e.value}
              version={e.version}
              awaiting={e.awaiting}
              canEdit={canEdit}
            />
          ))}
        </section>
      ) : null}
    </div>
  )
}
