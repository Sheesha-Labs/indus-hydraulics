/**
 * Open history without tracking (S18-T01/T02, C39). An open is labelled from the user agent and the coarse
 * city the edge reports; raw IPs and full user-agent strings are never stored. The device key is the IP's /24
 * (IPv4) or /48 (IPv6) with the browser family; the server hashes it with a salt that changes every day, so
 * hashes from different days cannot be linked.
 */

/** The /24 of an IPv4 address or the /48 of an IPv6 one; '' when it is neither. */
export function ipPrefix(ip: string | null | undefined): string {
  const raw = (ip ?? '').trim()
  if (!raw) return ''
  const v4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(raw)
  if (v4) {
    const parts = v4.slice(1, 5).map(Number)
    if (parts.some((n) => n > 255)) return ''
    return `${parts[0]}.${parts[1]}.${parts[2]}.0/24`
  }
  if (!raw.includes(':') || !/^[0-9a-f:.]+$/i.test(raw)) return ''
  const [head = '', tail] = raw.toLowerCase().split('::')
  const left = head ? head.split(':') : []
  const right = tail !== undefined && tail ? tail.split(':') : []
  const missing = 8 - left.length - right.length
  if (missing < 0 || (tail === undefined && left.length !== 8)) return ''
  const groups = [
    ...left,
    ...Array.from({ length: tail === undefined ? 0 : missing }, () => '0'),
    ...right,
  ]
  return `${groups
    .slice(0, 3)
    .map((g) => g.replace(/^0+(?=.)/, ''))
    .join(':')}::/48`
}

export type UaFamily =
  'Chrome' | 'Edge' | 'Firefox' | 'Safari' | 'Samsung Internet' | 'Opera' | 'Outlook' | 'Other'

export type UaOs = 'Windows' | 'Mac' | 'iPhone' | 'iPad' | 'Android' | 'Linux' | 'ChromeOS' | null

export function uaFamily(ua: string | null | undefined): UaFamily {
  const s = String(ua ?? '')
  if (/Edg(e|A|iOS)?\//.test(s)) return 'Edge'
  if (/OPR\/|Opera/.test(s)) return 'Opera'
  if (/SamsungBrowser\//.test(s)) return 'Samsung Internet'
  if (/Microsoft Outlook|ms-office/i.test(s)) return 'Outlook'
  if (/Firefox\/|FxiOS\//.test(s)) return 'Firefox'
  if (/Chrome\/|CriOS\//.test(s)) return 'Chrome'
  if (/Safari\//.test(s) && /Version\//.test(s)) return 'Safari'
  return 'Other'
}

export function uaOs(ua: string | null | undefined): UaOs {
  const s = String(ua ?? '')
  if (/iPhone/.test(s)) return 'iPhone'
  if (/iPad/.test(s)) return 'iPad'
  if (/Android/.test(s)) return 'Android'
  if (/CrOS/.test(s)) return 'ChromeOS'
  if (/Windows/.test(s)) return 'Windows'
  if (/Macintosh|Mac OS X/.test(s)) return 'Mac'
  if (/Linux/.test(s)) return 'Linux'
  return null
}

/** "Chrome on Windows", "Safari on iPhone", "A browser" when nothing is known. */
export function deviceLabel(ua: string | null | undefined): string {
  const f = uaFamily(ua)
  const os = uaOs(ua)
  const browser = f === 'Other' ? 'A browser' : f
  return os ? `${browser} on ${os}` : browser
}

/** The string the server hashes with the day's salt: never stored as is. */
export function deviceKey(ip: string | null | undefined, ua: string | null | undefined): string {
  return `${ipPrefix(ip)}|${uaFamily(ua)}|${uaOs(ua) ?? ''}`
}

/** "2026-11-14": the day the salt belongs to, in Dubai time (the business's day). */
export function saltDay(now: Date): string {
  return new Date(now.getTime() + 4 * 3_600_000).toISOString().slice(0, 10)
}
