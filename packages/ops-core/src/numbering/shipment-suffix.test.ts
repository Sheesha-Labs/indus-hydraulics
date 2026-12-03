import { describe, expect, it } from 'vitest'
import { shipmentDocNumber } from './shipment-suffix'

describe('shipmentDocNumber', () => {
  it('a single shipment keeps the base; a split adds -01, -02', () => {
    expect(shipmentDocNumber({ base: 'INDUS/PL0874', seq: 1, shipmentCount: 1 })).toBe(
      'INDUS/PL0874'
    )
    expect(shipmentDocNumber({ base: 'INDUS/PL0874', seq: 1, shipmentCount: 2 })).toBe(
      'INDUS/PL0874-01'
    )
    expect(shipmentDocNumber({ base: 'INDUS/DN0412', seq: 12, shipmentCount: 12 })).toBe(
      'INDUS/DN0412-12'
    )
    expect(() => shipmentDocNumber({ base: 'X', seq: 0, shipmentCount: 2 })).toThrow(RangeError)
  })
})
