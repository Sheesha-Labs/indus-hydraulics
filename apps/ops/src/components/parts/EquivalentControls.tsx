'use client'

import { OptionGroup } from '@indus/ops-ui/assistant'
import { Button } from '@indus/ops-ui/controls'
import { useRouter } from 'next/navigation'
import { useState, useTransition } from 'react'
import {
  decidePairAction,
  mergePartsAction,
  overridePairAction,
  undoMergeAction,
} from '../../app/(console)/parts/equivalents/actions/equivalents'

/** Board 165 · the equivalent decisions (S29-T04). */
type Relation = 'equivalent' | 'alternative' | 'not_equivalent'
type R = Promise<{ success: boolean; error?: string }>
function useRun() {
  const router = useRouter()
  const [pending, start] = useTransition()
  const [message, setMessage] = useState<string | null>(null)
  const run = (p: () => R, done: string | null = null) =>
    start(async () => {
      setMessage(null)
      const r = await p()
      if (!r.success) return setMessage(r.error ?? 'That did not work.')
      setMessage(done)
      router.refresh()
    })
  return { pending, message, run }
}
const Msg = ({ m }: { m: string | null }) =>
  m ? <output className="text-io-ink-2 text-[12px]">{m}</output> : null

export function DecidePair({
  id,
  suggested,
  primary,
  merge,
}: {
  id: string
  suggested: Relation
  primary: boolean
  merge: { survivorId: string; mergedId: string; isOwner: boolean } | null
}) {
  const { pending, message, run } = useRun()
  const [choice, setChoice] = useState<Relation>(suggested)
  const [reason, setReason] = useState('')
  return (
    <div className="flex flex-col gap-3">
      <OptionGroup
        name={`pair-${id}`}
        legend="Decide"
        value={choice}
        onValueChange={(v) => setChoice(v as Relation)}
        items={[
          {
            value: 'equivalent',
            title: 'Equivalent',
            sub: 'Matched on future enquiries',
            suggested: suggested === 'equivalent',
          },
          {
            value: 'alternative',
            title: 'Alternative',
            sub: 'Offered only with the client’s OK, printed as an alternative',
            suggested: suggested === 'alternative',
          },
          {
            value: 'not_equivalent',
            title: 'Not equivalent',
            sub: 'Never matched; listed “do not offer”',
          },
        ]}
      />
      <span className="flex flex-wrap items-center gap-2">
        <Button
          size="sm"
          variant={primary ? 'primary' : 'secondary'}
          disabled={pending}
          onClick={() =>
            run(() => decidePairAction({ id, relation: choice, reason: null }), 'Decided.')
          }
        >
          Apply
        </Button>
        <input
          aria-label="Why they are not the same"
          placeholder="Not the same part · why"
          value={reason}
          onChange={(e) => setReason(e.currentTarget.value)}
          className="border-io-stroke rounded-io-ctl bg-io-card io-focus-field h-8 min-w-48 border px-2 text-[12.5px]"
        />
        <Button
          size="sm"
          variant="ghost"
          disabled={pending || !reason.trim()}
          onClick={() => run(() => decidePairAction({ id, relation: null, reason }), 'Rejected.')}
        >
          Reject
        </Button>
        {merge && choice === 'equivalent' ? (
          <Button
            size="sm"
            variant="ghost"
            disabled={pending || !merge.isOwner}
            onClick={() =>
              run(
                () => mergePartsAction({ survivorId: merge.survivorId, mergedId: merge.mergedId }),
                'History merged · undo within 5 minutes.'
              )
            }
          >
            {merge.isOwner ? 'Merge history' : 'The Owner merges history'}
          </Button>
        ) : null}
        <Msg m={message} />
      </span>
    </div>
  )
}

export function OverrideWebsite({ partAId, partBId }: { partAId: string; partBId: string }) {
  const { pending, message, run } = useRun()
  return (
    <span className="flex items-center gap-1.5">
      <Button
        size="sm"
        variant="ghost"
        disabled={pending}
        onClick={() =>
          run(
            () => overridePairAction({ partAId, partBId, relation: 'not_equivalent' }),
            'Overridden.'
          )
        }
      >
        Not equivalent
      </Button>
      <Button
        size="sm"
        variant="ghost"
        disabled={pending}
        onClick={() =>
          run(
            () => overridePairAction({ partAId, partBId, relation: 'alternative' }),
            'Overridden.'
          )
        }
      >
        Alternative
      </Button>
      <Msg m={message} />
    </span>
  )
}

export function UndoMerge({ mergedId }: { mergedId: string }) {
  const { pending, message, run } = useRun()
  return (
    <span className="flex items-center gap-2">
      <Button
        size="sm"
        variant="ghost"
        disabled={pending}
        onClick={() => run(() => undoMergeAction({ mergedId }), 'Undone.')}
      >
        Undo merge
      </Button>
      <Msg m={message} />
    </span>
  )
}
