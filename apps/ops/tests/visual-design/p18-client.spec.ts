import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Page } from '@playwright/test'
import { opsDb } from '@indus/ops-db'
import { expect, test } from '../signed-in'
import type { ClientLinkWorldOut, LinkStatePaths } from '../support/client-link-world'
import { runStep } from '../support/steps'
import { prepare, settle } from '../visual/helpers'
import { compareToBoardPng, recordParity, type Mask } from './compare'
import { hasReference } from './reference'

/**
 * S18 · client-facing pages (local design parity at 1440 × 940) on the client-link world: an issued neutral
 * quotation (eleven lines, four priced, AED) shared online, an order with its OA, proforma, invoice and delivery note
 * from the neutral fixtures, one link in each state, and the sharing page. The boards draw each client page inside a
 * browser frame with annotations beside it (228), or several pages side by side on one sheet (229–231); a real page
 * fills the window, so the frames, names, figures and line counts differ. Logo masked (the local seed has a
 * placeholder); sidebar masked on 232.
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

const tag = `s18p${Date.now().toString(36)}`
const dir = join(process.cwd(), 'test-results', 'p18')
let w: ClientLinkWorldOut
let st: LinkStatePaths

test.beforeAll(async () => {
  mkdirSync(dir, { recursive: true })
  const file = join(dir, `${tag}-world.json`)
  writeFileSync(
    file,
    JSON.stringify({ tag, ref: `ENQ-2105-${String(Date.now()).slice(-6)}`, documents: true })
  )
  w = runStep('client-link-world', file) as unknown as ClientLinkWorldOut
  const sfile = join(dir, `${tag}-states.json`)
  writeFileSync(sfile, JSON.stringify({ documentId: w.documentId, ownerId: w.ownerId, tag }))
  st = runStep('client-link-states', sfile) as unknown as LinkStatePaths
})

test.afterAll(async () => {
  runStep('quotation-sequence', 'off')
  await opsDb.mailbox.updateMany({
    where: { address: `sales-${tag}@example.test`, role: 'client' },
    data: { role: 'personal' },
  })
})

const LOGO = ['[data-slot="brand-bar"] img', '[data-slot="brand-bar"] [role="img"]']

const FRAMES = [
  {
    board: '228',
    signedIn: false,
    path: () => w.path,
    limit: 0.25,
    note: 'Neutral quotation world: eleven lines (four priced, seven to follow) in AED with the template columns (Unit, Tax); the board draws thirteen USD lines in a browser frame with a "Never shown" note and the R2 banner; logo masked',
    masks: LOGO,
  },
  {
    board: '229',
    signedIn: false,
    path: () => `${w.path}/accept`,
    limit: 0.3,
    note: 'Sheet of three: here the accept flow at step 1 (You) full width; the board draws step 2, the change form and the two console cards side by side; logo masked',
    masks: LOGO,
  },
  {
    board: '230',
    signedIn: false,
    path: () => w.order!.docs.pi.path,
    limit: 0.3,
    note: 'Sheet of five pages; here the proforma (advance, reference, Upload payment advice) full width, from the neutral fixture; logo masked',
    masks: LOGO,
  },
  {
    board: '231',
    signedIn: false,
    path: () => st.expired.path,
    limit: 0.3,
    note: 'State sheet of four pages and two notes; here the expired page (fresh-link request with the optional email) full width; logo masked',
    masks: LOGO,
  },
  {
    board: '232',
    signedIn: true,
    path: () => `/documents/${w.documentId}/share`,
    limit: 0.2,
    note: 'Neutral world: the live link, no opens yet ("Not opened yet"), the order’s four documents and status page; sidebar masked',
    masks: ['[data-part="sidebar"]'],
  },
] as const

for (const f of FRAMES) {
  test(`board-${f.board} · P26 client pages parity @b${f.board}`, async ({ page, signedInAs }) => {
    test.skip(!hasReference(), 'design reference not available ($OPS_DESIGN_REF_DIR)')
    if (f.signedIn) await signedInAs('owner')
    await prepare(page)
    await page.setViewportSize({ width: 1440, height: 940 })
    await page.goto(f.path())
    await settle(page)
    await page.waitForLoadState('networkidle')
    const masks = await boxesOf(page, f.masks)
    const { ratio, size } = await compareToBoardPng(page, `${f.board}.png`, {
      name: `p18-${f.board}`,
      masks,
    })
    recordParity({
      board: f.board,
      group: 'P26 client-facing pages',
      ratio,
      area: `full frame ${size}, ${masks.length} masks`,
      limit: f.limit,
      note: f.note,
    })
    console.log(`board-${f.board}: ${ratio.toFixed(4)}`)
    expect(ratio).toBeLessThanOrEqual(f.limit)
  })
}
