import { opsDb as db } from '@indus/ops-db'
import { expect, test } from '../signed-in'

/**
 * S34-T03 · board 216, Email templates: an unknown variable is shown at once and keeps Save off; a declared one
 * saves; the preview fills stand-ins ("Dear Sir or Madam,"); a Helper without supplier mail reads client templates.
 */
test.describe('settings · templates', () => {
  let original: { subjectTemplate: string; bodyTemplate: string; version: number } | null = null

  test.afterAll(async () => {
    if (original)
      await db.emailTemplate.update({
        where: { key: 'supplier_chaser_2' },
        data: { subjectTemplate: original.subjectTemplate, bodyTemplate: original.bodyTemplate },
      })
  })

  test('unknown variable refused; preview fills stand-ins; save works', async ({
    page,
    signedInAs,
  }) => {
    original = await db.emailTemplate.findUniqueOrThrow({
      where: { key: 'supplier_chaser_2' },
      select: { subjectTemplate: true, bodyTemplate: true, version: true },
    })
    await signedInAs('owner')
    await page.goto('/settings/templates?template=supplier_chaser_2')
    const editor = page.locator('[data-built="settings-templates-editor"]')
    await expect(editor.getByText('Supplier chaser · second')).toBeVisible()
    await expect(editor.locator('[data-part="template-preview"]')).toContainText(
      'Dear Sir or Madam,'
    )
    await page.waitForLoadState('networkidle')
    const body = editor.getByLabel('Email')
    await expect(async () => {
      await body.fill(`${original!.bodyTemplate}\nValid until {validity_dat}`)
      await expect(editor.getByRole('alert')).toHaveText('Unknown variable {validity_dat}', {
        timeout: 2_000,
      })
    }).toPass({ timeout: 30_000 })
    await expect(page.getByRole('button', { name: 'Save', exact: true })).toBeDisabled()
    await body.fill(`${original!.bodyTemplate}\nRef {rfq_ref}`)
    await expect(editor.getByRole('alert')).toHaveCount(0)
    await page.getByRole('button', { name: 'Save', exact: true }).click()
    await expect
      .poll(
        async () =>
          (await db.emailTemplate.findUniqueOrThrow({ where: { key: 'supplier_chaser_2' } }))
            .version
      )
      .toBe(original!.version + 1)
  })

  test('a Helper reads a client template', async ({ page, signedInAs }) => {
    await signedInAs('helper')
    await page.goto('/settings/templates?template=quotation_cover')
    await expect(page.getByText('Owner only')).toBeVisible()
    await expect(
      page.locator('[data-built="settings-templates-editor"]').getByLabel('Email')
    ).toHaveAttribute('readonly', '')
  })
})
