import CutoverChecklist, {
  stateChip,
} from '../../../../../components/settings/cutover/CutoverChecklist'
import IntakeSwitchControls from '../../../../../components/settings/cutover/IntakeSwitchControls'
import { getCutoverChecklist } from '../../../../../data/cutover'
import { requireOpsUser } from '../../../../../lib/access'
import { signInFor } from '../../../../../lib/page-access'

/**
 * Board 237 · Settings › Data › Cutover (S21-T01). The settings layout draws the header and sub-nav; the page
 * opens with the run's state chip and the steps.
 */
export default async function CutoverPage() {
  const user = await requireOpsUser().catch(signInFor('/settings/intake/cutover'))
  const data = await getCutoverChecklist(user)
  return (
    <div data-built="cutover" className="flex flex-col gap-5">
      <p className="text-io-ink-2 m-0 flex items-center justify-between gap-3 text-[12.5px]">
        <span>
          Run once, in order. Each step records who marked it, when and what shows it is done; steps
          2 and 7 need the Owner’s sign-off.
        </span>
        {stateChip(data.state)}
      </p>
      <CutoverChecklist
        data={data}
        extras={{
          intake_switch: (
            <IntakeSwitchControls
              route={data.route}
              since={data.steps.find((x) => x.key === 'intake_switch')?.startedAt ?? null}
              primary={data.steps.find((x) => x.status !== 'done')?.key === 'intake_switch'}
            />
          ),
        }}
      />
    </div>
  )
}
