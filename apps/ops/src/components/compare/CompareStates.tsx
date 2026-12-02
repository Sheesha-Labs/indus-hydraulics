'use client'

import type { Route } from 'next'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useState, useTransition } from 'react'
import { Button } from '@indus/ops-ui/controls'
import { Banner } from '@indus/ops-ui/status'
import { keepRevisedAction } from '../../app/(console)/enquiries/[ref]/compare/actions/picks'
import type { CompareStateView } from '../../data/compare'

/**
 * Board 153's states on Compare (S16-T05): one banner, the most severe first, with its recovery action; the rest
 * behind "+n more" (C23), disclosed in place.
 */
export default function CompareStates({
  enquiryRef,
  states,
}: {
  enquiryRef: string
  states: CompareStateView[]
}) {
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const [pending, start] = useTransition()
  const [error, setError] = useState<string | null>(null)
  if (!states.length) return null
  const order = { bad: 0, warn: 1, info: 2 } as const
  const sorted = [...states].sort((a, b) => order[a.tone] - order[b.tone])
  const shown = open ? sorted : sorted.slice(0, 1)
  return (
    <div data-part="compare-states" className="flex flex-col gap-2">
      {shown.map((s) => (
        <Banner
          key={s.key}
          tone={s.tone}
          title={s.title}
          actions={
            s.actions.length ? (
              <span className="inline-flex items-center gap-3">
                {s.actions.map((a) =>
                  a.href ? (
                    <Link key={a.label} href={a.href as Route} className="io-focus">
                      {a.label}
                    </Link>
                  ) : a.keepV2 ? (
                    <Button
                      key={a.label}
                      type="button"
                      variant="link"
                      disabled={pending}
                      onClick={() =>
                        start(async () => {
                          const r = await keepRevisedAction({
                            enquiryRef,
                            enquiryLineId: a.keepV2!.lineId,
                          })
                          if (r.success) router.refresh()
                          else setError(r.error)
                        })
                      }
                    >
                      {a.label}
                    </Button>
                  ) : null
                )}
              </span>
            ) : undefined
          }
        >
          {s.body}
        </Banner>
      ))}
      {sorted.length > 1 ? (
        <Button
          type="button"
          variant="link"
          size="xs"
          className="self-start"
          aria-expanded={open}
          onClick={() => setOpen((o) => !o)}
        >
          {open ? 'Show fewer' : `+${sorted.length - 1} more`}
        </Button>
      ) : null}
      {error ? <span className="text-io-bad text-[12px]">{error}</span> : null}
    </div>
  )
}
