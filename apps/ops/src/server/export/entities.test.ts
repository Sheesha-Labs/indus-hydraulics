import { describe, expect, it } from 'vitest'
import { EXPORT_ENTITIES, SECRET_COLUMN } from './entities'

describe('export entities', () => {
  it('lists explicit columns and nothing secret', () => {
    for (const e of EXPORT_ENTITIES) {
      expect({ e: e.key, n: e.columns.length > 1 }).toEqual({ e: e.key, n: true })
      for (const c of e.columns)
        expect({ e: e.key, c, secret: SECRET_COLUMN.test(c) }).toEqual({
          e: e.key,
          c,
          secret: false,
        })
      expect(e.columns).toContain('id')
    }
    expect(new Set(EXPORT_ENTITIES.map((e) => e.key)).size).toBe(EXPORT_ENTITIES.length)
  })
})
