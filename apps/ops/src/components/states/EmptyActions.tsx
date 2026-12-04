'use client'

import { Button } from '@indus/ops-ui/controls'
import { useShellLive } from '@indus/ops-ui/shell'
import { STATE_LINK } from '@indus/ops-ui/states'
import type { Route } from 'next'
import { usePathname, useRouter, useSearchParams } from 'next/navigation'

/** An empty state's "Search a part": opens the command bar. */
export function OpenCommandButton({ label }: { label: string }) {
  const { openCommand } = useShellLive()
  return (
    <Button variant="link" size="sm" className={STATE_LINK} onClick={() => openCommand?.()}>
      {label}
    </Button>
  )
}

/** An empty state's how-to: opens the Help panel on that article (`?help=<slug>`, S35-T04). */
export function OpenHelpButton({ label, slug }: { label: string; slug: string }) {
  const router = useRouter()
  const pathname = usePathname()
  const params = useSearchParams()
  return (
    <Button
      variant="link"
      size="sm"
      className={STATE_LINK}
      onClick={() => {
        const next = new URLSearchParams(params.toString())
        next.set('help', slug)
        router.push(`${pathname}?${next.toString()}` as Route, { scroll: false })
      }}
    >
      {label}
    </Button>
  )
}
