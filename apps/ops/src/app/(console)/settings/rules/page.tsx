import RuleEditor from '../../../../components/settings/RuleEditor'
import { getRulesSettings } from '../../../../data/settings-home'
import { requireOpsUser } from '../../../../lib/access'
import { signInFor } from '../../../../lib/page-access'

/**
 * Settings · Other rules (S34-T01): every typed setting that has no designed page (tenders, reports, research,
 * capture, …), grouped by area, each with a form generated from its schema. The Owner edits and saves; a Helper
 * reads. Values live in the database, so a change needs no deploy.
 */
export default async function SettingsRulesPage() {
  const user = await requireOpsUser().catch(signInFor('/settings/rules'))
  const groups = await getRulesSettings()
  return (
    <div data-built="settings-rules" className="flex flex-col gap-6">
      {groups.map((g) => (
        <section key={g.section} id={g.section.toLowerCase()} className="flex flex-col gap-3">
          <h2 className="io-eyebrow m-0 font-normal">{g.section}</h2>
          {g.entries.map((e) => (
            <RuleEditor
              key={e.key}
              settingKey={e.key}
              label={e.label}
              schema={e.schema}
              value={e.value}
              version={e.version}
              awaiting={e.awaiting}
              canEdit={user.role === 'owner'}
            />
          ))}
        </section>
      ))}
    </div>
  )
}
