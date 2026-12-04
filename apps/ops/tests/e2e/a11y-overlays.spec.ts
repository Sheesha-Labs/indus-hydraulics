import AxeBuilder from '@axe-core/playwright'
import type { Page } from '@playwright/test'
import { expect, test } from '../signed-in'
import { ENQ } from './route-table'

/**
 * S37-T03 · overlays on real routes (the kit specs cover the parts on their own): the command bar, the notification
 * drawer, Help and the record's Assistant panel, each opened from the keyboard or its control on Today and on the
 * demo enquiry. With the overlay open: axe clean (critical, serious), at most one primary outside dialogs, Escape
 * closes the top layer and focus returns. Then the same overlays under prefers-reduced-motion: no transform
 * transition and no fade longer than 100 ms.
 */
test.describe.configure({ mode: 'serial' })
test.setTimeout(300_000)

const META = process.platform === 'darwin' ? 'Meta' : 'Control'

async function settled(page: Page) {
  await page.waitForFunction(() =>
    document
      .getAnimations()
      .every((a) => a.playState !== 'running' || a.effect?.getTiming().iterations === Infinity)
  )
}

async function axeBlocking(page: Page): Promise<string[]> {
  const { violations } = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
    .exclude('nextjs-portal')
    .analyze()
  return violations
    .filter((v) => v.impact === 'critical' || v.impact === 'serious')
    .map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`)
}

const PRIMARY_OUTSIDE_DIALOGS = `[data-variant="primary"]:not([role="dialog"] *):not([role="alertdialog"] *):not([data-part="proposal"] *):not([data-part="composer"] *):not([data-part="drafted-email"] *)`

type Overlay = {
  name: string
  open: (page: Page) => Promise<void>
  layer: (page: Page) => ReturnType<Page['getByRole']>
  modal: boolean
}

const OVERLAYS: Overlay[] = [
  {
    name: 'command bar',
    open: async (page) => page.keyboard.press(`${META}+K`),
    layer: (page) => page.getByRole('dialog', { name: 'Command bar' }),
    modal: true,
  },
  {
    name: 'notifications',
    open: async (page) => {
      const bell = page.getByRole('button', { name: /^Notifications/ }).first()
      if (await bell.count()) await bell.click()
      else
        await page
          .getByRole('link', { name: /^Notifications/ })
          .first()
          .click()
    },
    layer: (page) => page.getByRole('dialog', { name: 'Notifications' }),
    modal: true,
  },
  {
    name: 'help',
    open: async (page) => page.keyboard.press('?'),
    layer: (page) => page.getByRole('complementary', { name: 'Help' }),
    modal: false,
  },
]

for (const route of ['/today', '/enquiries']) {
  // The bell sits in Today's header; elsewhere the drawer opens from the command bar (shell-surfaces.spec.ts).
  for (const o of OVERLAYS.filter((x) => x.name !== 'notifications' || route === '/today')) {
    test(`@a11y ${o.name} open on ${route}: axe, one primary, Escape and focus return`, async ({
      page,
      signedInAs,
    }) => {
      await signedInAs('owner')
      await page.goto(route, { waitUntil: 'networkidle' })
      await page.locator('body').click({ position: { x: 5, y: 5 } })
      await o.open(page)
      await expect(o.layer(page)).toBeVisible({ timeout: 15_000 })
      await settled(page)
      expect(await axeBlocking(page)).toEqual([])
      const primaries = await page
        .locator(PRIMARY_OUTSIDE_DIALOGS)
        .filter({ visible: true })
        .evaluateAll((els) =>
          els.map(
            (e) =>
              `${e.closest('[data-part]')?.getAttribute('data-part') ?? ''}:${e.textContent?.trim()}`
          )
        )
      expect(primaries.length, primaries.join(' | ')).toBeLessThanOrEqual(1)
      if (o.modal) {
        for (let i = 0; i < 5; i++) await page.keyboard.press('Tab')
        expect(await o.layer(page).evaluate((el) => el.contains(document.activeElement))).toBe(true)
        await page.keyboard.press('Escape')
        await expect(o.layer(page)).toHaveCount(0)
      }
    })
  }
}

test('@a11y the record Assistant panel docks without trapping focus; axe clean', async ({
  page,
  signedInAs,
}) => {
  await signedInAs('owner')
  await page.goto(`${ENQ}/lines`, { waitUntil: 'networkidle' })
  const opener = page.getByRole('button', { name: 'Assistant panel' })
  await opener.click()
  const panel = page.getByRole('complementary', { name: /^On ENQ-/ })
  await expect(panel).toBeVisible({ timeout: 30_000 })
  await settled(page)
  expect(await axeBlocking(page)).toEqual([])
  // Docked: Tab can leave it.
  let left = false
  for (let i = 0; i < 40 && !left; i++) {
    await page.keyboard.press('Tab')
    left = !(await panel.evaluate((el) => el.contains(document.activeElement)))
  }
  expect(left).toBe(true)
})

test('@reduced-motion overlays: no transform transition, fades at most 100 ms', async ({
  page,
  signedInAs,
}) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await signedInAs('owner')
  await page.goto('/today', { waitUntil: 'networkidle' })
  for (const o of OVERLAYS.filter((x) => x.modal)) {
    await o.open(page)
    const layer = o.layer(page)
    await expect(layer).toBeVisible({ timeout: 15_000 })
    const motion = await layer.evaluate((el) => {
      const nodes = [el, ...Array.from(el.querySelectorAll('*'))].slice(0, 400) as HTMLElement[]
      const bad: string[] = []
      for (const n of nodes) {
        const cs = getComputedStyle(n)
        const props = cs.transitionProperty.split(',').map((s) => s.trim())
        const durs = cs.transitionDuration
          .split(',')
          .map((s) => parseFloat(s) * (s.endsWith('ms') ? 1 : 1000))
        props.forEach((p, i) => {
          const d = durs[i] ?? durs[0] ?? 0
          if (d > 0 && (p === 'transform' || p === 'translate' || p === 'scale' || p === 'all'))
            bad.push(`${n.tagName} ${p} ${d}ms`)
          if (p === 'opacity' && d > 100) bad.push(`${n.tagName} opacity ${d}ms`)
        })
      }
      for (const a of document.getAnimations()) {
        const k = (a.effect as KeyframeEffect | null)?.getKeyframes() ?? []
        if (k.some((f) => 'transform' in f || 'translate' in f || 'scale' in f))
          bad.push(`animation ${a.id || (a as CSSAnimation).animationName || ''}`)
      }
      return bad
    })
    expect(motion, o.name).toEqual([])
    await page.keyboard.press('Escape')
    await expect(layer).toHaveCount(0)
  }
})
