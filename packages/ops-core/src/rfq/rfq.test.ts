import { describe, expect, it } from 'vitest'
import {
  formatRfqRef,
  GroupingError,
  mergeGroups,
  moveLine,
  parseRfqRef,
  proposeGroups,
  RFQ_REF_REGEX,
  shortRfqRef,
  splitGroup,
  UNSORTED_KEY,
} from '.'
import {
  canTransitionRfq,
  RFQ_STATUSES,
  supplierRfqEdges,
  transitionRfq,
  type RfqStatusValue,
} from '../state/supplier-rfq-state'

describe('IH-RFQ refs', () => {
  it.each([
    ['2611', 4, 'IH-RFQ-2611-P04'],
    ['2612', 12, 'IH-RFQ-2612-P12'],
    ['2701', 123, 'IH-RFQ-2701-P123'],
  ])('%s #%d → %s', (yymm, n, ref) => {
    expect(formatRfqRef(yymm, n)).toBe(ref)
    expect(RFQ_REF_REGEX.test(ref)).toBe(true)
    expect(parseRfqRef(ref)).toEqual({ yymm, n })
  })

  it('refuses bad input and reads only well-formed refs', () => {
    expect(() => formatRfqRef('261', 1)).toThrow()
    expect(() => formatRfqRef('2611', 0)).toThrow()
    expect(parseRfqRef('IH-RFQ-2613-P01')).toBeNull()
    expect(parseRfqRef('IH-RFQ-2611-P4')).toBeNull()
    expect(parseRfqRef('RFQ-2611-P04')).toBeNull()
    expect(shortRfqRef('IH-RFQ-2611-P04')).toBe('P04')
    expect(shortRfqRef('other')).toBe('other')
  })
})

describe('trade groups', () => {
  const trades = [
    { id: 'bearings', name: 'Bearings' },
    { id: 'switches', name: 'Limit switches' },
  ]
  const lines = [
    { id: 'l3', no: 3, tradeId: 'switches' },
    { id: 'l1', no: 1, tradeId: 'bearings' },
    { id: 'l2', no: 2, tradeId: 'bearings' },
    { id: 'l4', no: 4, tradeId: null },
    { id: 'l5', no: 5, tradeId: 'gone' },
  ]

  it('groups by trade in line order; unknown trades go to Unsorted, last', () => {
    const g = proposeGroups(lines, trades)
    expect(g.map((x) => [x.name, x.lineIds])).toEqual([
      ['Bearings', ['l1', 'l2']],
      ['Limit switches', ['l3']],
      ['Unsorted', ['l4', 'l5']],
    ])
    expect(g[2]!.key).toBe(UNSORTED_KEY)
    expect(g[0]!.reasons).toEqual(['2 lines in Bearings'])
    expect(g[1]!.reasons).toEqual(['1 line in Limit switches'])
    expect(g[2]!.reasons).toEqual(['2 lines with no known trade'])
    expect(proposeGroups([{ id: 'x', no: 1, tradeId: null }], [])[0]!.reasons).toEqual([
      '1 line with no known trade',
    ])
  })

  const groups = [
    { id: 'a', lineIds: ['l1', 'l2'], ref: 'IH-RFQ-2611-P04', refReservedAt: 2 },
    { id: 'b', lineIds: ['l3'], ref: 'IH-RFQ-2611-P05', refReservedAt: 1 },
  ]

  it('moves a line between groups', () => {
    const moved = moveLine(groups, 'l2', 'b')
    expect(moved.map((g) => g.lineIds)).toEqual([['l1'], ['l3', 'l2']])
    expect(moveLine(groups, 'l1', 'a').map((g) => g.lineIds)).toEqual([['l1', 'l2'], ['l3']])
    expect(() => moveLine(groups, 'zz', 'b')).toThrow(GroupingError)
    expect(() => moveLine(groups, 'l1', 'zz')).toThrow(/no longer here/)
  })

  it('splits: some lines leave, at least one stays', () => {
    expect(splitGroup(groups[0]!, ['l2'])).toEqual({ stay: ['l1'], leave: ['l2'] })
    expect(() => splitGroup(groups[0]!, [])).toThrow(/Choose the lines/)
    expect(() => splitGroup(groups[0]!, ['l1', 'l2'])).toThrow(/at least one/)
  })

  it('merges: the larger group keeps its ref; a tie goes to the older ref', () => {
    expect(mergeGroups(groups[0]!, groups[1]!)).toMatchObject({
      keep: { id: 'a' },
      absorb: { id: 'b' },
      lineIds: ['l1', 'l2', 'l3'],
    })
    expect(mergeGroups(groups[1]!, groups[0]!).keep.id).toBe('a')
    const g = (id: string, ref: string | null, at: number | null) => ({
      id,
      lineIds: [id],
      ref,
      refReservedAt: at,
    })
    expect(mergeGroups(g('x', 'P1', 5), g('y', 'P2', 3)).keep.id).toBe('y')
    expect(mergeGroups(g('x', null, null), g('y', null, null)).keep.id).toBe('x')
    // a three-group world: moving between two leaves the third untouched
    const three = [...groups, { id: 'c', lineIds: ['l9'], ref: null, refReservedAt: null }]
    expect(moveLine(three, 'l1', 'b')[2]).toEqual(three[2])
    expect(() => mergeGroups(groups[0]!, groups[0]!)).toThrow(/two different/)
  })
})

describe('supplier RFQ status machine: every pair', () => {
  const allowed = new Set(supplierRfqEdges().map(([a, b]) => `${a}>${b}`))
  const pairs = RFQ_STATUSES.flatMap((a) => RFQ_STATUSES.map((b) => [a, b] as const))

  it.each(pairs)('%s → %s', (from: RfqStatusValue, to: RfqStatusValue) => {
    const c = canTransitionRfq(from, to)
    expect(c.ok).toBe(allowed.has(`${from}>${to}`))
    if (c.ok)
      expect(transitionRfq(from, to)).toEqual({
        kind: 'status',
        field: 'status',
        before: from,
        after: to,
      })
    else expect(() => transitionRfq(from, to)).toThrow()
  })

  it('says why it refuses', () => {
    expect(canTransitionRfq('released', 'draft')).toMatchObject({ reason: 'This RFQ is released' })
    expect(canTransitionRfq('draft', 'draft')).toMatchObject({ reason: 'It is already Draft' })
    expect(canTransitionRfq('sent', 'released')).toMatchObject({
      reason: 'It has been sent; its ref cannot be given back',
    })
    expect(canTransitionRfq('reserved', 'sent')).toMatchObject({
      reason: 'Reserved cannot move to Sent',
    })
  })
})
