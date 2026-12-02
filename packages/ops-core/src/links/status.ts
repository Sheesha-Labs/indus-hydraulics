/**
 * What a client sees when a link is opened (S18-T01/T05, board 231). The row's status is the console's decision
 * (regenerate, replace, withdraw); expiry is the clock; `generating` is an active link whose document version has
 * no stored file yet (the quotation is approved and its PDF is still being rendered).
 */
export type ShareLinkStatusValue = 'active' | 'regenerated' | 'replaced' | 'withdrawn'

export type LinkState =
  'active' | 'expired' | 'regenerated' | 'replaced' | 'withdrawn' | 'generating'

export interface LinkStateInput {
  status: ShareLinkStatusValue
  expiresAt: Date
  /** The document's current version has a stored file (always true for the order status page). */
  fileReady: boolean
}

export function linkState(row: LinkStateInput, now: Date): LinkState {
  if (row.status === 'withdrawn') return 'withdrawn'
  if (row.status === 'regenerated') return 'regenerated'
  if (row.status === 'replaced') return 'replaced'
  if (row.expiresAt.getTime() <= now.getTime()) return 'expired'
  return row.fileReady ? 'active' : 'generating'
}

/** A fresh link may be asked for from an expired or regenerated link only (never withdrawn: Indus took it back). */
export function canRequestFreshLink(state: LinkState): boolean {
  return state === 'expired' || state === 'regenerated'
}

/** The client may accept, ask for changes or upload only on a live link. */
export function canSubmit(state: LinkState): boolean {
  return state === 'active' || state === 'generating'
}
