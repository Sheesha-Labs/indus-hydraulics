import { describe, expect, it } from 'vitest'
import { registrationRequest } from './registration'

describe('registrationRequest · board 141', () => {
  it.each([
    ['Please register on our supplier portal to receive a quotation.', 'portal'],
    ['Kindly complete vendor registration first, then we can quote.', 'portal'],
    ['Quotes are issued only through our platform; please sign up there.', 'portal'],
    ['Please sign the attached NDA and we will send the drawings.', 'nda'],
    ['We require a non-disclosure agreement before sharing prices.', 'nda'],
    ['Please sign our confidentiality agreement before we quote.', 'nda'],
  ] as const)('%s → %s', (text, want) => {
    expect(registrationRequest(text)).toBe(want)
  })

  it.each([
    'Please find our quotation attached.',
    'We are a registered distributor in the UAE.',
    'Line 2 is out of stock; lead time 6 weeks.',
    'The portal valve body is cast steel.',
  ])('no request: %s', (text) => {
    expect(registrationRequest(text)).toBeNull()
  })
})
