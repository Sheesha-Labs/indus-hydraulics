import { opsDb as db } from '@indus/ops-db'
import { expect, test } from '../signed-in'

/**
 * S33-T03 · board 54, Win & loss: the period switch is a link that changes the figures' range; a stored insight
 * opens Why? with its cited fact as the reason and the fact's records as the source.
 */
const stamp = Date.now().toString()

test.describe('reports · winloss', () => {
  let insightId = ''

  test.beforeAll(async () => {
    insightId = (
      await db.reportInsight.create({
        data: {
          report: 'winloss',
          periodKey: `e2e${stamp}`,
          scopeKey: 'owner:margins',
          dataHash: `e2e${stamp}`,
          facts: [
            {
              id: 'loss.price.count',
              text: '3 losses were on price',
              values: [{ key: 'count', value: 3, display: '3' }],
              drill: { label: 'Lost enquiries', href: '/enquiries?stage=lost&reason=price' },
              weight: 5,
            },
          ],
          insights: [{ text: 'Price was the reason for 3 losses.', factIds: ['loss.price.count'] }],
          promptVersion: 'report_insights@1',
        },
        select: { id: true },
      })
    ).id
  })

  test.afterAll(async () => {
    await db.reportInsight.deleteMany({ where: { periodKey: `e2e${stamp}` } })
  })

  test('switches the period', async ({ page, signedInAs }) => {
    await signedInAs('owner')
    await page.goto('/reports/winloss')
    const main = page.locator('main#content [data-built="reports-winloss"]')
    // With fewer than ten decided or open quotations the page shows the Reports empty state (board 225).
    const empty = main.locator('[data-empty="reports"]')
    await expect(empty.or(main.getByText('Quotations decided')).first()).toBeVisible()
    if (await empty.count()) {
      await expect(main.getByRole('link', { name: 'Bring in history' })).toHaveAttribute(
        'href',
        '/history-import'
      )
    } else {
      await expect(main.getByText('Quotations decided')).toBeVisible()
      await expect(main.locator('figure').filter({ hasText: /Why we lost/ })).toBeVisible()
      await expect(main.getByText('By category', { exact: true })).toBeVisible()
    }
    await page.getByRole('link', { name: 'Quarter' }).click()
    await expect(page).toHaveURL(/period=quarter/)
    await expect(page.getByRole('link', { name: 'Quarter' })).toHaveAttribute(
      'aria-current',
      'page'
    )
  })

  test('an insight opens Why? with its facts', async ({ page, signedInAs }) => {
    await signedInAs('owner')
    await page.goto(`/why/ri_${insightId}~i1?returnTo=/reports/winloss`)
    await expect(page.getByText('Price was the reason for 3 losses.').first()).toBeVisible()
    await expect(page.getByText('3 losses were on price.').first()).toBeVisible()
  })

  test('a Helper without margins cannot open a margins note', async ({ page, signedInAs }) => {
    await signedInAs('helper')
    await page.goto(`/why/ri_${insightId}~i1`)
    await expect(page.getByText('We can’t find that evidence')).toBeVisible()
    await expect(page.getByText('Price was the reason for 3 losses.')).toHaveCount(0)
  })
})
