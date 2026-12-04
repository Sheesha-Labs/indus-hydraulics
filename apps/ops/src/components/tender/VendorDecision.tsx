'use client'

import { OptionGroup } from '@indus/ops-ui/assistant'
import { Button } from '@indus/ops-ui/controls'
import { useToast } from '@indus/ops-ui/overlay'
import { useRouter } from 'next/navigation'
import { useState, useTransition } from 'react'
import {
  checkMakesAgainAction,
  decideVendorCheckAction,
} from '../../app/(console)/enquiries/[ref]/tender/actions/vendors'

/**
 * Board 175's decision for a not-listed offer: two option cards ("Offer as alternative with a deviation", "Exclude
 * and ask for <listed makes>") and a quieter "Exclude only". A deviation needs a justification. No header primary:
 * the choice is the card, then "Record decision".
 */
export function VendorDecision({
  enquiryRef,
  checkId,
  listed,
  suppliers,
}: {
  enquiryRef: string
  checkId: string
  listed: string
  suppliers: string
}) {
  const { toast } = useToast()
  const router = useRouter()
  const [choice, setChoice] = useState<'deviate' | 'offer_approved_make'>('offer_approved_make')
  const [why, setWhy] = useState('')
  const [pending, start] = useTransition()
  const decide = (decision: 'deviate' | 'offer_approved_make' | 'exclude') =>
    start(async () => {
      const r = await decideVendorCheckAction({
        enquiryRef,
        checkId,
        decision,
        justification: decision === 'deviate' ? why : null,
      })
      if (!r.success) toast({ kind: 'error', title: r.error })
      else {
        toast({
          kind: 'success',
          title: r.data.relayed ? 'Recorded; the RFQ update waits in Review' : 'Decision recorded',
        })
        router.refresh()
      }
    })
  return (
    <div className="flex flex-col gap-3">
      <OptionGroup
        name={`vendor-${checkId}`}
        value={choice}
        onValueChange={(v) => setChoice(v as typeof choice)}
        items={[
          {
            value: 'deviate',
            title: 'Offer as alternative with a deviation',
            sub: 'Prints on the deviation list',
          },
          {
            value: 'offer_approved_make',
            title: `Exclude and ask for ${listed}`,
            sub: `Draft to ${suppliers}`,
          },
        ]}
      />
      {choice === 'deviate' ? (
        <label className="flex flex-col gap-1.5 text-[12px]">
          <span className="text-io-ink-2 font-medium">Why the alternative is acceptable</span>
          <textarea
            className="border-io-stroke rounded-io-ctl bg-io-card io-focus-field border px-3 py-2 text-[13px]"
            rows={3}
            value={why}
            onChange={(e) => setWhy(e.target.value)}
          />
        </label>
      ) : null}
      <div className="flex items-center gap-3">
        <Button
          variant="secondary"
          size="sm"
          busy={pending}
          disabled={pending || (choice === 'deviate' && why.trim().length < 10)}
          onClick={() => decide(choice)}
        >
          Record decision
        </Button>
        <Button variant="link" size="xs" disabled={pending} onClick={() => decide('exclude')}>
          Exclude only
        </Button>
      </div>
    </div>
  )
}

/** "Check again": asks approved_makes_check for the tender now. */
export function CheckAgainButton({ enquiryRef }: { enquiryRef: string }) {
  const { toast } = useToast()
  const [pending, start] = useTransition()
  return (
    <Button
      variant="secondary"
      size="sm"
      busy={pending}
      onClick={() =>
        start(async () => {
          const r = await checkMakesAgainAction({ enquiryRef })
          toast(
            r.success
              ? { kind: 'success', title: 'Checking the offers again' }
              : { kind: 'error', title: r.error }
          )
        })
      }
    >
      Check again
    </Button>
  )
}
