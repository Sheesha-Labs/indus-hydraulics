import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

/**
 * S35-T04: Help cannot change anything. Ask the Assistant and the help reads import only read paths; the one
 * write in Help (the Owner's message to the Helper) lives in message-helper.ts and is not reachable from ask.
 */
const HERE = import.meta.dir
const importsOf = (file: string) =>
  [...readFileSync(join(HERE, file), 'utf8').matchAll(/from '([^']+)'/g)].map((m) => m[1]!)

describe('help is read-only', () => {
  it('ask.ts reads only: search, the typed-query layer and the Assistant state', () => {
    expect(importsOf('ask.ts').sort()).toEqual(
      [
        '../../lib/access-core',
        '../assistant/model',
        '../assistant/state',
        '../search/answer-question',
        './search',
      ].sort()
    )
  })

  it('search.ts and the typed-query executor never write', () => {
    for (const f of [
      'search.ts',
      '../search/executors/rfq-coverage.ts',
      '../search/typed-queries.ts',
    ]) {
      // The only raw statement allowed is the search's own time limit.
      const src = readFileSync(join(HERE, f), 'utf8').replace(
        "await tx.$executeRawUnsafe(`SET LOCAL statement_timeout = '2s'`)",
        ''
      )
      expect(src, f).not.toMatch(
        /\.(create|createMany|update|updateMany|upsert|delete|deleteMany)\(/
      )
      expect(src, f).not.toMatch(/\$executeRaw/)
    }
  })
})
