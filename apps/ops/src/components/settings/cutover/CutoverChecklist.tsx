import { Chip } from '@indus/ops-ui/status'
import type { ReactNode } from 'react'
import type { CutoverChecklistData } from '../../../data/cutover'
import LegacyDeltaButton from './LegacyDeltaButton'
import OldBookmarkPreview from './OldBookmarkPreview'
import RollbackIntakeDialog from './RollbackIntakeDialog'
import StepRow from './StepRow'

/**
 * Board 237 · Cutover from the website admin (S21-T01, T9 checklist). Left: the seven steps and the STATES card
 * with the destructive "Roll back intake…"; right: the old-bookmark preview and who runs and signs. The current
 * step (the first not done, or awaiting sign-off) carries the page's one primary action.
 */
export function stateChip(state: CutoverChecklistData['state']) {
  if (state.kind === 'switched') return <Chip tone="ok" label="Switched" />
  if (state.kind === 'rolled_back') return <Chip tone="bad" label="Rolled back" />
  return <Chip tone="acc" label={`In progress · ${state.done} of ${state.total}`} />
}

export default function CutoverChecklist({
  data,
  extras = {},
}: {
  data: CutoverChecklistData
  /** Per-step buttons beyond the status actions (step 4's switch and test, S21-T04). */
  extras?: Partial<Record<string, ReactNode>>
}) {
  const extra: Partial<Record<string, ReactNode>> = {
    legacy_import: <LegacyDeltaButton />,
    ...extras,
  }
  const current = data.steps.find((s) => s.status !== 'done' || s.signoff === 'awaiting')?.key
  return (
    <div className="grid grid-cols-[minmax(0,1fr)_440px] items-start gap-5">
      <div className="flex flex-col gap-5">
        <section
          aria-label="Cutover steps"
          className="bg-io-card border-io-line rounded-io-card overflow-hidden border"
        >
          <ol className="m-0 list-none p-0">
            {data.steps.map((s) => (
              <StepRow
                key={s.key}
                step={s}
                isOwner={data.isOwner}
                primary={s.key === current && s.key !== 'intake_switch'}
                {...(extra[s.key] && s.status !== 'done' ? { extra: extra[s.key] } : {})}
              />
            ))}
          </ol>
        </section>
        <section
          aria-label="States"
          className="bg-io-card border-io-line rounded-io-card flex flex-col gap-3 border p-5"
        >
          <h2 className="io-eyebrow m-0">States</h2>
          <p className="m-0 flex gap-2">
            <Chip tone="acc" label="In progress" />
            <Chip tone="ok" label="Switched" />
            <Chip tone="bad" label="Rolled back" />
          </p>
          <p className="text-io-ink-2 m-0 text-[12.5px] leading-[1.55]">
            Rolled back: website intake points at the old admin again, with the reason recorded.
            Nothing submitted in between is lost; it is queued and replayed.
          </p>
          <div>
            <RollbackIntakeDialog disabled={data.route === 'admin'} />
          </div>
        </section>
      </div>
      <div className="flex flex-col gap-5">
        <OldBookmarkPreview />
        <section
          aria-label="Owner"
          className="bg-io-card border-io-line rounded-io-card flex flex-col gap-2 border p-5"
        >
          <h2 className="io-eyebrow m-0">Owner</h2>
          <p className="text-io-ink-2 m-0 text-[12.5px]">
            {data.people.runs ?? 'The Helper'} runs the checklist;{' '}
            {data.people.signs ?? 'the Owner'} signs off steps 2 and 7.
          </p>
        </section>
      </div>
    </div>
  )
}
