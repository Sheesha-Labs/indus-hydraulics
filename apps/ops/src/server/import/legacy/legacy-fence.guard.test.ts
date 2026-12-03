import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { describe, expect, it } from 'vitest'

/**
 * S20-T02b fence (07-map-repo-infra §4.2, ADR-21): only the history import reads the old admin's tables and its
 * storage paths. Any module outside src/server/import/** that imports import/legacy/* fails the build. (A guard
 * test rather than an oxlint override: overrides replace one another per file, and a second
 * no-restricted-imports override for Ops would drop the existing Ops import bans.)
 */
const SRC = join(__dirname, '..', '..', '..')

function files(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name)
    if (statSync(p).isDirectory()) files(p, out)
    else if (/\.(ts|tsx)$/.test(name)) out.push(p)
  }
  return out
}

describe('legacy reader fence', () => {
  it('only src/server/import/** imports import/legacy/*', () => {
    const offenders = files(SRC)
      .map((f) => relative(SRC, f))
      .filter((rel) => !rel.startsWith(join('server', 'import')))
      .filter((rel) => /from ['"][^'"]*import\/legacy\//.test(readFileSync(join(SRC, rel), 'utf8')))
    expect(offenders).toEqual([])
  })
})
