/**
 * S37-T02 · both journeys in loops for --minutes, with 3–8 s think time, from saved storage states
 * ($OPS_LOAD_STATE_DIR/kb.json and ab.json, made by auth-state.ts). Read-only. Prints loops and errors.
 *
 *   bun load/two-users.ts --base http://localhost:3150 --minutes 20
 */
import { join } from 'node:path'
import { chromium } from '@playwright/test'
import { arg } from './args'
import { helperJourney, ownerJourney } from './journeys'

const base = arg('base')
const minutes = Number(arg('minutes', '20'))
const dir = process.env.OPS_LOAD_STATE_DIR
if (!dir) throw new Error('Set OPS_LOAD_STATE_DIR')
const until = Date.now() + minutes * 60_000
const browser = await chromium.launch({
  executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE,
})

async function loop(label: string, journey: typeof ownerJourney) {
  const ctx = await browser.newContext({ baseURL: base, storageState: join(dir!, `${label}.json`) })
  const page = await ctx.newPage()
  let loops = 0
  let errors = 0
  while (Date.now() < until) {
    try {
      await journey(page)
      loops++
    } catch (e) {
      errors++
      console.error(`${label}: ${(e as Error).message.split('\n')[0]}`)
    }
  }
  await ctx.close()
  return { label, loops, errors }
}

const results = await Promise.all([loop('kb', ownerJourney), loop('ab', helperJourney)])
console.log(JSON.stringify(results))
await browser.close()
