/**
 * S37-T02 · opens a headed browser at the target so the person signs in THEMSELVES; then saves the Playwright storage
 * state to $OPS_LOAD_STATE_DIR/<label>.json (outside the repo, mode 600). Never automates the sign-in.
 *
 *   bun load/auth-state.ts --base https://<ops host> --label kb
 *
 * Stage A only: `--local-test-email <demo email>` signs in through the e2e test provider (OPS_E2E_AUTH=1), which
 * exists only on a local dev server; refused for any base that is not localhost.
 */
import { chmodSync, mkdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { chromium } from '@playwright/test'
import { arg } from './args'

const base = arg('base')
const label = arg('label')
const dir = process.env.OPS_LOAD_STATE_DIR
if (!dir) throw new Error('Set OPS_LOAD_STATE_DIR (outside the repository)')
if (resolve(dir).startsWith(resolve(import.meta.dir, '../../..') + '/'))
  throw new Error('OPS_LOAD_STATE_DIR must be outside the repository')
mkdirSync(dir, { recursive: true, mode: 0o700 })
const testEmail = process.argv.includes('--local-test-email') ? arg('local-test-email') : null
if (testEmail && new URL(base).hostname !== 'localhost')
  throw new Error('--local-test-email is for a local dev server only')
const browser = await chromium.launch({
  headless: !!testEmail,
  executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE,
})
const ctx = await browser.newContext({ baseURL: base })
const page = await ctx.newPage()
if (testEmail) {
  const { csrfToken } = (await (await ctx.request.get('/api/auth/csrf')).json()) as {
    csrfToken: string
  }
  await ctx.request.post('/api/auth/callback/ops-test', {
    form: { csrfToken, email: testEmail },
    maxRedirects: 0,
  })
  await page.goto('/today')
} else {
  await page.goto('/sign-in')
  console.log('Sign in in the browser window. Waiting for Today…')
  await page.waitForURL(/\/(today|review|welcome)/, { timeout: 10 * 60_000 })
}
const file = join(dir, `${label}.json`)
await ctx.storageState({ path: file })
chmodSync(file, 0o600)
console.log(`Saved ${file}`)
await browser.close()
