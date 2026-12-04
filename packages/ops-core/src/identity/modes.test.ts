import { describe, expect, it } from 'vitest'
import { forwarderDenyList } from './modes'
import { scanText } from './scan'

const clientTerms = [
  { term: 'sample client llc', kind: 'client name' },
  { term: 'sampleclient.example', kind: 'client domain' },
]
const input = {
  clientTerms,
  orderRefs: ['PO-778812', 'INDUS/Q261099', 'ENQ-2026-0042', ' '],
  consignee: { name: 'Sample Client LLC', aliases: [] },
  mayNameConsignee: true,
}

describe('forwarder identifier modes', () => {
  it('a planted client PO number blocks in both modes', () => {
    const text = 'Please quote for PO-778812 to Jebel Ali, UAE'
    for (const mode of ['forwarder_request', 'forwarder_booking'] as const)
      expect(scanText(text, forwarderDenyList(mode, input)).map((h) => h.kind)).toEqual([
        'client reference',
      ])
  })

  it('the consignee name passes only in booking mode; delivery city and country always pass', () => {
    const text = 'Consignee: Sample Client LLC, Mussafah, Abu Dhabi, UAE'
    expect(
      scanText(text, forwarderDenyList('forwarder_request', input)).map((h) => h.kind)
    ).toEqual(['client name'])
    expect(scanText(text, forwarderDenyList('forwarder_booking', input))).toEqual([])
    expect(
      scanText(text, forwarderDenyList('forwarder_booking', { ...input, mayNameConsignee: false }))
    ).toHaveLength(1)
    expect(
      scanText(text, forwarderDenyList('forwarder_booking', { ...input, consignee: null }))
    ).toHaveLength(1)
  })

  it('the client domain stays blocked in booking mode', () => {
    expect(
      scanText('cc ops@sampleclient.example', forwarderDenyList('forwarder_booking', input))
    ).toHaveLength(1)
  })
})
