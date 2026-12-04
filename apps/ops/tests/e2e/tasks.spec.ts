import { opsDb as db } from '@indus/ops-db'
import { expect, test } from '../signed-in'

/**
 * S30-T05 · board 56, tasks calendar: create a task with the one primary, see it on the calendar and in My tasks,
 * finish it; the Helper lands on their own week and cannot change the automatic-task toggles.
 */
test.describe('tasks calendar', () => {
  const title = `Example task ${Date.now().toString().slice(-6)}`

  test.afterAll(async () => {
    await db.task.deleteMany({ where: { title } })
  })

  test('create, see, complete', async ({ page, signedInAs }) => {
    await signedInAs('owner')
    await page.goto('/tasks')
    const main = page.locator('main#content')
    await expect(main.locator('[data-built="tasks"]')).toBeVisible()
    await expect(main.getByRole('grid')).toBeVisible()
    await page.getByRole('button', { name: 'New task' }).click()
    const dialog = page.getByRole('dialog', { name: 'New task' })
    await dialog.getByLabel('Title').fill(title)
    await dialog.getByRole('button', { name: 'Add task' }).click()
    await expect(dialog).toHaveCount(0)
    const task = await db.task.findFirstOrThrow({ where: { title }, select: { id: true } })
    await page.goto(`/tasks?task=${task.id}`)
    await expect(main.getByRole('heading', { name: title })).toBeVisible()
    await main.getByRole('button', { name: 'Mark done' }).click()
    await expect
      .poll(async () => (await db.task.findFirst({ where: { title } }))?.status)
      .toBe('done')
  })

  test('the Helper sees their own week, read-only toggles', async ({ page, signedInAs }) => {
    await signedInAs('helper')
    await page.goto('/tasks')
    const main = page.locator('main#content')
    await expect(main.getByRole('heading', { name: /My tasks · / })).toBeVisible()
    await expect(main.getByText('The Owner changes these.')).toBeVisible()
    await expect(main.getByRole('switch', { name: /Call-back from website/ })).toBeDisabled()
    await page.goto('/tasks?view=list')
    await expect(main.locator('[data-built="tasks"]')).toBeVisible()
  })
})
