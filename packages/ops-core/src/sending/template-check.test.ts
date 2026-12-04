import { describe, expect, it } from 'vitest'
import { checkTemplate, sampleValue, templateError, templateVariables } from './template-check'

describe('email template checks', () => {
  const allowed = ['salutation', 'rfq_ref', 'reply_by']
  it('accepts declared variables', () => {
    expect(
      checkTemplate(
        { subject: 'RFQ {rfq_ref}', body: '{salutation}\nPlease reply by {reply_by}.' },
        allowed
      )
    ).toEqual({ unknown: [], syntax: [] })
    expect(templateVariables('{a} {b} {a}')).toEqual(['a', 'b'])
  })
  it('refuses an unknown variable with the board 219 wording', () => {
    const p = checkTemplate({ subject: '', body: 'Valid until {validity_dat}' }, allowed)
    expect(p.unknown).toEqual(['validity_dat'])
    expect(templateError(p)).toBe('Unknown variable {validity_dat}')
  })
  it('refuses a broken brace', () => {
    expect(templateError(checkTemplate({ subject: 'RFQ {rfq_ref', body: '' }, allowed))).toBe(
      'Subject: a { or } that is not part of a {variable}'
    )
    expect(templateError(checkTemplate({ subject: '', body: 'Price {Rfq}' }, allowed))).toMatch(
      /^Body:/
    )
  })
  it('previews with readable stand-ins', () => {
    expect(sampleValue('salutation')).toBe('Dear Sir or Madam,')
    expect(sampleValue('contact_first_name')).toBe('Sir or Madam')
    expect(sampleValue('rfq_ref')).toBe('REF-0001')
  })
})
