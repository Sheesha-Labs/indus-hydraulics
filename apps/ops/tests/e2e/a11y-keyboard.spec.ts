import { opsDb as db } from '@indus/ops-db'
import { expect, test } from '../signed-in'

/**
 * S37-T03 · keyboard only (no mouse API): on representative routes every control Tab reaches shows a visible focus
 * indicator (the io-focus ring is a box-shadow; an outline also counts), and the command bar navigates to a record
 * by reference from the keyboard. Review (J/K, approve, undo) and Mail (J/K, E/R/L) keyboard journeys are in
 * review.spec.ts and mail.spec.ts; the password and TOTP path in tests/e2e-auth.
 */
test.setTimeout(240_000)
const META = process.platform === 'darwin' ? 'Meta' : 'Control'

for (const path of ['/today', '/enquiries', '/review', '/settings/company', '/suppliers']) {
  test(`@keyboard visible focus on every control Tab reaches on ${path}`, async ({
    page,
    signedInAs,
  }) => {
    await signedInAs('owner')
    await page.goto(path, { waitUntil: 'networkidle' })
    const missing: string[] = []
    for (let i = 0; i < 25; i++) {
      await page.keyboard.press('Tab')
      const r = await page.evaluate(() => {
        const el = document.activeElement as HTMLElement | null
        if (!el || el === document.body) return null
        // A field's ring is on its frame (io-focus-field, :focus-within), so the element or a near ancestor counts.
        const ringed = (n: HTMLElement) => {
          const cs = getComputedStyle(n)
          return (
            cs.boxShadow !== 'none' ||
            (cs.outlineStyle !== 'none' && parseFloat(cs.outlineWidth) > 0)
          )
        }
        let ring = false
        for (let n: HTMLElement | null = el, d = 0; n && d < 3 && !ring; n = n.parentElement, d++)
          ring = ringed(n)
        return {
          ring,
          what: `${el.tagName.toLowerCase()} ${el.getAttribute('aria-label') ?? el.textContent?.trim().slice(0, 40) ?? ''}`,
        }
      })
      if (r && !r.ring) missing.push(r.what)
    }
    expect(missing).toEqual([])
  })
}

test('@keyboard the command bar opens a record by reference', async ({ page, signedInAs }) => {
  await signedInAs('owner')
  await page.goto('/today', { waitUntil: 'networkidle' })
  await page.keyboard.press(`${META}+K`)
  const bar = page.getByRole('dialog', { name: 'Command bar' })
  await expect(bar).toBeVisible()
  const e = await db.enquiry.findFirstOrThrow({
    where: { closedAt: null, ref: { startsWith: `ENQ-${new Date().getFullYear()}-` } },
    orderBy: { createdAt: 'desc' },
    select: { ref: true },
  })
  await page.keyboard.type(e.ref)
  await expect(bar.getByRole('option', { name: new RegExp(e.ref) }).first()).toBeVisible({
    timeout: 15_000,
  })
  // Arrow to the recognised reference row (search rows may come first), then Enter.
  for (let i = 0; i < 8; i++) {
    const active = await bar.locator('[role="option"][aria-selected="true"]').first().textContent()
    if (active?.includes(e.ref) && !/search/i.test(active)) break
    await page.keyboard.press('ArrowDown')
  }
  await page.keyboard.press('Enter')
  await expect(page).toHaveURL(new RegExp(`/enquiries/${e.ref}`), { timeout: 15_000 })
})
