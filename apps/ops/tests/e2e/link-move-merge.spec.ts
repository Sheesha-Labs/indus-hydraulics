import { opsDb as db } from '@indus/ops-db'
import { expect, test } from '../signed-in'

/** S31-T04 · board 210: merge two enquiries of one client after a preview, then undo from the toast. */
test.describe('link, move and merge', () => {
  const stamp = Date.now().toString().slice(-6)
  const refs = [`ENQ-2094-${stamp}1`, `ENQ-2094-${stamp}2`]
  let clientId = ''

  test.beforeAll(async () => {
    clientId = (
      await db.company.create({
        data: { name: `E2E Merge Client ${stamp}`, isClient: true },
        select: { id: true },
      })
    ).id
    for (const [i, ref] of refs.entries())
      await db.enquiry.create({
        data: {
          ref,
          title: `Merge fixture ${i + 1}`,
          clientId,
          receivedVia: 'email',
          receivedAt: new Date(),
          stage: 'sourcing',
          lines: { create: [{ no: 1, description: `Item ${i + 1}`, qty: 2 }] },
        },
      })
  })

  test.afterAll(async () => {
    const es = await db.enquiry.findMany({ where: { clientId }, select: { id: true } })
    const ids = es.map((e) => e.id)
    // record_operation rows stay: ops_app may not delete them (the operation log is kept).
    await db.enquiryLine.deleteMany({ where: { enquiryId: { in: ids } } })
    await db.$executeRawUnsafe(
      `UPDATE ops.enquiry SET "mergedIntoId" = NULL WHERE id = ANY($1::uuid[])`,
      ids
    )
  })

  test('preview, merge, undo', async ({ page, signedInAs }) => {
    await signedInAs('owner')
    await page.goto(`/enquiries/${refs[0]}/link?tab=merge`)
    const main = page.locator('main#content')
    await expect(main.locator('[data-built="link-move-merge"]')).toBeVisible()
    await main.getByRole('textbox', { name: 'Enquiry reference' }).fill(refs[1]!)
    await main.getByRole('button', { name: 'Find' }).click()
    const preview = main.locator('[data-part="operation-preview"]')
    await expect(preview).toContainText(`${refs[1]} closes as “Merged into ${refs[0]}”`)
    await main.getByRole('button', { name: 'Merge', exact: true }).click()
    await expect(page.getByText('Merged · logged')).toBeVisible()
    await expect
      .poll(async () => (await db.enquiry.findUniqueOrThrow({ where: { ref: refs[1]! } })).stage)
      .toBe('closed')
    await page.getByRole('button', { name: /^Undo/ }).click()
    await expect
      .poll(async () => (await db.enquiry.findUniqueOrThrow({ where: { ref: refs[1]! } })).stage)
      .toBe('sourcing')
  })
})
