'use client'

import { OptionGroup } from '@indus/ops-ui/assistant'
import { Button } from '@indus/ops-ui/controls'
import { Banner, Tag } from '@indus/ops-ui/status'
import type { Route } from 'next'
import Link from 'next/link'
import { useState, type ReactNode } from 'react'

/**
 * Board 127 · discovery states (S13-T04/T05/T06). Not a page: each state renders inside the screen it belongs to
 * (122 all covered; 123 loading, stopped, cap reached; 124 no candidates, sources unreachable, all known, all
 * high-risk, contact unverifiable, same supplier under two names). Uncertainty follows board 221; the Assistant
 * never contacts anyone during research and never fills a web form.
 */
export interface StateOption {
  value: string
  title: string
  sub?: string
  onConfirm: () => void
  disabled?: boolean
}

export type DiscoveryState =
  | { kind: 'all_covered' }
  | { kind: 'loading'; firstRegion: string }
  | {
      kind: 'stopped'
      at: string
      spent: string
      kept: number
      resume?: { label: string; onClick: () => void }
    }
  | { kind: 'cap_reached'; ref: string; cap: string; unfinished: number; options: StateOption[] }
  | { kind: 'no_candidates'; detail: string; options: StateOption[] }
  | { kind: 'sources_unreachable'; count: number; onRetry?: () => void }
  | { kind: 'all_known'; shortlistHref: string }
  | { kind: 'all_high_risk'; detail: string; options: StateOption[] }
  | { kind: 'contact_unverifiable'; name: string; onFormText: () => void; text?: string | null }
  | { kind: 'duplicate'; detail: string; options: StateOption[] }

function Frame({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section
      data-part="discovery-state"
      aria-label={title}
      className="rounded-io-card border-io-line bg-io-card flex flex-col gap-3 border px-[18px] py-4"
    >
      <span className="io-eyebrow">{title}</span>
      {children}
    </section>
  )
}

function Options({ name, options }: { name: string; options: StateOption[] }) {
  const [v, setV] = useState<string>(options[0]?.value ?? '')
  const chosen = options.find((o) => o.value === v)
  return (
    <div className="flex flex-col gap-3">
      <OptionGroup
        name={name}
        value={v}
        onValueChange={setV}
        items={options.map((o) => ({
          value: o.value,
          title: o.title,
          ...(o.sub ? { sub: o.sub } : {}),
        }))}
      />
      <div>
        <Button
          size="sm"
          variant="secondary"
          disabled={!chosen || chosen.disabled}
          onClick={() => chosen?.onConfirm()}
        >
          Continue
        </Button>
      </div>
    </div>
  )
}

export default function DiscoveryStates({ state }: { state: DiscoveryState }) {
  switch (state.kind) {
    case 'all_covered':
      return (
        <Frame title="Empty · all groups covered">
          <p className="text-io-ink m-0 text-[13px]">Every group has 2 or more known suppliers.</p>
          <p className="text-io-ink-3 m-0 text-[12.5px]">
            Find suppliers stays available for a wider field.
          </p>
        </Frame>
      )
    case 'loading':
      return (
        <Frame title="Run loading">
          <p className="m-0 flex items-center gap-2 text-[12.5px]">
            <Tag kind="assistant">Assistant</Tag>
            <span className="text-io-ink-2">Reading the brief · {state.firstRegion} first</span>
          </p>
          <div aria-hidden className="flex flex-col gap-2">
            <span className="bg-io-fill h-2.5 w-3/4 rounded" />
            <span className="bg-io-fill h-2.5 w-1/2 rounded" />
            <span className="bg-io-fill h-2.5 w-2/3 rounded" />
          </div>
        </Frame>
      )
    case 'stopped':
      return (
        <Frame title="Stopped by you">
          <p className="text-io-ink m-0 text-[13px]">
            Stopped at {state.at} · USD {state.spent} spent · {state.kept} candidate
            {state.kept === 1 ? '' : 's'} kept.
          </p>
          {state.resume ? (
            <div>
              <Button size="sm" variant="ghost" onClick={state.resume.onClick}>
                {state.resume.label}
              </Button>
            </div>
          ) : null}
        </Frame>
      )
    case 'cap_reached':
      return (
        <Frame title="Research budget reached">
          <Banner tone="warn" icon="warn">
            Cap of USD {state.cap} reached on {state.ref}. {state.unfinished} group
            {state.unfinished === 1 ? '' : 's'} unfinished.
          </Banner>
          <Options name="cap" options={state.options} />
        </Frame>
      )
    case 'no_candidates':
      return (
        <Frame title="No candidates found">
          <p className="text-io-ink m-0 text-[13px]">{state.detail}</p>
          <Options name="none" options={state.options} />
        </Frame>
      )
    case 'sources_unreachable':
      return (
        <Frame title="Sources unreachable">
          <p className="text-io-ink m-0 text-[13px]">
            {state.count} site{state.count === 1 ? '' : 's'} did not respond or asked not to be read
            (robots.txt). Ops never reads a page a site has closed to it.
          </p>
          {state.onRetry ? (
            <div>
              <Button size="sm" variant="secondary" onClick={state.onRetry}>
                Retry later
              </Button>
            </div>
          ) : null}
        </Frame>
      )
    case 'all_known':
      return (
        <Frame title="All candidates already known">
          <p className="text-io-ink m-0 text-[13px]">
            Every candidate is already in your directory.
          </p>
          <Link
            href={state.shortlistHref as Route}
            className="text-io-accent hover:text-io-accent-hover io-focus text-[12.5px]"
          >
            Open the shortlist →
          </Link>
        </Frame>
      )
    case 'all_high_risk':
      return (
        <Frame title="All candidates high-risk">
          <p className="text-io-ink m-0 text-[13px]">{state.detail}</p>
          <Options name="risk" options={state.options} />
        </Frame>
      )
    case 'contact_unverifiable':
      return (
        <Frame title="Contact unverifiable">
          <p className="text-io-ink m-0 text-[13px]">
            {state.name}: no email or phone on any page; the site has a contact form only.
          </p>
          <div>
            <Button size="sm" variant="secondary" onClick={state.onFormText}>
              Send via website form ↗
            </Button>
          </div>
          {state.text ? (
            <textarea
              readOnly
              aria-label="Text for the website form"
              value={state.text}
              rows={6}
              className="rounded-io-control border-io-line text-io-ink w-full border p-2 text-[12.5px]"
            />
          ) : null}
          <p className="text-io-ink-3 m-0 text-[12px]">
            You send it yourself; the Assistant can’t fill forms. The text is drafted for copying,
            with no client details.
          </p>
        </Frame>
      )
    case 'duplicate':
      return (
        <Frame title="Same supplier, two names">
          <p className="text-io-ink m-0 text-[13px]">{state.detail}</p>
          <Options name="dup" options={state.options} />
        </Frame>
      )
  }
}
