import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

/**
 * The website and Indus Operations are separate Inngest apps that must never
 * share a function id or an event name: an event sent by one would trigger the
 * other's function. Ops ids start 'ops.', Ops events start 'ops/', and Ops never
 * reuses the retired admin procurement or quote events. Read as text, so the test
 * never imports either app's Inngest client.
 */
const REPO = join(import.meta.dirname, '../../../..')

function scan(dir: string) {
  const ids = new Set<string>()
  const events = new Set<string>()
  if (!existsSync(dir)) return { ids, events }
  for (const file of readdirSync(dir, { recursive: true }) as string[]) {
    if (!/\.tsx?$/.test(file) || /\.test\.tsx?$/.test(file)) continue
    const text = readFileSync(join(dir, file), 'utf8')
    for (const m of text.matchAll(/\bid:\s*['"]([^'"]+)['"]/g)) ids.add(m[1]!)
    for (const m of text.matchAll(/\bevent:\s*['"]([^'"]+)['"]/g)) events.add(m[1]!)
  }
  return { ids, events }
}

describe('Inngest registries never overlap', () => {
  const web = scan(join(REPO, 'apps/web/src/inngest'))
  const ops = scan(join(REPO, 'apps/ops/src/inngest'))

  it('reads the website registry', () => {
    expect(web.ids.size).toBeGreaterThan(0)
  })

  it('names every Ops function ops.* and every Ops event ops/*', () => {
    const appIds = [...ops.ids].filter((id) => id !== 'indus-operations')
    expect(appIds.filter((id) => !id.startsWith('ops.'))).toEqual([])
    expect([...ops.events].filter((e) => !e.startsWith('ops/'))).toEqual([])
  })

  it('shares no function id or event name with the website', () => {
    expect([...ops.ids].filter((id) => web.ids.has(id))).toEqual([])
    expect([...ops.events].filter((e) => web.events.has(e))).toEqual([])
  })

  it('never reuses the retired admin procurement or quote events', () => {
    expect([...ops.events].filter((e) => /^(procurement\/|quote\.)/.test(e))).toEqual([])
  })

  // S21-T05 (ADR-22, ADR-26 step 6): after the cutover the website runs no operations job. The expected list is
  // what the Inngest dashboard shows for the website app: 3 functions, all event-driven, since its four crons
  // (SEO health recompute, Search Console sync, media trash purge, failed-email retry) were removed on 2026-12-05
  // to save executions on the shared account.
  it('leaves the website only its own jobs after the cutover', () => {
    const text = readFileSync(join(REPO, 'apps/web/src/inngest/functions.ts'), 'utf8')
    const list = text.slice(text.indexOf('export const allFunctions = ['))
    const names = list
      .slice(list.indexOf('[') + 1, list.indexOf(']'))
      .split(',')
      .map((x) => x.trim())
      .filter(Boolean)
    expect(names).toEqual(['scraperJobRun', 'productBlueprintGenerate', 'newsletterCampaignSend'])
    expect([...web.ids].filter((id) => /^(quote\.|procurement\.)/.test(id))).toEqual([])
  })
})
