import { describe, expect, it } from 'vitest'
import { SETTING_KEYS } from '../server/settings/registry'
import { displayValue, pageFor, rulesKeys, settingMeta, SETTING_META } from './settings-meta'
import { SETTINGS_NAV } from './settings-nav'

const NAV_PAGES = new Set(SETTINGS_NAV.flatMap((g) => g.items.map((i) => i.href.split('#')[0])))

describe('settings meta', () => {
  it('gives every registry key a page that is in the sub-nav (or the history import)', () => {
    expect(SETTING_META).toHaveLength(SETTING_KEYS.length)
    for (const m of SETTING_META)
      expect({ key: m.key, page: NAV_PAGES.has(m.page) || m.page === '/history-import' }).toEqual({
        key: m.key,
        page: true,
      })
  })

  it('maps by the longest prefix and anchors the field', () => {
    expect(pageFor('pricing.defaults')).toBe('/settings/pricing')
    expect(pageFor('reports.currency')).toBe('/settings/pricing')
    expect(pageFor('reports.sla')).toBe('/settings/rules')
    expect(pageFor('tenders')).toBe('/settings/rules')
    expect(settingMeta('pricing.defaults').href).toBe('/settings/pricing#pricing-defaults')
    expect(rulesKeys().some((m) => m.key === 'tenders')).toBe(true)
    expect(rulesKeys().some((m) => m.key === 'setup.progress')).toBe(false)
  })

  it('shows values briefly', () => {
    expect(displayValue({ years: 5 })).toBe('5')
    expect(displayValue({ marginPct: 18, floorPct: 12, hardMinPct: 5, rounding: {} })).toBe(
      'margin pct 18 · floor pct 12 · hard min pct 5 · …'
    )
    expect(displayValue(true)).toBe('On')
    expect(displayValue([1, 2])).toBe('1, 2')
  })
})
