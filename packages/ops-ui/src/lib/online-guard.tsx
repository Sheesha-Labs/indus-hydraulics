'use client'

import { createContext, useContext, type ReactNode } from 'react'

/**
 * The desktop offline guard (S36-T04, board 223; no offline queue, architecture §1.5): while the browser is
 * offline, buttons that send, approve or save are disabled with the reason, and nothing is queued. The console
 * shell provides `offline`; without a provider everything is enabled (the kit, tests).
 */
export const OFFLINE_REASON = 'Offline · waits until you reconnect'

const OnlineGuardContext = createContext(false)

export function OnlineGuardProvider({
  offline,
  children,
}: {
  offline: boolean
  children: ReactNode
}) {
  return <OnlineGuardContext value={offline}>{children}</OnlineGuardContext>
}

/** { disabled, reason } for a mutating button. */
export function useActionGuard(): { disabled: boolean; reason: string | null } {
  const offline = useContext(OnlineGuardContext)
  return { disabled: offline, reason: offline ? OFFLINE_REASON : null }
}
