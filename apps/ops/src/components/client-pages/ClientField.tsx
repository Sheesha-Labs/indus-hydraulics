'use client'

import { useId, type ReactNode } from 'react'

/** A labelled field on a client page: uppercase label (board 229 "PURCHASE ORDER NUMBER"), 44 px control. */
export function ClientInput({
  label,
  value,
  onChange,
  type = 'text',
  autoComplete,
  required,
}: {
  label: string
  value: string
  onChange: (v: string) => void
  type?: 'text' | 'email'
  autoComplete?: string
  required?: boolean
}) {
  const id = useId()
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="io-eyebrow">
        {label}
      </label>
      <input
        id={id}
        type={type}
        value={value}
        required={required}
        autoComplete={autoComplete}
        onChange={(e) => onChange(e.target.value)}
        className="io-focus-field border-io-stroke rounded-io-ctl bg-io-card h-io-btn-client border px-3 text-[15px]"
      />
    </div>
  )
}

export function ClientTextarea({
  label,
  value,
  onChange,
  rows = 5,
  hint,
}: {
  label: string
  value: string
  onChange: (v: string) => void
  rows?: number
  hint?: ReactNode
}) {
  const id = useId()
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="io-eyebrow">
        {label}
      </label>
      <textarea
        id={id}
        rows={rows}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="io-focus-field border-io-stroke rounded-io-ctl bg-io-card border px-3 py-2.5 text-[15px] leading-[1.5]"
      />
      {hint}
    </div>
  )
}

/** Hidden from people; a bot fills it, and the submission is dropped quietly (08 §6 abuse controls). */
export function Honeypot({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <div aria-hidden="true" className="sr-only">
      <label>
        Website
        <input
          tabIndex={-1}
          autoComplete="off"
          value={value}
          onChange={(e) => onChange(e.target.value)}
        />
      </label>
    </div>
  )
}
