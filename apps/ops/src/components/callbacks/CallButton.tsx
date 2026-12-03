'use client'

import { useRouter } from 'next/navigation'
import { markCallingAction } from '../../app/(console)/callbacks/actions/callbacks'

/**
 * "Call": a tel: link (the phone or a softphone dials) that also records the call-back as Calling. The link is
 * followed whatever the record step does.
 */
export default function CallButton({
  id,
  phone,
  name,
}: {
  id: string
  phone: string
  name: string
}) {
  const router = useRouter()
  return (
    <a
      href={`tel:${phone}`}
      aria-label={`Call ${name}`}
      onClick={() => {
        void markCallingAction({ id }).then(() => router.refresh())
      }}
      className="bg-io-accent text-io-card rounded-io-ctl io-focus hover:bg-io-accent-hover inline-flex h-8 items-center px-3 text-[12.5px] font-medium"
    >
      Call
    </a>
  )
}
