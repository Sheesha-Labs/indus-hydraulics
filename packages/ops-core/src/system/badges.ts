/**
 * Inline "held" badges (S36-T01, board 220): every item a system state holds up says so on its row. Pure; the
 * page passes the rows it already loaded and the active states. Times are Asia/Dubai, 24-hour.
 */
export interface HeldStates {
  /** The AI service is not responding (the circuit is open). */
  aiDown: boolean
  /** The Assistant is paused (by a person). */
  assistantPaused: boolean
  /** Mailboxes by id: disconnected, paused or behind. */
  mailboxes: Readonly<Record<string, 'disconnected' | 'paused' | 'behind' | undefined>>
  /** The budget pauses research. */
  researchPaused: boolean
  /** Zoho is failing since this time. */
  zohoFailingSince: Date | null
  /** Today's FX is late; pricing uses this day's rates (YYYY-MM-DD). */
  fxFrom: string | null
}

export type HeldItem =
  | { kind: 'mail'; mailboxId: string; awaitingClassification: boolean }
  | {
      kind: 'outbound'
      mailboxId: string
      /** "sales@" for "Waiting for sales@". */
      mailboxLabel?: string
      status: string
      holdReason?: string | null
      scheduledFor?: Date | null
    }
  | { kind: 'rfq'; replyMailboxId: string }
  | { kind: 'research' }
  | { kind: 'invoice'; lastCheckedAt: Date | null }
  | { kind: 'quotation'; pricing: boolean }

export interface HeldBadgeSpec {
  label: string
  tone: 'warn' | 'n' | 'info' | 'bad'
}

const clock = (at: Date) =>
  new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Dubai',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(at)
const day = (iso: string) =>
  new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Dubai',
    day: 'numeric',
    month: 'short',
  }).format(new Date(`${iso}T12:00:00Z`))

export function badgeFor(item: HeldItem, s: HeldStates): HeldBadgeSpec | null {
  switch (item.kind) {
    case 'mail': {
      const box = s.mailboxes[item.mailboxId]
      if (box === 'paused' || box === 'disconnected')
        return item.awaitingClassification ? { label: 'Not read yet', tone: 'n' } : null
      if (item.awaitingClassification && (s.aiDown || s.assistantPaused))
        return { label: 'In queue', tone: 'n' }
      return null
    }
    case 'outbound': {
      if (!['scheduled', 'held', 'waiting_for_mailbox'].includes(item.status)) return null
      const box = s.mailboxes[item.mailboxId]
      if (box === 'disconnected' || item.status === 'waiting_for_mailbox')
        return { label: `Waiting for ${item.mailboxLabel ?? 'the mailbox'}`, tone: 'warn' }
      if (s.assistantPaused) return { label: 'Sends on resume', tone: 'n' }
      if (item.status === 'held' && item.scheduledFor)
        return { label: `Queued ${clock(item.scheduledFor)}`, tone: 'n' }
      return null
    }
    case 'rfq':
      return s.mailboxes[item.replyMailboxId] === 'behind'
        ? { label: 'Replies may be late', tone: 'warn' }
        : null
    case 'research':
      return s.researchPaused ? { label: 'Research paused', tone: 'warn' } : null
    case 'invoice':
      return s.zohoFailingSince
        ? {
            label: `Not checked since ${clock(item.lastCheckedAt ?? s.zohoFailingSince)}`,
            tone: 'warn',
          }
        : null
    case 'quotation':
      return item.pricing && s.fxFrom ? { label: `FX from ${day(s.fxFrom)}`, tone: 'info' } : null
  }
}
