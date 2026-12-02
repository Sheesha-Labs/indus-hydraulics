'use client'

import { useRouter } from 'next/navigation'
import { useEffect, useState } from 'react'

const EVERY_MS = 3_000
const FOR_MS = 30_000

/**
 * Board 231 "Preparing your PDF": the page asks again every 3 s for up to 30 s (the PDF is rendered after the
 * approval commits), then says to try again in a minute. A refresh is an RSC request, never counted as an open.
 */
export default function GeneratingRefresh() {
  const router = useRouter()
  const [gaveUp, setGaveUp] = useState(false)
  useEffect(() => {
    const started = Date.now()
    const id = setInterval(() => {
      if (Date.now() - started >= FOR_MS) {
        clearInterval(id)
        setGaveUp(true)
        return
      }
      router.refresh()
    }, EVERY_MS)
    return () => clearInterval(id)
  }, [router])
  return gaveUp ? (
    <p role="status" className="text-io-ink-2 m-0 text-[14px]">
      Try again in a minute.
    </p>
  ) : (
    <span
      role="status"
      aria-label="Preparing"
      className="bg-io-fill rounded-io-pill block h-2 w-[200px] overflow-hidden"
    >
      <span className="bg-io-line-2 block h-full w-1/3 motion-safe:animate-pulse" />
    </span>
  )
}
