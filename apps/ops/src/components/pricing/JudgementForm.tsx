'use client'

import { useRouter } from 'next/navigation'
import { useState, useTransition } from 'react'
import { Button, Select } from '@indus/ops-ui/controls'
import { requestJudgementAction } from '../../app/(console)/enquiries/[ref]/pricing/actions/pricing'

/**
 * Board 107 from Pricing: "Ask for a decision". The card arrives in Review (and on this page) with each option's
 * consequence computed; nothing changes until you choose one there.
 */
type Kind =
  | 'below_floor_line'
  | 'price_ambiguity'
  | 'client_target_price'
  | 'credit_terms'
  | 'alternative_make'

const KINDS: { value: Kind; label: string; value_label: string | null; line: boolean }[] = [
  {
    value: 'below_floor_line',
    label: 'A line below the floor',
    value_label: 'Margin %',
    line: true,
  },
  {
    value: 'price_ambiguity',
    label: 'Client asks for a discount',
    value_label: 'Discount %',
    line: false,
  },
  {
    value: 'client_target_price',
    label: 'Client target price',
    value_label: 'Target unit price',
    line: true,
  },
  {
    value: 'credit_terms',
    label: 'Client asks for credit',
    value_label: 'Days asked',
    line: false,
  },
  { value: 'alternative_make', label: 'Alternative make offered', value_label: null, line: true },
]

export default function JudgementForm({
  enquiryRef,
  quotationId,
  lines,
}: {
  enquiryRef: string
  quotationId: string
  lines: { enquiryLineId: string; no: number; description: string }[]
}) {
  const router = useRouter()
  const [kind, setKind] = useState<Kind>('below_floor_line')
  const [line, setLine] = useState(lines[0]?.enquiryLineId ?? '')
  const [value, setValue] = useState('')
  const [note, setNote] = useState('')
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const [pending, start] = useTransition()
  const k = KINDS.find((x) => x.value === kind)!
  return (
    <section
      aria-label="Ask for a decision"
      className="rounded-io-card border-io-line bg-io-card flex flex-col gap-2.5 border px-5 py-4"
    >
      <h2 className="io-eyebrow m-0">Ask for a decision</h2>
      <Select
        aria-label="Decision"
        value={kind}
        options={KINDS.map((x) => ({ value: x.value, label: x.label }))}
        onChange={(e) => setKind(e.target.value as Kind)}
      />
      {k.line ? (
        <Select
          aria-label="Line"
          value={line}
          options={lines.map((l) => ({
            value: l.enquiryLineId,
            label: `Line ${l.no} · ${l.description}`,
          }))}
          onChange={(e) => setLine(e.target.value)}
        />
      ) : null}
      {k.value_label ? (
        <label className="text-io-ink-3 flex flex-col gap-1 text-[11.5px]">
          {k.value_label}
          <input
            inputMode="decimal"
            value={value}
            onChange={(e) => setValue(e.target.value)}
            className="io-focus-field border-io-stroke rounded-io-ctl bg-io-card text-io-ink h-9 border px-2.5 text-[13px]"
          />
        </label>
      ) : null}
      <label className="text-io-ink-3 flex flex-col gap-1 text-[11.5px]">
        What the client said (optional)
        <textarea
          rows={2}
          value={note}
          onChange={(e) => setNote(e.target.value)}
          className="io-focus-field border-io-stroke rounded-io-ctl bg-io-card text-io-ink border px-2.5 py-1.5 text-[12.5px]"
        />
      </label>
      <div>
        <Button
          size="sm"
          variant="secondary"
          disabled={pending}
          onClick={() =>
            start(async () => {
              const r = await requestJudgementAction({
                enquiryRef,
                quotationId,
                kind,
                enquiryLineId: k.line ? line || null : null,
                ...(value ? { value } : {}),
                ...(note ? { note } : {}),
              })
              setMsg(
                r.success
                  ? { ok: true, text: 'The decision card is being prepared.' }
                  : { ok: false, text: r.error }
              )
              router.refresh()
            })
          }
        >
          Prepare the decision
        </Button>
      </div>
      {msg ? (
        <p
          role={msg.ok ? 'status' : 'alert'}
          className={msg.ok ? 'text-io-ink-2 m-0 text-[12px]' : 'text-io-bad m-0 text-[12px]'}
        >
          {msg.text}
        </p>
      ) : null}
    </section>
  )
}
