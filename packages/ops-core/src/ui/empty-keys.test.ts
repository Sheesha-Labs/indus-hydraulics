import { describe, expect, it } from 'vitest'
import {
  EMPTY_KEYS,
  EMPTY_KEY_LIST,
  emptyCopy,
  emptySlug,
  fillRoute,
  type EmptyEntry,
} from './empty-keys'

const BOARD_225 = [
  ['today', 'Open the import'],
  ['review_all_clear', 'Go to Today'],
  ['mail', 'Connect a mailbox'],
  ['enquiries', 'Forward an enquiry'],
  ['quotations', 'Open an enquiry'],
  ['orders', 'See how POs are read'],
  ['suppliers', 'Add a supplier'],
  ['clients', 'Add a client'],
  ['parts', 'Search a part'],
  ['reports', 'Bring in history'],
] as const

describe('empty-state registry (S35-T02)', () => {
  it('carries the ten board-225 states with their actions', () => {
    for (const [key, label] of BOARD_225) expect(EMPTY_KEYS[key].action.label).toBe(label)
  })

  it('every state says what fills it and offers an action or a link', () => {
    for (const k of EMPTY_KEY_LIST) {
      const e: EmptyEntry = EMPTY_KEYS[k]
      expect(e.title.length, k).toBeGreaterThan(0)
      expect(e.text, k).toMatch(/\.$/)
      expect(e.text.length, k).toBeLessThanOrEqual(220)
      expect(e.action !== null || e.link !== undefined, k).toBe(true)
      expect(e.route, k).not.toMatch(/^\//)
    }
  })

  it('record-tab routes fill from the page values, and keep a placeholder they were not given', () => {
    expect(fillRoute('/enquiries/[ref]/lines', { ref: 'ENQ-2026-0419' })).toBe(
      '/enquiries/ENQ-2026-0419/lines'
    )
    expect(fillRoute('/orders/[ref]/review', {})).toBe('/orders/[ref]/review')
  })

  it('copy comes from the help article when there is one, else the fallback', () => {
    expect(emptySlug('parts')).toBe('empty.parts')
    expect(emptyCopy('parts', { title: 'Parts', body: 'Edited by the Owner.' })).toEqual({
      title: 'Parts',
      text: 'Edited by the Owner.',
      fromDb: true,
    })
    expect(emptyCopy('parts', undefined)).toEqual({
      title: 'Parts',
      text: EMPTY_KEYS.parts.text,
      fromDb: false,
    })
  })

  it('good-news states are marked positive', () => {
    expect(EMPTY_KEYS.overdue.positive).toBe(true)
  })
})
