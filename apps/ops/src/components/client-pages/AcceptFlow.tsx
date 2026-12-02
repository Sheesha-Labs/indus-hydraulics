'use client'

import { useEffect, useRef, useState, useTransition } from 'react'
import { Button } from '@indus/ops-ui/controls'
import { WizardSteps } from '@indus/ops-ui/timeline'
import {
  acceptQuotationAction,
  createPoUploadUrlAction,
  validateAcceptStepAction,
} from '../../app/(client)/q/[token]/accept/actions'
import { STEPS } from '../../app/(client)/q/[token]/accept/schema'
import { ClientInput, ClientTextarea, Honeypot } from './ClientField'
import FileDrop, { type UploadedFile } from './FileDrop'

/**
 * Board 229 · Accept this quotation: 1 You · 2 Purchase order · 3 Delivery · 4 Confirm, Continue / Back. Each step is
 * checked on the server (the token re-verified); Confirm sends the acceptance once. An acceptance without a PO
 * number or file lands as "PO arrives · PO to follow".
 */
export default function AcceptFlow({
  token,
  number,
  salesEmail,
  maxMb,
  deliveryPrefill,
}: {
  token: string
  number: string
  salesEmail: string | null
  maxMb: number
  deliveryPrefill: string
}) {
  const [step, setStep] = useState(1)
  const mountedAt = useRef(0)
  useEffect(() => {
    if (!mountedAt.current) mountedAt.current = performance.now()
  }, [])
  const [name, setName] = useState('')
  const [role, setRole] = useState('')
  const [email, setEmail] = useState('')
  const [poNumber, setPoNumber] = useState('')
  const [poToFollow, setPoToFollow] = useState(false)
  const [po, setPo] = useState<UploadedFile[]>([])
  const [delivery, setDelivery] = useState(deliveryPrefill)
  const [notes, setNotes] = useState('')
  const [website, setWebsite] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [pending, start] = useTransition()

  const data = (n: number) =>
    n === 1
      ? { name, role: role || undefined, email }
      : n === 2
        ? { poNumber: poNumber || undefined, poToFollow, po: po[0] }
        : { deliveryAddress: delivery || undefined, notes: notes || undefined }

  function checkStep() {
    setError(null)
    start(async () => {
      const r = await validateAcceptStepAction({ token, step, data: data(step) })
      if (!r.success) setError(r.error)
      else if (!r.data.ok) setError(r.data.error)
      else setStep(step + 1)
    })
  }

  function sendAcceptance() {
    setError(null)
    start(async () => {
      const r = await acceptQuotationAction({
        token,
        name,
        ...(role ? { role } : {}),
        email,
        ...(poNumber ? { poNumber } : {}),
        poToFollow,
        ...(po[0] ? { po: po[0] } : {}),
        ...(delivery ? { deliveryAddress: delivery } : {}),
        ...(notes ? { notes } : {}),
        website,
        fillMs: Math.round(performance.now() - mountedAt.current),
      })
      if (!r.success) setError(r.error)
      else window.location.assign(`/q/${token}/accept?done=1`)
    })
  }

  return (
    <div data-part="accept-flow" className="flex max-w-[520px] flex-col gap-6">
      <WizardSteps
        steps={STEPS}
        current={step}
        aria-label="Accepting the quotation"
        className="hidden sm:flex"
      />
      <p className="text-io-ink-2 m-0 text-[13px] sm:hidden" aria-hidden="true">
        Step {step} of {STEPS.length} · {STEPS[step - 1]}
      </p>
      <form
        className="flex flex-col gap-5"
        onSubmit={(e) => {
          e.preventDefault()
          if (step < 4) checkStep()
          else sendAcceptance()
        }}
      >
        <Honeypot value={website} onChange={setWebsite} />
        {step === 1 ? (
          <>
            <ClientInput
              label="Your name"
              value={name}
              onChange={setName}
              autoComplete="name"
              required
            />
            <ClientInput
              label="Your role"
              value={role}
              onChange={setRole}
              autoComplete="organization-title"
            />
            <ClientInput
              label="Your email"
              type="email"
              value={email}
              onChange={setEmail}
              autoComplete="email"
              required
            />
          </>
        ) : step === 2 ? (
          <>
            <ClientInput label="Purchase order number" value={poNumber} onChange={setPoNumber} />
            <FileDrop
              token={token}
              slot={createPoUploadUrlAction}
              label="Drop your PO here, or browse"
              hint={`PDF, JPEG or PNG, up to ${maxMb} MB`}
              maxMb={maxMb}
              value={po}
              onChange={setPo}
            />
            <label className="flex items-center gap-2.5 text-[14px]">
              <input
                type="checkbox"
                checked={poToFollow}
                onChange={(e) => setPoToFollow(e.target.checked)}
                className="io-focus size-[18px]"
              />
              PO to follow
            </label>
            {salesEmail ? (
              <p className="text-io-ink-3 m-0 text-[13px]">
                You can also email your PO to {salesEmail}.
              </p>
            ) : null}
          </>
        ) : step === 3 ? (
          <>
            <ClientTextarea
              label="Delivery address"
              value={delivery}
              onChange={setDelivery}
              rows={3}
            />
            <ClientTextarea label="Notes" value={notes} onChange={setNotes} rows={3} />
          </>
        ) : (
          <dl
            data-part="accept-summary"
            className="m-0 grid grid-cols-[auto_1fr] gap-x-6 gap-y-2 text-[14px]"
          >
            <dt className="text-io-ink-3">Quotation</dt>
            <dd className="m-0">{number}</dd>
            <dt className="text-io-ink-3">Accepted by</dt>
            <dd className="m-0">
              {[name, role].filter(Boolean).join(', ')} · {email}
            </dd>
            <dt className="text-io-ink-3">Purchase order</dt>
            <dd className="m-0">
              {poToFollow || (!poNumber && !po.length)
                ? 'To follow'
                : [poNumber, po[0]?.filename].filter(Boolean).join(' · ')}
            </dd>
            <dt className="text-io-ink-3">Delivery</dt>
            <dd className="m-0 whitespace-pre-line">{delivery || 'As quoted'}</dd>
          </dl>
        )}
        {error ? (
          <p role="alert" className="text-io-bad m-0 text-[13.5px]">
            {error}
          </p>
        ) : null}
        <div className="flex justify-end gap-3">
          {step > 1 ? (
            <Button
              type="button"
              variant="secondary"
              size="client"
              onClick={() => setStep(step - 1)}
            >
              Back
            </Button>
          ) : null}
          <Button type="submit" variant="navy" size="client" busy={pending}>
            {step < 4 ? 'Continue' : 'Confirm acceptance'}
          </Button>
        </div>
      </form>
    </div>
  )
}
