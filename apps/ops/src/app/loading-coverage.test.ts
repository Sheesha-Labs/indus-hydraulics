import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { dirname, join, relative } from 'node:path'
import { describe, expect, it } from 'vitest'

/**
 * S36-T04 (board 223): every console page shows a loading state while it fetches — a loading.tsx in its own
 * folder or the nearest ancestor inside (console) — and every loading.tsx draws from the States kit. Every page
 * has an error.tsx at or above it.
 */
const CONSOLE = join(import.meta.dir, '(console)')

function pages(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name)
    if (statSync(p).isDirectory()) pages(p, out)
    else if (name === 'page.tsx') out.push(dir)
  }
  return out
}

function nearest(dir: string, file: string): string | null {
  for (let d = dir; d.startsWith(CONSOLE); d = dirname(d)) {
    if (existsSync(join(d, file))) return join(d, file)
    if (d === CONSOLE) break
  }
  return null
}

const ALL = pages(CONSOLE).filter(
  (d) => !relative(CONSOLE, d).startsWith('%5Fkit') && !relative(CONSOLE, d).startsWith('@drawer')
)

describe('every console page has its states', () => {
  it('a loading state at or above each page', () => {
    expect(ALL.filter((d) => !nearest(d, 'loading.tsx')).map((d) => relative(CONSOLE, d))).toEqual(
      []
    )
  })

  it('an error boundary at or above each page', () => {
    expect(ALL.filter((d) => !nearest(d, 'error.tsx')).map((d) => relative(CONSOLE, d))).toEqual([])
  })

  it('loading states come from the States kit or a template skeleton', () => {
    const loaders = ALL.map((d) => nearest(d, 'loading.tsx')).filter((p): p is string => !!p)
    const off = [...new Set(loaders)].filter(
      (p) =>
        !/@indus\/ops-ui\/(states|table|templates|skeleton)|Skeleton|InlineState|route\/SegmentLoading/.test(
          readFileSync(p, 'utf8')
        )
    )
    expect(off.map((p) => relative(CONSOLE, p))).toEqual([])
  })
})
