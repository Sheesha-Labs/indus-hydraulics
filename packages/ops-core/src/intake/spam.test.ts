import { describe, expect, it } from 'vitest'
import { scoreSpam, type SpamInput } from './spam'

const base: SpamInput = {
  name: 'Test Buyer',
  email: 'buyer@example.com',
  company: 'Sample Client LLC',
  message: 'Please quote 10 x 1/2in 2-wire hose assemblies, 1 m, JIC female both ends.',
  lineCount: 0,
  attachmentCount: 0,
}

describe('scoreSpam', () => {
  it.each<[string, Partial<SpamInput>, 'standard' | 'strict', boolean]>([
    ['a real enquiry', {}, 'standard', false],
    ['a real enquiry, strict', {}, 'strict', false],
    [
      'an SEO pitch with links',
      {
        company: '',
        message:
          'We can get you on the first page of Google with backlinks and SEO. See https://a.example https://b.example https://c.example',
      },
      'standard',
      true,
    ],
    [
      'a marketing pitch without links, strict only',
      { message: 'We offer digital marketing and lead generation for your business.' },
      'strict',
      true,
    ],
    [
      'the same pitch at standard',
      { message: 'We offer digital marketing and lead generation for your business.' },
      'standard',
      false,
    ],
    [
      'a throwaway mailbox and a link',
      { email: 'x@mailinator.com', company: '', message: 'see www.example.com' },
      'strict',
      true,
    ],
    [
      'a pitch that also attached a drawing is let through',
      { message: 'Our SEO team can help. https://a.example', attachmentCount: 1 },
      'standard',
      false,
    ],
  ])('%s', (_label, over, filter, spam) => {
    expect(scoreSpam({ ...base, ...over }, filter).spam).toBe(spam)
  })

  it('never closes anything when the filter is off', () => {
    const r = scoreSpam(
      {
        ...base,
        message: 'SEO backlinks guest post https://a.example https://b.example https://c.example',
      },
      'off'
    )
    expect(r.spam).toBe(false)
    expect(r.score).toBeGreaterThan(5)
  })

  it('explains every point', () => {
    const r = scoreSpam(
      { ...base, message: 'SEO for you: https://a.example', company: '' },
      'standard'
    )
    expect(r.reasons).toEqual([
      'A link in the message',
      'Sales pitch wording: seo',
      'No company and a link',
    ])
    expect(r.score).toBe(4)
  })

  it('does not match a phrase inside a word', () => {
    expect(
      scoreSpam({ ...base, message: 'Seal kits for the seosaw pump' }, 'strict').reasons
    ).toEqual([])
  })
})
