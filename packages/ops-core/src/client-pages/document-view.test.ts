import { describe, expect, it } from 'vitest'
import { renderFixtures } from '../document/__fixtures__/kinds'
import type { HouseDocument } from '../document/types'
import {
  buildClientDocumentView,
  isHouseSnapshot,
  orderStatusSteps,
  type ClientDocKind,
} from './document-view'

/**
 * Order documents online (S18-T04): one rendering per kind from the issued fixtures, no banned key, and a snapshot
 * that carries a supplier, factory or forwarder name in a field the page does not read never shows it.
 */
const fx = Object.fromEntries(renderFixtures().map((f) => [f.name, f.data])) as Record<
  string,
  HouseDocument
>
const BANNED = /supplier|cost|margin|landed|markup|internal|factory|forwarder/i

function keys(x: unknown, out: string[] = []): string[] {
  if (Array.isArray(x)) for (const v of x) keys(v, out)
  else if (x && typeof x === 'object')
    for (const [k, v] of Object.entries(x)) {
      out.push(k)
      keys(v, out)
    }
  return out
}

const CASES: [string, ClientDocKind][] = [
  ['oa', 'order_acknowledgement'],
  ['pi', 'proforma_invoice'],
  ['invoice', 'tax_invoice'],
  ['delivery-note', 'delivery_note'],
]

describe('client document view', () => {
  for (const [name, kind] of CASES)
    it(`${kind}: built from the issued snapshot with no banned key`, () => {
      const doc = fx[name]!
      expect(isHouseSnapshot(doc)).toBe(true)
      const v = buildClientDocumentView(doc, kind)
      expect(v.number).toBe(doc.no)
      expect(v.facts.length).toBeGreaterThan(0)
      expect(keys(v).filter((k) => BANNED.test(k))).toEqual([])
    })

  it('order acknowledgement: your PO, value with currency, lines confirmed', () => {
    const v = buildClientDocumentView(fx.oa!, 'order_acknowledgement')
    expect(v.facts.find((f) => f.label === 'Your PO')?.value).toBe('SAMPLE/PO-0001')
    expect(v.facts.find((f) => f.label === 'Value')?.value).toBe('USD 231,525.00')
    expect(v.note).toBe('1 line confirmed as ordered.')
  })

  it('proforma: the advance, the reference to use and the bank currency', () => {
    const v = buildClientDocumentView(fx.pi!, 'proforma_invoice')
    expect(v.facts[0]).toEqual({ label: 'Advance 30%', value: 'USD 69,457.50' })
    expect(v.reference).toBe(fx.pi!.no)
    expect(v.bankCurrency).toBe('USD')
  })

  it('tax invoice: total, advance received, balance', () => {
    const v = buildClientDocumentView(fx.invoice!, 'tax_invoice')
    expect(v.facts.map((f) => f.label)).toEqual([
      'Total',
      'Advance received',
      expect.stringMatching(/^Due|^Balance/),
    ])
    expect(v.facts[1]!.value).toBe('USD 69,457.50')
  })

  it('never reads a name the page does not show (a forwarder in a free-text block)', () => {
    const doc: HouseDocument = {
      ...fx['delivery-note']!,
      blocks: [
        ...fx['delivery-note']!.blocks,
        { t: 'remark', text: 'Forwarder: Example Freight Co' },
      ],
      footLabel: 'Example Valve Co factory',
    }
    expect(JSON.stringify(buildClientDocumentView(doc, 'delivery_note'))).not.toMatch(
      /Example Freight|Example Valve/
    )
  })

  it('order status steps from the stage', () => {
    const s = orderStatusSteps('shipped', { stageDate: '12 Nov', estDelivery: '19 Nov' })
    expect(s.map((x) => x.state)).toEqual(['done', 'done', 'done', 'done', 'current'])
    expect(s[3]!.date).toBe('12 Nov')
    expect(s[4]!.date).toBe('est. 19 Nov')
    expect(
      orderStatusSteps('confirmed', { stageDate: '28 Sep', estDelivery: null }).map((x) => x.state)
    ).toEqual(['done', 'current', 'todo', 'todo', 'todo'])
    expect(
      orderStatusSteps('delivered', { stageDate: '19 Nov', estDelivery: '19 Nov' })[4]
    ).toEqual({
      label: 'Delivered',
      state: 'done',
      date: '19 Nov',
    })
  })
})
