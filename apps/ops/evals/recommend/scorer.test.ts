import { describe, expect, it, vi } from 'vitest'
import { runRecommendSuite } from './suite'

vi.mock('@sentry/nextjs', () => ({ captureException: () => undefined, withScope: () => undefined }))

describe('recommend suite · dry run', () => {
  it('the code’s own picks pass every bar', async () => {
    const s = await runRecommendSuite(null)
    expect(s).toMatchObject({
      cases: 6,
      pickValidPct: 100,
      noDigitsPct: 100,
      deadlineFlagsPct: 100,
      agreesWithCodePct: 100,
      passes: true,
    })
  })
})
