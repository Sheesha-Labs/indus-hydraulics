import { describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
vi.mock('@indus/ops-db', () => ({ opsDb: {}, Prisma: { sql: () => '' } }))
const { hrefForCard } = await import('./resolve-reference')

const base = {
  recordId: 'id1',
  enquiry_ref: 'ENQ-2026-0001',
  order_ref: 'SO-0001',
  is_client: true,
  ref: 'X',
}

describe('record card links', () => {
  it('opens each kind where it lives', () => {
    expect(hrefForCard({ ...base, kind: 'enquiry', ref: 'ENQ-2026-0001' })).toBe(
      '/enquiries/ENQ-2026-0001'
    )
    expect(hrefForCard({ ...base, kind: 'quotation' })).toBe('/enquiries/ENQ-2026-0001/quotation')
    expect(hrefForCard({ ...base, kind: 'supplier_rfq' })).toBe('/enquiries/ENQ-2026-0001/rfqs')
    expect(hrefForCard({ ...base, kind: 'supplier_quote' })).toBe(
      '/enquiries/ENQ-2026-0001/compare'
    )
    expect(hrefForCard({ ...base, kind: 'order' })).toBe('/orders/SO-0001')
    expect(hrefForCard({ ...base, kind: 'supplier_po' })).toBe('/orders/SO-0001/suppliers')
    expect(hrefForCard({ ...base, kind: 'claim' })).toBe('/orders/SO-0001/exceptions')
    expect(hrefForCard({ ...base, kind: 'company', is_client: false })).toBe('/suppliers/id1')
    expect(hrefForCard({ ...base, kind: 'contact' })).toBe('/clients/id1')
    expect(hrefForCard({ ...base, kind: 'part' })).toBe('/parts/id1')
    expect(hrefForCard({ ...base, kind: 'document' })).toBe('/documents/id1')
    expect(hrefForCard({ ...base, kind: 'quotation', enquiry_ref: null })).toBe('/quotations')
  })
})
