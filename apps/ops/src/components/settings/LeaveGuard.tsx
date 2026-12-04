'use client'

import { ConfirmDialog } from '@indus/ops-ui/overlay'
import type { Route } from 'next'
import { useRouter } from 'next/navigation'
import { useEffect, useState } from 'react'

/**
 * Board 219 "Unsaved changes" (S34-T05): while a settings form has changes, a click on an in-app link to another
 * page asks first. (Reloads and closing the tab are asked by the browser through useDirtyForm.) Next 16 has no
 * router events, so this listens to link clicks in the capture phase.
 */
export default function LeaveGuard({ changes }: { changes: number }) {
  const [href, setHref] = useState<string | null>(null)
  const router = useRouter()
  useEffect(() => {
    if (!changes) return
    const onClick = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey)
        return
      const a = (e.target as Element | null)?.closest?.('a[href]') as HTMLAnchorElement | null
      if (!a || a.target === '_blank' || a.hasAttribute('download')) return
      const url = new URL(a.href, window.location.href)
      if (url.origin !== window.location.origin || url.pathname === window.location.pathname) return
      e.preventDefault()
      e.stopPropagation()
      setHref(`${url.pathname}${url.search}${url.hash}`)
    }
    document.addEventListener('click', onClick, true)
    return () => document.removeEventListener('click', onClick, true)
  }, [changes])
  return (
    <ConfirmDialog
      open={href !== null}
      onOpenChange={(o) => {
        if (!o) setHref(null)
      }}
      title="Leave without saving?"
      consequences={[`${changes} change${changes === 1 ? '' : 's'} will be lost.`]}
      confirmLabel="Leave"
      cancelLabel="Stay"
      onConfirm={async () => {
        const to = href
        setHref(null)
        if (to) router.push(to as Route)
        return { success: true, data: null }
      }}
    />
  )
}
