import { describe, expect, it } from 'vitest'
import { PAGE_KEYS, pageKeyFor } from './page-keys'

describe('page keys (S35-T04)', () => {
  it('maps paths to keys, specific before general', () => {
    expect(pageKeyFor('/')).toBe('today')
    expect(pageKeyFor('/today')).toBe('today')
    expect(pageKeyFor('/enquiries')).toBe('enquiries')
    expect(pageKeyFor('/enquiries/new')).toBe('enquiries.new')
    expect(pageKeyFor('/enquiries/leads/L-2026-0001')).toBe('lead')
    expect(pageKeyFor('/enquiries/ENQ-2026-0419')).toBe('enquiry.overview')
    expect(pageKeyFor('/enquiries/ENQ-2026-0419/rfqs')).toBe('enquiry.rfqs')
    expect(pageKeyFor('/enquiries/ENQ-2026-0419/rfqs/IH-RFQ-2609-P08')).toBe('enquiry.rfqs')
    expect(pageKeyFor('/enquiries/ENQ-2026-0419/quotation?rev=2')).toBe('enquiry.quotation')
    expect(pageKeyFor('/settings/mailboxes')).toBe('settings.mailboxes')
    expect(pageKeyFor('/settings/pricing')).toBe('settings')
    expect(pageKeyFor('/assistant/autopilot')).toBe('assistant.autopilot')
    expect(pageKeyFor('/assistant/log')).toBe('assistant')
    expect(pageKeyFor('/nowhere/at/all')).toBeNull()
  })

  it('lists each key once', () => {
    expect(new Set(PAGE_KEYS).size).toBe(PAGE_KEYS.length)
    expect(PAGE_KEYS).toContain('enquiry.suppliers')
  })
})
