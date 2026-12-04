import { describe, expect, it } from 'vitest'
import {
  ACTION_LABELS,
  actionLabelOf,
  DONE_BY_ASSISTANT,
  notificationGroupOf,
  notificationTabsOf,
  notificationToneOf,
} from './feed'

const open = { severity: 'warning' as const, resolvedAt: null, resolvedReason: null }

describe('notification feed rules (board 180)', () => {
  it('puts open rows in Needs you and the Assistant’s finished work in Done for you', () => {
    expect(notificationTabsOf(open)).toEqual(['all', 'needs_you'])
    expect(
      notificationTabsOf({ ...open, resolvedAt: new Date(), resolvedReason: DONE_BY_ASSISTANT })
    ).toEqual(['all', 'done_for_you'])
    expect(
      notificationTabsOf({ ...open, resolvedAt: new Date(), resolvedReason: 'sweep' })
    ).toEqual(['all'])
  })

  it('greys resolved rows and reds urgent or critical ones', () => {
    expect(notificationToneOf(open)).toBe('warn')
    expect(notificationToneOf({ ...open, severity: 'info' })).toBe('n')
    expect(notificationToneOf({ ...open, severity: 'critical' })).toBe('bad')
    expect(notificationToneOf({ ...open, severity: 'urgent' })).toBe('bad')
    expect(notificationToneOf({ ...open, urgent: true, severity: 'info' })).toBe('bad')
    expect(notificationToneOf({ ...open, resolvedAt: new Date(), resolvedReason: 'x' })).toBe('n')
    expect(
      notificationToneOf({ ...open, resolvedAt: new Date(), resolvedReason: DONE_BY_ASSISTANT })
    ).toBe('ok')
  })

  it('groups Now (< 1 h), Today (same Dubai day) and Earlier', () => {
    const now = new Date('2026-12-04T10:00:00Z') // 14:00 Dubai
    expect(notificationGroupOf(new Date('2026-12-04T09:30:00Z'), now)).toBe('now')
    expect(notificationGroupOf(new Date('2026-12-04T05:00:00Z'), now)).toBe('today')
    // 19:59 UTC on the 3rd is 23:59 Dubai on the 3rd: earlier
    expect(notificationGroupOf(new Date('2026-12-03T19:59:00Z'), now)).toBe('earlier')
    // 20:01 UTC on the 3rd is 00:01 Dubai on the 4th: today
    expect(notificationGroupOf(new Date('2026-12-03T20:01:00Z'), now)).toBe('today')
  })

  it('gives every row exactly one of the five actions', () => {
    expect(actionLabelOf('po_received')).toBe('Review')
    expect(actionLabelOf('callback_overdue')).toBe('Call')
    expect(actionLabelOf('budget_threshold')).toBe('Decide')
    expect(actionLabelOf('po_received', 'Approve')).toBe('Approve')
    expect(actionLabelOf('po_received', 'Delete everything')).toBe('Review')
    expect(actionLabelOf('something_new')).toBe('Open')
    for (const e of ['new_enquiry', 'other', 'task_due'])
      expect(ACTION_LABELS).toContain(actionLabelOf(e))
  })
})
