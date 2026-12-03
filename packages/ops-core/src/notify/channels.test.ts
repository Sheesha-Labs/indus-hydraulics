import { describe, expect, it } from 'vitest'
import {
  DEFAULT_CHANNELS,
  defaultChannels,
  isLockedNotification,
  isUrgentEvent,
  normaliseChannels,
  PREFERENCE_EVENTS,
  refuseChange,
  summaryChannel,
} from './channels'

describe('notification channels (board 181)', () => {
  it('locks the three safety alerts on every channel', () => {
    for (const e of ['bank_detail_change', 'mailbox_disconnected', 'assistant_paused']) {
      expect(isLockedNotification(e)).toBe(true)
      expect(normaliseChannels(e, ['off'])).toEqual(['in_app', 'push', 'email', 'brief_only'])
      expect(refuseChange(e)).toBe('This safety alert is always on')
    }
    expect(isLockedNotification('new_enquiry')).toBe(false)
    expect(refuseChange('new_enquiry')).toBeNull()
  })

  it('normalises a chosen set: off alone, or the ticks without off', () => {
    expect(normaliseChannels('new_enquiry', [])).toEqual(['off'])
    expect(normaliseChannels('new_enquiry', ['off', 'push'])).toEqual(['push'])
    expect(normaliseChannels('new_enquiry', ['email', 'in_app'])).toEqual(['in_app', 'email'])
  })

  it('summarises with the highest channel: off < brief < in-app < email < push', () => {
    expect(summaryChannel(['off'])).toBe('off')
    expect(summaryChannel(['brief_only'])).toBe('brief_only')
    expect(summaryChannel(['in_app', 'brief_only'])).toBe('in_app')
    expect(summaryChannel(['in_app', 'email'])).toBe('email')
    expect(summaryChannel(['email', 'push'])).toBe('push')
  })

  it('has a drawn default for every row and in-app for anything else', () => {
    for (const e of PREFERENCE_EVENTS) expect(DEFAULT_CHANNELS[e].length).toBeGreaterThan(0)
    expect(defaultChannels('supplier_late')).toEqual(['brief_only'])
    expect(defaultChannels('fx_moved')).toEqual(['in_app'])
  })

  it('treats locked and high-stakes events as urgent', () => {
    expect(isUrgentEvent('bank_detail_change')).toBe(true)
    expect(isUrgentEvent('po_received')).toBe(true)
    expect(isUrgentEvent('quote_captured')).toBe(false)
  })
})
