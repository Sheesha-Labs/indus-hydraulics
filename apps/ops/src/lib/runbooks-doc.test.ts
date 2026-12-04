import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

/** S37-T06 · the runbooks file keeps its ten sections and the deploy box (docs/runbooks.md). */
const DOC = readFileSync(join(import.meta.dir, '../../docs/runbooks.md'), 'utf8')

describe('runbooks (S37-T06)', () => {
  it('has the five failure and five operational runbooks, in order', () => {
    const titles = [...DOC.matchAll(/^## (\d+) · (.+)$/gm)].map((m) => Number(m[1]))
    expect(titles).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10])
    for (const t of [
      'Mailbox reconnect',
      'Zoho reconnect',
      'Website intake rollback',
      'Ambiguous send',
      'Numbering out of step',
    ])
      expect(DOC).toContain(t)
  })

  it('opens with the deploy rules and keeps a drill log', () => {
    expect(DOC).toContain('Before you deploy anything')
    expect(DOC).toContain('## Drill log')
  })

  it('names no secret', () => {
    expect(DOC).not.toMatch(/sk-ant-|whsec_|AGE-SECRET-KEY|postgresql:\/\/[^<\s]+@/)
  })
})
