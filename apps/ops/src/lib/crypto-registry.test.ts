import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { ENCRYPTED_COLUMNS, NOT_REKEYED } from './crypto-registry'

/** Every field ending in "Enc" in the ops schema is re-keyed or listed as deliberately not (S34-T06). */
describe('crypto registry', () => {
  it('covers every sealed field', () => {
    const schema = readFileSync(
      resolve(import.meta.dirname, '../../../../packages/ops-db/prisma/schema.prisma'),
      'utf8'
    )
    const fields: string[] = []
    let model = ''
    let table = ''
    for (const line of schema.split('\n')) {
      const m = /^model (\w+) \{/.exec(line)
      if (m) {
        model = m[1]!
        table = ''
      }
      const map = /@@map\("([^"]+)"\)/.exec(line)
      if (map) {
        table = map[1]!
        for (let i = fields.length - 1; i >= 0 && fields[i]!.startsWith(`${model}.`); i -= 1)
          fields[i] = fields[i]!.replace(`${model}.`, `${table}.`)
      }
      const f = /^\s+(\w+Enc)\s/.exec(line)
      if (f && model) fields.push(`${model}.${f[1]}`)
    }
    const covered = new Set([
      ...ENCRYPTED_COLUMNS.map((c) => `${c.table}.${c.column}`),
      ...Object.keys(NOT_REKEYED),
    ])
    for (const f of fields) expect({ f, covered: covered.has(f) }).toEqual({ f, covered: true })
    expect(fields.length).toBeGreaterThanOrEqual(6)
  })
})
