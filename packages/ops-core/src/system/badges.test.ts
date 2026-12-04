import { describe, expect, it } from 'vitest'
import { badgeFor, type HeldStates } from './badges'

const none: HeldStates = {
  aiDown: false,
  assistantPaused: false,
  mailboxes: {},
  researchPaused: false,
  zohoFailingSince: null,
  fxFrom: null,
}

describe('held badges (S36-T01, board 220)', () => {
  it('mail: in queue while the AI is down; not read yet on a paused mailbox', () => {
    const m = { kind: 'mail' as const, mailboxId: 'a', awaitingClassification: true }
    expect(badgeFor(m, none)).toBeNull()
    expect(badgeFor(m, { ...none, aiDown: true })).toEqual({ label: 'In queue', tone: 'n' })
    expect(badgeFor(m, { ...none, mailboxes: { a: 'paused' } })).toEqual({
      label: 'Not read yet',
      tone: 'n',
    })
    expect(badgeFor({ ...m, awaitingClassification: false }, { ...none, aiDown: true })).toBeNull()
  })

  it('outbound: waiting for the mailbox, sends on resume, queued for its slot', () => {
    const o = { kind: 'outbound' as const, mailboxId: 'a', status: 'scheduled' }
    expect(badgeFor(o, { ...none, mailboxes: { a: 'disconnected' } })?.label).toBe(
      'Waiting for the mailbox'
    )
    expect(badgeFor(o, { ...none, assistantPaused: true })?.label).toBe('Sends on resume')
    expect(
      badgeFor({ ...o, status: 'held', scheduledFor: new Date('2026-12-05T04:30:00Z') }, none)
        ?.label
    ).toBe('Queued 08:30')
    expect(badgeFor({ ...o, status: 'sent' }, { ...none, assistantPaused: true })).toBeNull()
  })

  it('RFQ, research, invoice and quotation', () => {
    expect(
      badgeFor({ kind: 'rfq', replyMailboxId: 'p' }, { ...none, mailboxes: { p: 'behind' } })?.label
    ).toBe('Replies may be late')
    expect(badgeFor({ kind: 'research' }, { ...none, researchPaused: true })?.label).toBe(
      'Research paused'
    )
    expect(
      badgeFor(
        { kind: 'invoice', lastCheckedAt: new Date('2026-12-04T03:30:00Z') },
        { ...none, zohoFailingSince: new Date('2026-12-04T03:00:00Z') }
      )?.label
    ).toBe('Not checked since 07:30')
    expect(
      badgeFor({ kind: 'quotation', pricing: true }, { ...none, fxFrom: '2026-11-18' })?.label
    ).toBe('FX from 18 Nov')
  })
})
