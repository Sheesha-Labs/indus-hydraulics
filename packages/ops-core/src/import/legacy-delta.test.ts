import { describe, expect, it } from 'vitest'
import { legacyDeltaSince } from './legacy-delta'

describe('legacy delta window', () => {
  it('starts a day before the last legacy read finished', () => {
    expect(legacyDeltaSince(new Date('2026-12-10T08:00:00Z'))?.toISOString()).toBe(
      '2026-12-09T08:00:00.000Z'
    )
    expect(legacyDeltaSince(null)).toBeNull()
  })
})
