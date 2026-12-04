import { readdirSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { pageKeyFor } from '@indus/ops-core'
import { describe, expect, it } from 'vitest'

/** S35-T04: every console page maps to a page key, so Help can show "On this page" everywhere. */
const CONSOLE = join(import.meta.dir, '(console)')

function pages(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name)
    if (statSync(p).isDirectory()) pages(p, out)
    else if (name === 'page.tsx') out.push(relative(CONSOLE, dir))
  }
  return out
}

describe('page keys cover the route tree', () => {
  it('every console page has a key', () => {
    const routes = pages(CONSOLE).filter((r) => !r.startsWith('%5Fkit') && !r.startsWith('@drawer'))
    expect(routes.length).toBeGreaterThan(100)
    const missing = routes.filter((r) => {
      const path =
        '/' +
        r
          .split('/')
          .filter((s) => !/^\(.*\)$/.test(s))
          .map((s) => (s.startsWith('[') ? 'x' : s))
          .join('/')
      return pageKeyFor(path) === null
    })
    expect(missing).toEqual([])
  })
})
