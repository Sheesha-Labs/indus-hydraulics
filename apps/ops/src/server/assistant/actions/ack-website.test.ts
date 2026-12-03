import { describe, expect, it, vi } from 'vitest'

vi.mock('@indus/ops-db', () => ({ opsDb: {} }))
vi.mock('../../intake/inbox', () => ({ readIntakeRoute: async () => 'both' }))
vi.mock('../../settings/get', () => ({ getSettings: async () => [] }))

const { composeAckWebsite, dueSentence, attachmentSentence } = await import('./ack-website')
type Input = import('./ack-website').AckWebsiteInput

const TEMPLATE = {
  subject: 'We received your request · {enquiry_ref}',
  body: 'Dear {visitor_name},\n\nYour reference is {enquiry_ref}. We will reply within {reply_within_working_days} working days.{attachment_sentence}\n\nCall {company_phone}.\n\n{company_name}',
}

const base: Input = {
  kind: 'visitor_acknowledgement',
  route: 'ops',
  submissionId: 's1',
  submissionStatus: 'enquiry_created',
  enquiryId: 'e1',
  enquiryRef: 'ENQ-2026-1001',
  callbackRequestId: null,
  to: 'buyer@example.test',
  contactId: 'c1',
  visitorName: 'Test Buyer',
  visitorPhone: '+971500000000',
  refused: [],
  due: null,
  template: TEMPLATE,
  values: {
    replyWithinWorkingDays: 2,
    promiseWording: "We'll call you back within one working hour.",
    companyName: 'Example Trading',
    companyPhone: '+000 0000 0000',
    salesAddress: 'sales@example.test',
  },
  sender: { from: 'Example <no-reply@example.test>', replyTo: 'sales@example.test' },
}

describe('ack_website: one acknowledgement', () => {
  it.each([
    ['admin', false, "the website's email already acknowledged (route admin)"],
    ['both', false, "the website's email already acknowledged (route both)"],
    ['ops', true, null],
  ] as const)('route %s → send %s', (route, send, why) => {
    const out = composeAckWebsite({ ...base, route })
    expect(out.send).toBe(send)
    expect(out.skipReason).toBe(why)
  })

  it.each([
    ['admin', false],
    ['both', true],
    ['ops', true],
  ] as const)(
    '"We tried to call you" on route %s → send %s (the website has no such email)',
    (route, send) => {
      const out = composeAckWebsite({
        ...base,
        kind: 'visitor_callback_missed',
        route,
        template: {
          subject: 'We tried to call you',
          body: 'We tried {visitor_phone}. Call {company_phone}.',
        },
      })
      expect(out.send).toBe(send)
      expect(out.body).toBe('We tried +971500000000. Call +000 0000 0000.')
    }
  )

  it('never acknowledges spam, whatever the route', () => {
    expect(composeAckWebsite({ ...base, submissionStatus: 'spam' })).toMatchObject({
      send: false,
      skipReason: 'spam is never acknowledged',
    })
  })

  it('fills the template; an empty attachment sentence is not "missing"', () => {
    const out = composeAckWebsite(base)
    expect(out.missing).toEqual([])
    expect(out.subject).toBe('We received your request · ENQ-2026-1001')
    expect(out.body).toContain(
      'Your reference is ENQ-2026-1001. We will reply within 2 working days.\n\nCall'
    )
  })

  it('asks for refused files by email', () => {
    const out = composeAckWebsite({
      ...base,
      refused: [{ filename: 'drawings.zip', why: '48 MB · over the 20 MB limit' }],
    })
    expect(out.body).toContain(
      'We could not receive your file drawings.zip. Please email it to sales@example.test.'
    )
    expect(attachmentSentence([], 'x')).toBe('')
  })

  it('a missing template field is reported, not sent blank', () => {
    const out = composeAckWebsite({
      ...base,
      template: { subject: 'x {unknown_field}', body: 'y' },
    })
    expect(out.missing).toEqual(['unknown_field'])
  })

  it('the call-back promise: the wording in hours, the opening time after hours', () => {
    expect(dueSentence({ at: '2026-12-02T06:00:00Z', afterHours: false }, 'Within the hour.')).toBe(
      'Within the hour.'
    )
    expect(dueSentence({ at: '2026-12-05T05:00:00Z', afterHours: true }, 'x')).toBe(
      'Our desk is closed now; we will call you when it opens, by Saturday 9:00 am (Gulf time).'
    )
  })
})
