import type { PriceIn, PriceLineIn } from '../../src/server/assistant/actions/price-quotation'

/**
 * #19 synthetic cases (S17-T02): priced quotations as gather builds them, neutral and invented. Bases and flags vary:
 * client history, category history, defaults, a person's margin, the slider, below the floor, raised to the minimum,
 * a last price below today's. The model only words reasons; every figure is a placeholder.
 */
export interface PriceCase {
  id: string
  input: PriceIn
}

function line(
  no: number,
  basis: string,
  flags: string[],
  m: string,
  extra: Record<string, string> = {}
): PriceLineIn {
  const below = flags.includes('below_floor')
  return {
    no,
    enquiryLineId: `l${no}`,
    description: `Line ${no}`,
    basis,
    flags,
    figures: {
      [`margin:${no}`]: `${m}%`,
      [`rate:${no}`]: `USD ${(100 * no).toFixed(2)}`,
      ...extra,
    },
    rate: `${100 * no}.0000`,
    marginPct: `${m}.0000`,
    belowFloor: below,
  }
}

const q = (id: string, lines: PriceLineIn[]): PriceCase => ({
  id,
  input: {
    mode: 'price',
    quotationId: id,
    version: 1,
    enquiryRef: 'ENQ-2026-0001',
    number: null,
    currency: 'USD',
    floorPct: 12,
    lines,
    qFigures: {
      floor: '12%',
      lines: String(lines.length),
      below: String(lines.filter((l) => l.belowFloor).length),
      qmargin: '17%',
    },
  },
})

export function buildPriceCases(): PriceCase[] {
  return [
    q('client-history', [
      line(1, 'client_category_band', [], '16', { 'avg:1': '16%', 'quotes:1': '9', 'won:1': '6' }),
      line(2, 'client_category_band', [], '18', { 'avg:2': '18%', 'quotes:2': '4', 'won:2': '3' }),
    ]),
    q('category-and-default', [
      line(1, 'category_band', [], '20', { 'avg:1': '20%', 'quotes:1': '12', 'won:1': '5' }),
      line(2, 'global_default', [], '18'),
      line(3, 'category_default', [], '22'),
    ]),
    q('below-floor', [
      line(1, 'client_category_band', [], '18', { 'avg:1': '18%', 'quotes:1': '6', 'won:1': '4' }),
      line(4, 'person', ['below_floor'], '9.8'),
    ]),
    q('clamped', [
      line(1, 'category_band', ['clamped_to_hard_min', 'below_floor'], '5', {
        'avg:1': '3%',
        'quotes:1': '3',
        'won:1': '3',
      }),
    ]),
    q('last-price-lower', [
      line(2, 'client_category_band', ['last_price_lower'], '18', {
        'avg:2': '18%',
        'quotes:2': '5',
        'won:2': '2',
        'last:2': 'USD 498.00',
      }),
    ]),
    q('slider', [
      line(1, 'slider', [], '15'),
      line(2, 'slider', [], '15'),
      line(3, 'person', [], '25'),
    ]),
  ]
}
