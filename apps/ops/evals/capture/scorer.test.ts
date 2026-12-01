import { describe, expect, it } from 'vitest'
import { scoreCapture, type CaptureCaseResult } from './scorer'

const exp = [
  { currency: 'USD', lines: [{ partNo: 'A-1', unitPrice: '96', qty: '4', mapsTo: 'L1' }] },
]

describe('scoreCapture', () => {
  it('scores emitted lines only', () => {
    const r: CaptureCaseResult[] = [
      {
        id: 'a',
        expect: exp,
        model: 'm',
        costUsd: '0.01',
        predicted: [
          {
            currency: 'USD',
            lines: [
              { partNo: 'A1', unitPrice: '96.00', qty: '4', mapsTo: 'L1', confidence: 'sure' },
            ],
          },
        ],
      },
      {
        id: 'b',
        expect: exp,
        model: 'm',
        costUsd: '0.01',
        predicted: [
          {
            currency: null,
            lines: [
              { partNo: 'A-1', unitPrice: null, qty: '4', mapsTo: 'L1', confidence: 'unsure' },
            ],
          },
        ],
      },
    ]
    const s = scoreCapture(r)
    expect(s).toMatchObject({
      emittedLines: 1,
      unitPriceExact: 100,
      currencyExact: 100,
      silentCurrencyGuesses: 0,
      unsureRate: 50,
      passes: true,
    })
  })
  it('counts a currency emitted where none is printed', () => {
    const s = scoreCapture([
      {
        id: 'c',
        expect: [
          { currency: null, lines: [{ partNo: 'A-1', unitPrice: '96', qty: null, mapsTo: null }] },
        ],
        model: 'm',
        costUsd: '0',
        predicted: [
          {
            currency: 'AED',
            lines: [
              { partNo: 'A-1', unitPrice: '96', qty: null, mapsTo: null, confidence: 'sure' },
            ],
          },
        ],
      },
    ])
    expect(s.silentCurrencyGuesses).toBe(1)
    expect(s.passes).toBe(false)
  })
  it('a wrong price fails the bar', () => {
    const s = scoreCapture([
      {
        id: 'd',
        expect: exp,
        model: 'm',
        costUsd: '0',
        predicted: [
          {
            currency: 'USD',
            lines: [
              { partNo: 'A-1', unitPrice: '9600', qty: '4', mapsTo: 'L1', confidence: 'sure' },
            ],
          },
        ],
      },
    ])
    expect(s.unitPriceExact).toBe(0)
    expect(s.failures[0]).toEqual({ id: 'd', what: 'price A-1: 9600 vs 96' })
  })
})
