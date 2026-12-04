'use client'

import { Button, ButtonLink } from '@indus/ops-ui/controls'
import { useToast } from '@indus/ops-ui/overlay'
import { Chip } from '@indus/ops-ui/status'
import { useRouter } from 'next/navigation'
import { useRef, useTransition } from 'react'
import {
  backfillFxMonthlyAction,
  checkAnthropicAction,
  fetchFxNowAction,
} from '../../app/(console)/settings/integrations/actions/checks'
import type { CardState, IntegrationCard } from '../../server/integrations/status'

const CHIP: Record<CardState, { tone: 'ok' | 'bad' | 'warn' | 'n'; label: string }> = {
  connected: { tone: 'ok', label: 'Connected' },
  error: { tone: 'bad', label: 'Error' },
  disconnected: { tone: 'bad', label: 'Disconnected' },
  paused: { tone: 'warn', label: 'Paused' },
  not_connected: { tone: 'n', label: 'Not connected' },
}

/** Board 218: one card per connection with its state, last sync, the line that needs attention and its actions. */
export default function IntegrationCards({
  cards,
  isOwner = false,
}: {
  cards: readonly IntegrationCard[]
  isOwner?: boolean
}) {
  const [pending, start] = useTransition()
  const pdf = useRef<HTMLInputElement>(null)
  const backfill = (file: File) =>
    start(async () => {
      const r = await backfillFxMonthlyAction({ file })
      toast(
        !r.success
          ? { kind: 'error', title: r.error }
          : {
              kind: r.data.failed ? 'warning' : 'success',
              title: `${r.data.days} days read · ${r.data.stored} rates stored${r.data.failed ? ` · ${r.data.failed} failed the checks` : ''}`,
            }
      )
      router.refresh()
    })
  const { toast } = useToast()
  const router = useRouter()
  const check = (c: IntegrationCard) =>
    start(async () => {
      if (c.check === 'fx_fetch') {
        const r = await fetchFxNowAction({})
        toast(
          r.success
            ? { kind: 'success', title: 'Fetching the Central Bank rates' }
            : { kind: 'error', title: r.error }
        )
      } else if (c.check === 'anthropic') {
        const r = await checkAnthropicAction({})
        toast(
          !r.success
            ? { kind: 'error', title: r.error }
            : r.data.ok
              ? { kind: 'success', title: `Anthropic OK · ${r.data.latencyMs} ms` }
              : { kind: 'error', title: r.data.message }
        )
        router.refresh()
      }
    })
  return (
    <ul data-part="integration-cards" className="m-0 grid list-none grid-cols-2 gap-4 p-0">
      {cards.map((c) => (
        <li
          key={c.key}
          className="rounded-io-card border-io-line bg-io-card flex flex-col gap-2 border px-[18px] py-4"
        >
          <span className="flex items-center justify-between gap-2">
            <span className="flex flex-col">
              <span className="text-[15px] font-medium">{c.name}</span>
              <span className="text-io-ink-3 text-[12px]">{c.purpose}</span>
            </span>
            <Chip tone={CHIP[c.state].tone} label={CHIP[c.state].label} />
          </span>
          {c.lines.map((l) => (
            <span key={l} className="text-io-ink-2 text-[12.5px]">
              {l}
            </span>
          ))}
          <span className="mt-1 flex flex-wrap gap-2">
            {c.reconnect ? (
              <ButtonLink href={c.reconnect} variant="secondary" size="sm">
                Reconnect
              </ButtonLink>
            ) : null}
            {c.check ? (
              <Button variant="secondary" size="sm" busy={pending} onClick={() => check(c)}>
                {c.check === 'fx_fetch' ? 'Fetch now' : 'Check now'}
              </Button>
            ) : null}
            {c.check === 'fx_fetch' && isOwner ? (
              <>
                <Button
                  variant="ghost"
                  size="sm"
                  busy={pending}
                  onClick={() => pdf.current?.click()}
                >
                  Back-fill from the monthly PDF
                </Button>
                <input
                  ref={pdf}
                  type="file"
                  accept="application/pdf,.pdf"
                  className="sr-only"
                  aria-label="Central Bank monthly rates PDF"
                  tabIndex={-1}
                  onChange={(e) => {
                    const f = e.target.files?.[0]
                    e.target.value = ''
                    if (f) backfill(f)
                  }}
                />
              </>
            ) : null}
            {c.details ? (
              <ButtonLink href={c.details} variant="ghost" size="sm">
                Details
              </ButtonLink>
            ) : null}
          </span>
        </li>
      ))}
    </ul>
  )
}
