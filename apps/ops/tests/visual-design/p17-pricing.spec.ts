import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Page } from '@playwright/test'
import { opsDb } from '@indus/ops-db'
import { expect, test } from '../signed-in'
import type { QuotationWorldOut } from '../support/quotation-world'
import { runStep } from '../support/steps'
import { prepare, settle } from '../visual/helpers'
import { compareToBoardPng, recordParity, type Mask } from './compare'
import { hasReference } from './reference'

/**
 * S17 · Pricing and the client quotation (local design parity at 1440 × 940) on the quotation world: the S16 compare
 * world priced into a draft quotation (four lines priced of eleven, AED, neutral names, a neutral bank block, no
 * stamp image); the #19 and #20 cards made by the action step. The boards draw a twelve-line USD quotation to a
 * named client, so figures, names, dates and the line count differ; sidebar masked.
 */
test.describe.configure({ mode: 'serial' })
test.setTimeout(180_000)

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

const tag = `s17p${Date.now().toString(36)}`
const dir = join(process.cwd(), 'test-results', 'p17')
let w: QuotationWorldOut
const refs: Record<string, string> = {}

function card(request: Record<string, unknown>): string {
  const file = join(dir, `${tag}-${Object.keys(refs).length}.json`)
  writeFileSync(file, JSON.stringify(request))
  return (runStep('action', file) as unknown as { ref: string }).ref
}

test.beforeAll(async () => {
  mkdirSync(dir, { recursive: true })
  const file = join(dir, `${tag}-world.json`)
  writeFileSync(
    file,
    JSON.stringify({
      tag,
      ref: `ENQ-2097-${String(Date.now()).slice(-6)}`,
      priced: true,
      noStamp: true,
    })
  )
  w = runStep('quotation-world', file) as unknown as QuotationWorldOut
  const q = await opsDb.quotation.findUniqueOrThrow({
    where: { id: w.quotationId! },
    select: { version: true, priceGuard: true },
  })
  const base = {
    subjectType: 'quotation',
    subjectId: w.quotationId,
    enquiryId: w.enquiryId,
    trigger: 'parity',
    origin: 'live',
  }
  const hash = (q.priceGuard as { hash?: string } | null)?.hash ?? 'none'
  refs.guard = card({ ...base, actionKey: 'price_quotation', sourceVersion: `guard:${hash}` })
  refs.judge = card({
    ...base,
    actionKey: 'price_quotation',
    sourceVersion: `judge:below_floor_line:${w.lineIds[1]}@${Date.now()}`,
    hint: JSON.stringify({
      value: '9.8',
      note: 'The maker offered these directly at a lower price',
    }),
  })
  refs.send = card({
    ...base,
    actionKey: 'send_quotation',
    sourceVersion: `send:v${q.version}:parity`,
  })
})

test.afterAll(async () => {
  await opsDb.mailbox.updateMany({
    where: { address: `sales-${tag}@example.test`, role: 'client' },
    data: { role: 'personal' },
  })
})

const FRAMES = [
  {
    board: '154',
    path: () => `/enquiries/${w.ref}/pricing`,
    limit: 0.2,
    note: 'Neutral quotation world: four priced lines of eleven in AED at the default margin (no margin history), totals, cash need and rounding notes; no below-floor card (the board draws one); sidebar masked',
    masks: ['[data-part="sidebar"]'],
  },
  {
    board: '155',
    path: () => `/review?card=${refs.guard}`,
    limit: 0.2,
    note: 'Neutral quotation world: the guard warns on supplier validity only (no earlier quotations to compare); the card sits in the Review stream (the board draws it alone); sidebar masked',
    masks: ['[data-part="sidebar"]'],
  },
  {
    board: '156',
    path: () => `/enquiries/${w.ref}/quotation`,
    limit: 0.2,
    note: 'Neutral quotation world: the A4 with four priced lines and seven to follow, TEST BANK, no stamp; the side column adds the state banner and the send panel; sidebar masked',
    masks: ['[data-part="sidebar"]'],
  },
  {
    board: '157',
    path: () => `/review/quotation/${w.ref}`,
    limit: 0.22,
    note: 'Neutral quotation world, quotation numbers unseeded locally: the send card with the A4, the cover email in the client thread and the internal panel; banner "Not numbered yet"; sidebar masked',
    masks: ['[data-part="sidebar"]'],
  },
  {
    board: '106',
    path: () => `/review/quotation/${w.ref}`,
    limit: 0.22,
    note: 'Same page as 157 (one page serves the send card and its composer): the board draws a twelve-line USD quotation; sidebar masked',
    masks: ['[data-part="sidebar"]'],
  },
  {
    board: '107',
    path: () => `/review?card=${refs.judge}`,
    limit: 0.2,
    note: 'Neutral quotation world: one judgement call on a line at 9.8% with the client’s words; no evidence drawer (the email excerpt is a reason line); in the Review stream; sidebar masked',
    masks: ['[data-part="sidebar"]'],
  },
  {
    board: '161',
    path: () => `/enquiries/${w.ref}/quotation`,
    limit: 0.25,
    note: 'State sheet drawn as six cards; here the live states on the Quotation tab: one banner at a time with "+n more" (numbering unseeded first locally); sidebar masked',
    masks: ['[data-part="sidebar"]'],
  },
] as const

for (const f of FRAMES) {
  test(`board-${f.board} · P13 pricing parity @b${f.board}`, async ({ page, signedInAs }) => {
    test.skip(!hasReference(), 'design reference not available ($OPS_DESIGN_REF_DIR)')
    await signedInAs('owner')
    await prepare(page)
    await page.setViewportSize({ width: 1440, height: 940 })
    await page.goto(f.path())
    await settle(page)
    await page.waitForLoadState('networkidle')
    const masks = await boxesOf(page, f.masks)
    const { ratio, size } = await compareToBoardPng(page, `${f.board}.png`, {
      name: `p17-${f.board}`,
      masks,
    })
    recordParity({
      board: f.board,
      group: 'P13 pricing and the client quotation',
      ratio,
      area: `full frame ${size}, ${masks.length} masks`,
      limit: f.limit,
      note: f.note,
    })
    console.log(`board-${f.board}: ${ratio.toFixed(4)}`)
    expect(ratio).toBeLessThanOrEqual(f.limit)
  })
}
