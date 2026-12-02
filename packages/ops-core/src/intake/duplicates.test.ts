import { describe, expect, it } from 'vitest'
import { decideDuplicate, type DuplicateInput } from './duplicates'

const now = new Date('2026-12-02T10:00:00Z')
const ago = (ms: number) => new Date(now.getTime() - ms)
const MIN = 60_000
const DAY = 86_400_000

const base: DuplicateInput = {
  kind: 'website_rfq',
  receivedAt: now,
  recent: [],
  openEnquiries: [],
  openLeads: [],
  windowDays: 7,
  mergeMinutes: 30,
}

describe('decideDuplicate', () => {
  it('nothing recent: new', () => {
    expect(decideDuplicate(base)).toEqual({ kind: 'new' })
  })

  it('an RFQ 10 minutes after a call-back merges with it', () => {
    const d = decideDuplicate({
      ...base,
      recent: [
        {
          id: 's1',
          kind: 'callback',
          receivedAt: ago(10 * MIN),
          enquiryId: null,
          callbackRequestId: 'cb1',
        },
      ],
    })
    expect(d).toEqual({
      kind: 'merge',
      withSubmissionId: 's1',
      enquiryId: null,
      callbackRequestId: 'cb1',
    })
  })

  it('a call-back 5 minutes after an RFQ merges into its enquiry', () => {
    const d = decideDuplicate({
      ...base,
      kind: 'callback',
      recent: [
        {
          id: 's2',
          kind: 'website_rfq',
          receivedAt: ago(5 * MIN),
          enquiryId: 'e1',
          callbackRequestId: null,
        },
      ],
    })
    expect(d).toMatchObject({ kind: 'merge', enquiryId: 'e1' })
  })

  it('the same kind twice is not a merge', () => {
    const d = decideDuplicate({
      ...base,
      recent: [
        {
          id: 's3',
          kind: 'website_rfq',
          receivedAt: ago(5 * MIN),
          enquiryId: 'e1',
          callbackRequestId: null,
        },
      ],
      openEnquiries: [{ id: 'e1', ref: 'ENQ-26-0001', receivedAt: ago(5 * MIN) }],
    })
    expect(d).toEqual({ kind: 'join_enquiry', enquiryId: 'e1', ref: 'ENQ-26-0001' })
  })

  it('outside the merge window it is a duplicate, not a merge', () => {
    const d = decideDuplicate({
      ...base,
      recent: [
        {
          id: 's1',
          kind: 'callback',
          receivedAt: ago(2 * 60 * MIN),
          enquiryId: 'e2',
          callbackRequestId: 'cb1',
        },
      ],
      openEnquiries: [{ id: 'e2', ref: 'ENQ-26-0002', receivedAt: ago(2 * 60 * MIN) }],
    })
    expect(d.kind).toBe('join_enquiry')
  })

  it('an open enquiry older than the window is not joined', () => {
    const d = decideDuplicate({
      ...base,
      openEnquiries: [{ id: 'e3', ref: 'ENQ-26-0003', receivedAt: ago(8 * DAY) }],
    })
    expect(d).toEqual({ kind: 'new' })
  })

  it('joins the newest open enquiry inside the window', () => {
    const d = decideDuplicate({
      ...base,
      openEnquiries: [
        { id: 'old', ref: 'ENQ-26-0004', receivedAt: ago(6 * DAY) },
        { id: 'new', ref: 'ENQ-26-0005', receivedAt: ago(1 * DAY) },
      ],
    })
    expect(d).toMatchObject({ enquiryId: 'new' })
  })

  it('a call-back with no open enquiry joins the open lead', () => {
    const d = decideDuplicate({
      ...base,
      kind: 'callback',
      openLeads: [{ id: 'l1', ref: 'LEAD-0007' }],
    })
    expect(d).toEqual({ kind: 'join_lead', leadId: 'l1', ref: 'LEAD-0007' })
  })

  it('an RFQ never joins a lead', () => {
    expect(decideDuplicate({ ...base, openLeads: [{ id: 'l1', ref: 'LEAD-0007' }] })).toEqual({
      kind: 'new',
    })
  })

  it('merge minutes 0 turns merging off', () => {
    const d = decideDuplicate({
      ...base,
      mergeMinutes: 0,
      recent: [
        {
          id: 's1',
          kind: 'callback',
          receivedAt: ago(1 * MIN),
          enquiryId: null,
          callbackRequestId: 'cb1',
        },
      ],
    })
    expect(d).toEqual({ kind: 'new' })
  })
})
