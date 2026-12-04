import { describe, expect, it } from 'vitest'
import { pipelineSummary, probabilitySource } from './pipeline'

const p = { onSend: 20, byClientStatus: { shortlisted: 60, evaluating: 30 } }
const rates = { USD: '3.6725', EUR: '4.0000' }

describe('pipelineSummary', () => {
  it('converts at stored rates and weights by logged, status, then on-send probability', () => {
    const s = pipelineSummary(
      [
        { currency: 'USD', total: 100000, clientStatus: 'shortlisted', probabilityPct: null },
        { currency: 'AED', total: 367250, clientStatus: null, probabilityPct: null },
        { currency: 'EUR', total: 50000, clientStatus: 'evaluating', probabilityPct: 80 },
      ],
      rates,
      p
    )
    // 100,000 + 100,000 + 54,458.81 USD; weighted 60,000 + 20,000 + 43,567.05.
    expect(s).toEqual({ totalUsd: 254459, weightedUsd: 123567, missingRates: [] })
  })
  it('leaves out and names a currency with no stored rate', () => {
    const s = pipelineSummary(
      [{ currency: 'GBP', total: 10, clientStatus: null, probabilityPct: null }],
      rates,
      p
    )
    expect(s).toEqual({ totalUsd: 0, weightedUsd: 0, missingRates: ['GBP'] })
  })
  it('says where a probability comes from', () => {
    expect(probabilitySource('shortlisted', 70, p.byClientStatus)).toBe('logged')
    expect(probabilitySource('shortlisted', null, p.byClientStatus)).toBe('status')
    expect(probabilitySource(null, null, p.byClientStatus)).toBe('on_send')
  })
})
