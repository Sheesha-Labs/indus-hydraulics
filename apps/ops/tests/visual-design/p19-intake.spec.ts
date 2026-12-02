import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Page } from '@playwright/test'
import { opsDb } from '@indus/ops-db'
import { expect, test } from '../signed-in'
import type { CallbackWorldOut, IntakeWorldOut, StatesWorldOut } from '../support/intake-world'
import { runStep } from '../support/steps'
import { prepare, settle } from '../visual/helpers'
import { compareToBoardPng, recordParity, type Mask } from './compare'
import { hasReference } from './reference'

/**
 * S19 · website intake and call-backs (local design parity at 1440 × 940) on the intake world: board 233 one
 * website RFQ with four lines; board 234 the call-back queue; boards 235–236 Settings › Intake; board 238 one state page. Names, the ref and the history differ from the board (neutral world, no past
 * quotations locally, the dark run's "acknowledgement skipped"); the sidebar's counts are masked.
 */
test.describe.configure({ mode: 'serial' })
test.setTimeout(240_000)

async function boxesOf(page: Page, selectors: readonly string[]): Promise<Mask[]> {
  const out: Mask[] = []
  for (const s of selectors)
    for (const el of await page.locator(s).all()) {
      const b = await el.boundingBox()
      if (b)
        out.push({
          x: Math.floor(b.x),
          y: Math.floor(b.y),
          w: Math.ceil(b.width),
          h: Math.ceil(b.height),
        })
    }
  return out
}

const tag = `s19v${Date.now().toString(36)}`
const dir = join(process.cwd(), 'test-results', 'p19')
let w: IntakeWorldOut
let cb: CallbackWorldOut
let st: StatesWorldOut

test.beforeAll(async () => {
  mkdirSync(dir, { recursive: true })
  const file = join(dir, `${tag}-world.json`)
  writeFileSync(file, JSON.stringify({ tag, route: 'both' }))
  w = runStep('intake-world', file) as unknown as IntakeWorldOut
  const req = join(dir, `${tag}-ack.json`)
  writeFileSync(req, JSON.stringify(w.ackRequest))
  runStep('action', req)
  const cfile = join(dir, `${tag}-callbacks.json`)
  writeFileSync(cfile, JSON.stringify({ tag }))
  cb = runStep('callback-world', cfile) as unknown as CallbackWorldOut
  const sfile = join(dir, `${tag}-states.json`)
  writeFileSync(sfile, JSON.stringify({ tag }))
  st = runStep('states-world', sfile) as unknown as StatesWorldOut
})

test.afterAll(async () => {
  runStep('intake-route', 'admin')
  await opsDb.mailbox.updateMany({
    where: { address: `sales-${tag}@example.test`, role: 'client' },
    data: { role: 'personal' },
  })
})

const FRAMES = [
  {
    board: '233',
    path: () => `/mail/website/${w.submissionId}`,
    limit: 0.2,
    note: 'Neutral intake world: a new client, four lines with no past quotations ("Not quoted before"), no product photos, the dark run’s skipped acknowledgement; sidebar masked',
    masks: ['[data-part="sidebar"]'],
  },
  {
    board: '234',
    path: () => `/callbacks?tab=open&item=${cb.soon}`,
    limit: 0.2,
    note: 'Call-back world: two open plus an after-hours one in the Open tab (the board lists five across states), no "After the call" card until a call is logged, the after-the-call form in its place; sidebar and countdown chips masked',
    masks: ['[data-part="sidebar"]'],
  },
  {
    board: '235',
    path: () => '/settings/intake',
    limit: 0.2,
    note: 'Live page with the settings sub-nav (the board draws none), the route line and the Owner’s edit form under the cards; sidebar masked',
    masks: ['[data-part="sidebar"]'],
  },
  {
    board: '236',
    path: () => '/settings/intake/visitor-emails',
    limit: 0.2,
    note: 'Neutral sample in the preview, the Owner’s editor under it, the sub-nav, and the local sent log (empty or test rows); sidebar masked',
    masks: ['[data-part="sidebar"]'],
  },
  {
    board: '238',
    path: () => `/mail/website/${st.refused}`,
    limit: 0.3,
    note: 'State sheet of six cards; here one state full width, the RFQ whose drawings.zip (48 MB) was refused, in its owner screen (233); sidebar masked',
    masks: ['[data-part="sidebar"]'],
  },
] as const

for (const f of FRAMES) {
  test(`board-${f.board} · P27 website intake parity @b${f.board}`, async ({
    page,
    signedInAs,
  }) => {
    test.skip(!hasReference(), 'design reference not available ($OPS_DESIGN_REF_DIR)')
    await signedInAs('owner')
    await prepare(page)
    await page.setViewportSize({ width: 1440, height: 940 })
    await page.goto(f.path())
    await settle(page)
    await page.waitForLoadState('networkidle')
    const masks = await boxesOf(page, f.masks)
    const { ratio, size } = await compareToBoardPng(page, `${f.board}.png`, {
      name: `p19-${f.board}`,
      masks,
    })
    recordParity({
      board: f.board,
      group: 'P27 website intake and call-backs',
      ratio,
      area: `full frame ${size}, ${masks.length} masks`,
      limit: f.limit,
      note: f.note,
    })
    console.log(`board-${f.board}: ${ratio.toFixed(4)}`)
    expect(ratio).toBeLessThanOrEqual(f.limit)
  })
}
