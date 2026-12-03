import { describe, expect, it } from 'vitest'
import { planRouteChange } from './route-change'

describe('planRouteChange', () => {
  const ok = { from: 'admin', to: 'both', reason: 'Start the S19 dark run', recordOnly: false }

  it('admin → both, with the note on the record', () => {
    expect(planRouteChange(ok)).toEqual({
      ok: true,
      from: 'admin',
      to: 'both',
      flip: true,
      note: 'Intake route changed admin → both · Start the S19 dark run',
    })
  })

  it('refuses without a reason', () => {
    expect(planRouteChange({ ...ok, reason: undefined })).toMatchObject({ ok: false })
    expect(planRouteChange({ ...ok, reason: '  x ' })).toMatchObject({ ok: false })
  })

  it('refuses an unknown route, an unreadable current one and a no-op', () => {
    expect(planRouteChange({ ...ok, to: 'everywhere' })).toMatchObject({
      ok: false,
      reason: '--to must be admin, both or ops.',
    })
    expect(planRouteChange({ ...ok, from: null })).toMatchObject({ ok: false })
    expect(planRouteChange({ ...ok, from: 'both' })).toEqual({
      ok: false,
      reason: 'The route is already both.',
    })
  })

  it('never skips the dark run on the way to ops', () => {
    expect(planRouteChange({ ...ok, to: 'ops' })).toEqual({
      ok: false,
      reason: 'Go through both (the dark run) before ops.',
    })
    expect(planRouteChange({ ...ok, from: 'both', to: 'ops' })).toMatchObject({ ok: true })
  })

  it('rollback and record-only', () => {
    expect(
      planRouteChange({ ...ok, from: 'both', to: 'admin', reason: 'Roll back: not reaching' })
    ).toMatchObject({
      ok: true,
      note: 'Intake route changed both → admin · Roll back: not reaching',
    })
    expect(planRouteChange({ ...ok, from: 'both', to: 'both', recordOnly: true })).toMatchObject({
      ok: true,
      flip: false,
      note: 'Intake route changed (recorded) both → both · Start the S19 dark run',
    })
  })
})
