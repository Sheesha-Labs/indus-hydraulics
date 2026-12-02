import type { Page } from '@playwright/test'

/** A person's browser (headless Chromium names itself in its user agent and is skipped as a bot by the open record). */
export const PERSON_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'

/**
 * The S18 DOM scan (§6.9): body text and every attribute value of a client page; none may hold a supplier name,
 * their quote reference or a unit cost. Whole-number matching, so "150.00" never matches inside "1,150.00".
 */
export async function domScan(page: Page, forbidden: readonly string[]): Promise<string[]> {
  const text = await page.evaluate(() => {
    const parts = [document.body.innerText]
    for (const el of Array.from(document.querySelectorAll('*')))
      for (const a of Array.from(el.attributes)) parts.push(a.value)
    return parts.join('\n')
  })
  return forbidden.filter((f) =>
    new RegExp(`(?<![\\d,.])${f.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\d])`).test(text)
  )
}

/** The console's session cookie names: a client page must never name one. */
export const CONSOLE_COOKIES = ['indus.ops-session', '__Secure-indus.ops-session']

export interface ScanResult {
  path: string
  status: number
  leaks: string[]
  outside: string[]
  iframes: number
  headers: { robots: string; referrer: string; cache: string; frame: boolean }
  axe: string[]
}

/**
 * One client page under the S18-T05 security scan (§6.9): headers, the DOM scan against the world's forbidden
 * strings and the console cookie names, no image or script from outside the app's origin, no iframe, and axe.
 */
export async function scanClientPage(
  page: Page,
  path: string,
  forbidden: readonly string[]
): Promise<ScanResult> {
  const res = await page.goto(path)
  await page.waitForLoadState('networkidle')
  const h = res?.headers() ?? {}
  const outside = await page.evaluate(() =>
    Array.from(document.querySelectorAll('img[src], script[src]'))
      .map((e) => (e as HTMLImageElement).src)
      .filter((s) => !s.startsWith(location.origin) && !s.startsWith('data:'))
  )
  const { default: AxeBuilder } = await import('@axe-core/playwright')
  const axe = await new AxeBuilder({ page }).analyze()
  return {
    path: path.slice(0, 24),
    status: res?.status() ?? 0,
    leaks: await domScan(page, [...forbidden, ...CONSOLE_COOKIES]),
    outside,
    iframes: await page.locator('iframe').count(),
    headers: {
      robots: h['x-robots-tag'] ?? '',
      referrer: h['referrer-policy'] ?? '',
      cache: h['cache-control'] ?? '',
      frame: (h['content-security-policy'] ?? '').includes("frame-ancestors 'none'"),
    },
    axe: axe.violations
      .filter((v) => ['critical', 'serious'].includes(v.impact ?? ''))
      .map((v) => v.id),
  }
}
