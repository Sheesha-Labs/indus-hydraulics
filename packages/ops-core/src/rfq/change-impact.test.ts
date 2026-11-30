import { describe, expect, it } from 'vitest'
import { changeSentence, impactOfChanges, type ImpactRfq, type LineChange } from './change-impact'

const BEARINGS: ImpactRfq = {
  rfqId: 'r4',
  rfqRef: 'IH-RFQ-2611-P04',
  tradeGroupId: 'g-bearings',
  lines: [
    { lineId: 'l1', position: 1 },
    { lineId: 'l2', position: 2 },
  ],
  recipients: [
    {
      recipientId: 'A',
      status: 'quoted',
      removed: false,
      awayUntil: null,
      quotedLineIds: ['l1', 'l2'],
    },
    { recipientId: 'B', status: 'sent', removed: false, awayUntil: null, quotedLineIds: [] },
    {
      recipientId: 'C',
      status: 'auto_reply',
      removed: false,
      awayUntil: '2026-11-18',
      quotedLineIds: [],
    },
    { recipientId: 'D', status: 'regretted', removed: false, awayUntil: null, quotedLineIds: [] },
    { recipientId: 'E', status: 'withdrawn', removed: false, awayUntil: null, quotedLineIds: [] },
    { recipientId: 'F', status: 'bounced', removed: false, awayUntil: null, quotedLineIds: [] },
    { recipientId: 'G', status: 'sent', removed: true, awayUntil: null, quotedLineIds: [] },
  ],
}
const SWITCHES: ImpactRfq = {
  rfqId: 'r6',
  rfqRef: 'IH-RFQ-2611-P06',
  tradeGroupId: 'g-switches',
  lines: [{ lineId: 'l4', position: 1 }],
  recipients: [
    { recipientId: 'S', status: 'sent', removed: false, awayUntil: null, quotedLineIds: [] },
  ],
}
const qty: LineChange = {
  lineId: 'l2',
  lineNo: 2,
  kind: 'change_quantity',
  tradeGroupId: 'g-bearings',
  qtyBefore: '40',
  qtyAfter: '30',
  uom: 'pcs',
}
const add: LineChange = { lineId: 'l12', lineNo: 12, kind: 'add_lines', tradeGroupId: 'g-bearings' }

describe('impactOfChanges · board 139', () => {
  it('a quantity change and an added line reach the quoted and the asked, defer the away, skip the rest', () => {
    const i = impactOfChanges([qty, add], [BEARINGS, SWITCHES], '2026-11-16')
    expect(i.untouched).toEqual(['IH-RFQ-2611-P06'])
    expect(i.rfqs).toHaveLength(1)
    const r = i.rfqs[0]!
    expect(r.kinds).toEqual(['change_quantity', 'add_lines'])
    expect(r.affected).toEqual([
      { recipientId: 'A', reason: 'Quoted line 2 · revise and add' },
      { recipientId: 'B', reason: 'Asked line 2 · not yet quoted' },
    ])
    expect(r.deferred).toEqual([{ recipientId: 'C', until: '2026-11-18' }])
    expect(r.leavesEmpty).toBe(false)
  })

  it('an added line alone reaches every active recipient of its group’s RFQ', () => {
    const i = impactOfChanges([add], [BEARINGS, SWITCHES], '2026-11-20')
    expect(i.rfqs[0]!.affected.map((a) => a)).toEqual([
      { recipientId: 'A', reason: 'Asked to quote line 12 (new)' },
      { recipientId: 'B', reason: 'Asked to quote line 12 (new)' },
      { recipientId: 'C', reason: 'Asked to quote line 12 (new)' },
    ])
  })

  it('a line in another trade touches only its own RFQ', () => {
    const i = impactOfChanges(
      [
        {
          lineId: 'l4',
          lineNo: 4,
          kind: 'spec_update',
          tradeGroupId: 'g-switches',
          specAfter: 'IP67',
        },
      ],
      [BEARINGS, SWITCHES],
      '2026-11-16'
    )
    expect(i.untouched).toEqual(['IH-RFQ-2611-P04'])
    expect(i.rfqs.map((r) => r.rfqRef)).toEqual(['IH-RFQ-2611-P06'])
  })

  it('dropping every line of an RFQ leaves it empty (withdraw instead)', () => {
    const drop = (lineId: string, lineNo: number): LineChange => ({
      lineId,
      lineNo,
      kind: 'drop_lines',
      tradeGroupId: 'g-bearings',
    })
    expect(
      impactOfChanges([drop('l1', 1), drop('l2', 2)], [BEARINGS], '2026-11-16').rfqs[0]!.leavesEmpty
    ).toBe(true)
    expect(impactOfChanges([drop('l1', 1)], [BEARINGS], '2026-11-16').rfqs[0]!.leavesEmpty).toBe(
      false
    )
  })

  it('an added line already on the RFQ is not added twice', () => {
    const i = impactOfChanges([{ ...add, lineId: 'l1' }], [BEARINGS], '2026-11-16')
    expect(i.untouched).toEqual(['IH-RFQ-2611-P04'])
  })
})

describe('changeSentence', () => {
  const pos = (c: LineChange) => ({ l2: 2, l1: 1, l4: 1 })[c.lineId] ?? c.lineNo
  it('board 139: revise and also quote', () => {
    expect(changeSentence([qty, add], pos)).toBe(
      'please revise line 2 quantity to 30 pcs and please also quote:'
    )
  })
  it('a spec update and a drop', () => {
    expect(
      changeSentence(
        [
          {
            lineId: 'l1',
            lineNo: 1,
            kind: 'spec_update',
            tradeGroupId: null,
            specAfter: 'C3 clearance',
          },
          { lineId: 'l2', lineNo: 2, kind: 'drop_lines', tradeGroupId: null },
        ],
        pos
      )
    ).toBe('please note line 1 now reads: C3 clearance and line 2 is no longer required.')
  })
})
