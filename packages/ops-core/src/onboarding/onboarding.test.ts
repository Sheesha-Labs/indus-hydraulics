import { describe, expect, it } from 'vitest'
import { etaText, firstHourState } from './first-hour'
import { walkthroughSteps } from './walkthrough'

const now = new Date('2026-12-07T10:00:00+04:00')

describe('first hour', () => {
  it('computes the checklist from state', () => {
    const s = firstHourState({
      mailboxes: [
        { role: 'client', live: true },
        { role: 'supplier', live: true },
      ],
      importJob: { status: 'running', done: 46, total: 100, startedAt: '2026-12-07T04:30:00Z' },
      walkthroughEnquiry: true,
      firstRfqApproved: false,
      dismissed: false,
      realEnquiries: false,
      now,
    })
    expect(s.items.map((x) => x.status)).toEqual(['done', 'in_progress', 'done', 'todo'])
    expect(s.show).toBe(true)
    expect(s.importPct).toBe(46)
    expect(s.etaMinutes).toBe(106)
    expect(etaText(100)).toBe('1 hour 40 minutes')
  })
  it('hides when everything is done or the Owner closed it', () => {
    const base = {
      mailboxes: [
        { role: 'client', live: true },
        { role: 'supplier', live: true },
      ],
      importJob: { status: 'finished', done: 10, total: 10, startedAt: null },
      walkthroughEnquiry: true,
      firstRfqApproved: true,
      dismissed: false,
      realEnquiries: false,
      now,
    }
    expect(firstHourState(base).show).toBe(false)
    expect(firstHourState({ ...base, firstRfqApproved: false, dismissed: true }).show).toBe(false)
    // An established console (real enquiries, no walk-through) keeps its normal Today.
    expect(
      firstHourState({
        ...base,
        walkthroughEnquiry: false,
        firstRfqApproved: false,
        realEnquiries: true,
      }).show
    ).toBe(false)
  })
})

describe('walk-through steps', () => {
  it('reads as board 224 from the data', () => {
    const v = walkthroughSteps({
      senderFirstName: 'Omar',
      client: 'Example Services',
      clientMatched: true,
      enquiryRef: 'ENQ-2026-0419',
      lines: 12,
      fromAttachment: true,
      groups: [
        { name: 'Valves', suppliers: ['Supplier A', 'Supplier B'] },
        { name: 'Instruments', suppliers: ['Supplier C'] },
      ],
      rfqApproved: false,
    })
    expect(v.steps.map((s) => s.title)).toEqual([
      'Created the enquiry from Omar’s email',
      'Extracted 12 lines',
      'Proposed suppliers for each trade group',
      'Your turn: approve the first RFQ',
    ])
    expect(v.steps[2]!.sub).toBe('Supplier A and Supplier B for valves, Supplier C for instruments')
    expect(v.current).toBe(4)
    expect(v.tooltip).toMatch(/^These suppliers come from your history/)
  })
})
