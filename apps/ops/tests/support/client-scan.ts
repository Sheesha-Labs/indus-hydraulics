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
