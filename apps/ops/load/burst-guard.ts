/** S37-T02 · the mail burst writes only to an Indus mailbox, and only a bounded number of messages. */
export function burstRefusal(p: {
  to: string
  count: number
  indusMailboxes: readonly string[]
}): string | null {
  if (!p.indusMailboxes.includes(p.to.toLowerCase()))
    return 'the recipient must be one of the two Indus mailboxes'
  if (!Number.isInteger(p.count) || p.count < 1 || p.count > 50) return 'count must be 1–50'
  return null
}
