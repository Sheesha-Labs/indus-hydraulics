'use client'

import type { Route } from 'next'
import { useRouter } from 'next/navigation'
import type { ReactNode } from 'react'
import { Drawer } from '@indus/ops-ui/overlay'

/**
 * Board 149's docked drawer beside the grid, opened by `?landed=<quoteLineId>` so it can be linked; × and Escape
 * go back to the Compare URL without the param (focus returns to the page's main heading).
 */
export default function LandedDrawer({
  closeHref,
  eyebrow,
  title,
  children,
}: {
  closeHref: string
  eyebrow: string
  title: string
  children: ReactNode
}) {
  const router = useRouter()
  return (
    <Drawer
      open
      modal={false}
      variant="shell"
      width={480}
      eyebrow={eyebrow}
      title={title}
      onOpenChange={(o) => {
        if (!o) router.push(closeHref as Route, { scroll: false })
      }}
      className="sticky top-0 max-h-[calc(100vh-120px)]"
    >
      {children}
    </Drawer>
  )
}
