import { describe, expect, it } from 'vitest'
import { tenderBanner } from './banners'

const none = {
  closingMissing: [],
  hoursToClose: null,
  clarification: null,
  addendum: null,
  portalRegistrationRequired: false,
  bidBondOutstanding: false,
}

describe('tender banner', () => {
  it('none when nothing holds', () => {
    expect(tenderBanner(none)).toBeNull()
  })
  it('most severe first, with +n more', () => {
    const b = tenderBanner({
      ...none,
      closingMissing: ['Form F-3 · Bidder declaration'],
      hoursToClose: 20.6,
      addendum: 'Addendum 2 · closing moved to Thu 27 Nov 12:00.',
      bidBondOutstanding: true,
    })
    expect(b).toMatchObject({
      tone: 'bad',
      title: 'Form F-3 · Bidder declaration still missing.',
      more: 2,
    })
    expect(b!.text).toMatch(/^Closes in 20 h\./)
  })
  it('precedence: clarification > addendum > registration > bid bond', () => {
    expect(
      tenderBanner({ ...none, clarification: { replyBy: '3 Dec' }, addendum: 'x' })
    ).toMatchObject({ tone: 'warn', more: 1 })
    expect(
      tenderBanner({ ...none, addendum: 'x', portalRegistrationRequired: true })
    ).toMatchObject({ tone: 'info', more: 1 })
    expect(
      tenderBanner({ ...none, portalRegistrationRequired: true, bidBondOutstanding: true })!.title
    ).toBe('Portal registration required.')
  })
})
