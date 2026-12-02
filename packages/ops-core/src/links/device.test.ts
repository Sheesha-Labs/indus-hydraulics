import { describe, expect, it } from 'vitest'
import { deviceKey, deviceLabel, ipPrefix, saltDay, uaFamily } from './device'
import { canRequestFreshLink, canSubmit, linkState } from './status'

const UA = {
  chromeWin:
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  safariIphone:
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1',
  edgeMac:
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0',
  firefoxLinux: 'Mozilla/5.0 (X11; Linux x86_64; rv:133.0) Gecko/20100101 Firefox/133.0',
  chromeAndroid:
    'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36',
}

describe('device labels', () => {
  it('labels common browsers', () => {
    expect(deviceLabel(UA.chromeWin)).toBe('Chrome on Windows')
    expect(deviceLabel(UA.safariIphone)).toBe('Safari on iPhone')
    expect(deviceLabel(UA.edgeMac)).toBe('Edge on Mac')
    expect(deviceLabel(UA.firefoxLinux)).toBe('Firefox on Linux')
    expect(deviceLabel(UA.chromeAndroid)).toBe('Chrome on Android')
    expect(deviceLabel(null)).toBe('A browser')
    expect(uaFamily('curl/8.0')).toBe('Other')
  })

  it('keeps only the /24 or /48 of an address', () => {
    expect(ipPrefix('203.0.113.77')).toBe('203.0.113.0/24')
    expect(ipPrefix('2001:db8:abcd:12::1')).toBe('2001:db8:abcd::/48')
    expect(ipPrefix('2001:0db8:0000:0000:0000:0000:0000:0001')).toBe('2001:db8:0::/48')
    expect(ipPrefix('::1')).toBe('0:0:0::/48')
    expect(ipPrefix('999.1.1.1')).toBe('')
    expect(ipPrefix('not an ip')).toBe('')
    expect(ipPrefix(undefined)).toBe('')
  })

  it('builds a device key with no full address and no full user agent', () => {
    const k = deviceKey('203.0.113.77', UA.chromeWin)
    expect(k).toBe('203.0.113.0/24|Chrome|Windows')
    expect(k).not.toContain('77')
  })

  it('takes the salt day in Dubai time', () => {
    expect(saltDay(new Date('2026-12-01T21:00:00Z'))).toBe('2026-12-02')
    expect(saltDay(new Date('2026-12-01T19:00:00Z'))).toBe('2026-12-01')
  })
})

describe('link state', () => {
  const now = new Date('2026-12-02T10:00:00Z')
  const future = new Date('2027-01-01T00:00:00Z')
  const past = new Date('2026-12-01T00:00:00Z')

  it('maps every status and the clock', () => {
    expect(linkState({ status: 'active', expiresAt: future, fileReady: true }, now)).toBe('active')
    expect(linkState({ status: 'active', expiresAt: future, fileReady: false }, now)).toBe(
      'generating'
    )
    expect(linkState({ status: 'active', expiresAt: past, fileReady: true }, now)).toBe('expired')
    expect(linkState({ status: 'regenerated', expiresAt: future, fileReady: true }, now)).toBe(
      'regenerated'
    )
    expect(linkState({ status: 'replaced', expiresAt: past, fileReady: true }, now)).toBe(
      'replaced'
    )
    expect(linkState({ status: 'withdrawn', expiresAt: future, fileReady: true }, now)).toBe(
      'withdrawn'
    )
  })

  it('allows a fresh link only from expired or regenerated, submissions only on a live link', () => {
    expect(canRequestFreshLink('expired')).toBe(true)
    expect(canRequestFreshLink('regenerated')).toBe(true)
    expect(canRequestFreshLink('withdrawn')).toBe(false)
    expect(canRequestFreshLink('active')).toBe(false)
    expect(canSubmit('active')).toBe(true)
    expect(canSubmit('replaced')).toBe(false)
    expect(canSubmit('expired')).toBe(false)
  })
})
