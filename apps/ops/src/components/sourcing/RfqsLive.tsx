'use client'

import { useRouter } from 'next/navigation'
import { useLiveKeys } from '../../lib/live-keys'

/** Refreshes the RFQs tab when a recipient's status moves (the enquiry's `record:<ref>.rfqs` key). Renders nothing. */
export default function RfqsLive({ enquiryRef }: { enquiryRef: string }) {
  const router = useRouter()
  useLiveKeys([`record:${enquiryRef}.rfqs`], { onChange: () => router.refresh() })
  return null
}
