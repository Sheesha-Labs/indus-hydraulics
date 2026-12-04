import { readFileSync } from 'node:fs'
import { opsDb as db } from '@indus/ops-db'
import { expect, test } from '../signed-in'

/**
 * S33-T05 · report Export: the Owner's pipeline CSV has the margin columns, the Helper's (no margins) has none; each
 * export writes an activity event saying what was exported and whether it was masked.
 */
async function download(
  page: import('@playwright/test').Page
): Promise<{ name: string; header: string }> {
  // The button is client-side: wait until the page has hydrated before clicking.
  await expect(page.locator('main#content [data-built]').first()).toBeVisible()
  await page.waitForLoadState('networkidle')
  const [file] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Export' }).click(),
  ])
  const text = readFileSync((await file.path())!, 'utf8')
  return { name: file.suggestedFilename(), header: text.replace(/^﻿/, '').split('\r\n')[0] ?? '' }
}

test.describe('reports · export', () => {
  test('Owner pipeline export has every column and is audited', async ({ page, signedInAs }) => {
    const started = new Date()
    await signedInAs('owner')
    await page.goto('/reports/pipeline')
    const f = await download(page)
    expect(f.name).toMatch(/^indus-pipeline-all-\d{4}-\d{2}-\d{2}\.csv$/)
    expect(f.header).toContain('Margin %,Gross profit AED')
    await expect
      .poll(() =>
        db.activityEvent.count({ where: { field: 'report_export', at: { gte: started } } })
      )
      .toBeGreaterThan(0)
    const ev = await db.activityEvent.findFirst({
      where: { field: 'report_export', at: { gte: started } },
      orderBy: { at: 'desc' },
      select: { note: true },
    })
    expect(ev?.note).toMatch(/^Exported Pipeline and margin CSV \(\d+ rows, full\)$/)
  })

  test('Helper export leaves the sensitive columns out', async ({ page, signedInAs }) => {
    await signedInAs('helper')
    await page.goto('/reports/pipeline')
    const f = await download(page)
    expect(f.header).not.toContain('Margin %')
    expect(f.header).not.toContain('Gross profit')
    await page.goto('/reports/overdue')
    const o = await download(page)
    expect(o.header.startsWith('Type,Reference,Item')).toBe(true)
    expect(o.header).not.toContain('Margin %')
  })
})
