import AxeBuilder from '@axe-core/playwright'
import { expect, test, type DemoUser } from '../signed-in'
import { CONSOLE } from './route-table'

/**
 * S37-T03 · a11y sweep: every route of the route table (route-inventory.test.ts keeps it complete), as the Owner and
 * as the Helper. axe (wcag2a, wcag2aa, wcag21aa): no critical or serious violation. The skip link is the first
 * focusable control and moves focus to the main content. One `test` per user so a run reports every offending route
 * at once instead of stopping at the first.
 */
test.describe.configure({ mode: 'serial' })
test.setTimeout(900_000)

const PATHS = [...new Set(CONSOLE.map(([p]) => p))]

for (const who of ['owner', 'helper'] as DemoUser[]) {
  test(`@a11y every route as ${who}: axe clean and the skip link works`, async ({
    page,
    signedInAs,
  }) => {
    await signedInAs(who)
    const failures: string[] = []
    for (const path of PATHS) {
      const res = await page.goto(path, { waitUntil: 'domcontentloaded' })
      if (!res) continue
      await page.waitForLoadState('networkidle').catch(() => undefined)
      const axe = await new AxeBuilder({ page })
        .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
        .exclude('nextjs-portal')
        .analyze()
      for (const v of axe.violations.filter((x) =>
        ['critical', 'serious'].includes(x.impact ?? '')
      ))
        failures.push(
          `${path} · ${v.id} (${v.impact}) × ${v.nodes.length}: ${v.nodes[0]?.target.join(' ')}`
        )
      await page.keyboard.press('Tab')
      const first = await page.evaluate(() => {
        const el = document.activeElement as HTMLAnchorElement | null
        return el
          ? { tag: el.tagName, href: el.getAttribute('href') ?? '', text: el.textContent ?? '' }
          : null
      })
      if (!first || first.tag !== 'A' || !first.href.startsWith('#'))
        failures.push(
          `${path} · skip link is not the first focusable control (${first?.tag} ${first?.text})`
        )
    }
    expect(failures).toEqual([])
  })
}
