import { describe, expect, it, vi } from 'vitest'

vi.mock('@indus/ops-db', () => ({ opsDb: {} }))
vi.mock('next/cache', () => ({
  revalidateTag: () => undefined,
  revalidatePath: () => undefined,
  unstable_cache: (f: unknown) => f,
}))

describe('sign-off carry rules (S37-T06)', () => {
  it('needs a note and a review date after today, at most 180 days ahead', async () => {
    const { carryRefusal } = await import('./signoff-any')
    const today = '2026-12-04'
    expect(carryRefusal('Decide after the first month', '2027-03-04', today)).toBeNull()
    expect(carryRefusal('  ', '2027-03-04', today)).toBe('Say why it is carried.')
    expect(carryRefusal('x'.repeat(301), '2027-03-04', today)).toMatch(/300/)
    expect(carryRefusal('ok', '2026-12-04', today)).toMatch(/after today/)
    expect(carryRefusal('ok', '2027-06-03', today)).toMatch(/180 days/)
    expect(carryRefusal('ok', '2027-06-02', today)).toBeNull()
    expect(carryRefusal('ok', 'soon', today)).toBe('Pick a review date.')
  })

  it('refuses a Helper before touching the database', async () => {
    const { carrySignoffAny } = await import('./signoff-any')
    await expect(
      carrySignoffAny(
        { sourceTable: 'settings_entry', rowKey: 'vat', note: 'n', reviewOn: '2027-01-10' },
        { id: 'u', role: 'helper' } as never
      )
    ).rejects.toThrow()
  })
})
