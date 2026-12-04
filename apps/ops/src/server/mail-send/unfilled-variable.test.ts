import { describe, expect, it, vi } from 'vitest'

/** S34-T03 (board 219): the send gate refuses a draft with a template variable left unfilled. */
vi.mock('@sentry/nextjs', () => ({ captureException: () => undefined, withScope: () => undefined }))
const { unfilledVariable } = await import('./gate')

describe('gate · unfilled template variables', () => {
  it('finds the first {snake_case} placeholder', () => {
    expect(unfilledVariable('Valid until {validity_date}.')).toBe('validity_date')
    expect(unfilledVariable('Dear Sir or Madam,\nPrices in USD.')).toBeNull()
    expect(unfilledVariable('A JSON-ish {"a": 1} or {Capital} is not a variable')).toBeNull()
  })
})
