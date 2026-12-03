import { describe, expect, it } from 'vitest'
import { deskHoursBetween, intakeSwitchBlockers, intakeTestChecks } from './intake-switch'

const ready = {
  route: 'both' as const,
  staleUnconsumed: 0,
  healthyFor24h: true,
  awaitingSignoff: [],
  senderReady: true,
}

describe('intake switch preconditions', () => {
  it('lets a clean dark run switch', () => {
    expect(intakeSwitchBlockers(ready)).toEqual([])
  })
  it('lists every precondition that fails', () => {
    expect(intakeSwitchBlockers({ ...ready, route: 'admin' })).toEqual([
      'Run the dark run (route both) before switching to Operations.',
    ])
    expect(intakeSwitchBlockers({ ...ready, route: 'ops' })[0]).toMatch(/already goes/)
    const all = intakeSwitchBlockers({
      route: 'both',
      staleUnconsumed: 2,
      healthyFor24h: false,
      awaitingSignoff: ['RFQ received', 'Call-back confirmed'],
      senderReady: false,
    })
    expect(all).toHaveLength(4)
    expect(all[0]).toMatch(/2 website submissions are waiting/)
    expect(all[2]).toMatch(/RFQ received, Call-back confirmed/)
  })
})

describe('intake test verdict', () => {
  const pass = {
    enquiriesOrLeads: 1,
    acknowledgements: 1,
    acknowledgementHasProviderId: true,
    alertLinked: true,
    alertDuplicated: false,
    sweepEmpty: true,
  }
  it('passes one enquiry, one acknowledgement, a linked alert and an empty sweep', () => {
    expect(intakeTestChecks(pass).every((c) => c.ok)).toBe(true)
  })
  it('fails a duplicate enquiry, two acknowledgements or an unlinked alert', () => {
    expect(intakeTestChecks({ ...pass, enquiriesOrLeads: 2 })[0]?.ok).toBe(false)
    expect(intakeTestChecks({ ...pass, acknowledgements: 2 })[1]?.ok).toBe(false)
    expect(intakeTestChecks({ ...pass, alertLinked: false })[2]?.ok).toBe(false)
    expect(intakeTestChecks({ ...pass, alertDuplicated: true })[2]?.ok).toBe(false)
    expect(intakeTestChecks({ ...pass, sweepEmpty: false })[3]?.ok).toBe(false)
    // No alert email yet is not a failure: the test has no sales@ copy on every route.
    expect(intakeTestChecks({ ...pass, alertLinked: null })[2]?.ok).toBe(true)
  })
})

describe('desk hours since the last submission', () => {
  it('skips Saturday and Sunday in Dubai', () => {
    // Friday 2026-12-04 08:00 Dubai → Monday 2026-12-07 08:00 Dubai: Friday's 16 hours + Monday's 8.
    expect(
      deskHoursBetween(new Date('2026-12-04T04:00:00Z'), new Date('2026-12-07T04:00:00Z'))
    ).toBe(24)
    expect(
      deskHoursBetween(new Date('2026-12-07T04:00:00Z'), new Date('2026-12-08T06:00:00Z'))
    ).toBe(26)
    expect(
      deskHoursBetween(new Date('2026-12-08T06:00:00Z'), new Date('2026-12-07T04:00:00Z'))
    ).toBe(0)
  })
})
