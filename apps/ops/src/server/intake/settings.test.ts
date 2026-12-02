import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'

vi.mock('@indus/ops-db', () => ({ opsDb: {} }))
vi.mock('../../inngest/emit', () => ({ emitEvent: async () => true }))

const { hasLiteralPhone, unknownFields, VISITOR_TEMPLATES } = await import('./settings')
const { maskAddress } = await import('../../data/intake-settings')
const { nextDeliveryStatus, DELIVERY_STATUS } = await import('../mail/delivery')

const MIGRATIONS = join(import.meta.dir, '../../../../../packages/ops-db/migrations')

describe('visitor templates', () => {
  it('flags placeholders a template does not have', () => {
    expect(
      unknownFields('Dear {visitor_name}, call {company_phone} or {fax}', [
        'visitor_name',
        'company_phone',
      ])
    ).toEqual(['fax'])
  })

  it('a typed phone number is refused; a reference or a count is not', () => {
    expect(hasLiteralPhone('call us on +971 4 000 0000')).toBe(true)
    expect(hasLiteralPhone('call 04 123 4567')).toBe(true)
    expect(hasLiteralPhone('Your reference is ENQ-2026-0451, within 2 working days')).toBe(false)
  })

  it('the seeded visitor copy has no phone, address or company literal (all merge fields)', () => {
    const seed = readdirSync(MIGRATIONS)
      .filter((f) => /_ops_s19_settings_templates_seed\.sql$/.test(f))
      .map((f) => readFileSync(join(MIGRATIONS, f), 'utf8'))
      .join('\n')
    const rows = [
      ...seed.matchAll(/\('(visitor_[a-z_]+|callback_follow_up)',[\s\S]*?'awaiting', now\(\)\)/g),
    ].map((m) => m[0])
    expect(rows.map((r) => /\('([a-z_]+)'/.exec(r)![1])).toEqual([
      'visitor_rfq_received',
      'visitor_callback_confirmed',
      'visitor_callback_missed',
      'callback_follow_up',
    ])
    for (const r of rows) {
      const copy = r.replace(/ARRAY\[[^\]]*\]/, '')
      expect(hasLiteralPhone(copy)).toBe(false)
      expect(copy).not.toMatch(/@|P\.?O\.? Box|Dubai|Sharjah|LLC|Trading/i)
    }
    expect(VISITOR_TEMPLATES.map((t) => t.key)).toEqual([
      'visitor_rfq_received',
      'visitor_callback_confirmed',
      'visitor_callback_missed',
    ])
  })
})

describe('sent log', () => {
  it('masks a visitor address for the Helper only', () => {
    expect(maskAddress('salim@example.test', true)).toBe('s…@example.test')
    expect(maskAddress('salim@example.test', false)).toBe('salim@example.test')
  })

  it('delivery statuses only move forward; bounce and complaint are final', () => {
    expect(Object.values(DELIVERY_STATUS)).toEqual([
      'sent',
      'delayed',
      'delivered',
      'bounced',
      'complained',
    ])
    expect(nextDeliveryStatus(null, 'sent')).toBe('sent')
    expect(nextDeliveryStatus('sent', 'delivered')).toBe('delivered')
    expect(nextDeliveryStatus('delivered', 'delayed')).toBe('delivered')
    expect(nextDeliveryStatus('delivered', 'bounced')).toBe('bounced')
    expect(nextDeliveryStatus('bounced', 'delivered')).toBe('bounced')
    expect(nextDeliveryStatus('complained', 'bounced')).toBe('complained')
  })
})
