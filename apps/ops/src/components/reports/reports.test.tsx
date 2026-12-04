import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import type { OverdueRow } from '../../data/reports/overdue'

/** Board 53 parts as the server draws them (S33-T02). The call-task button is client-side and stubbed. */
vi.mock('./CreateCallTask', () => ({
  default: () => <button type="button">Create call task</button>,
}))
vi.mock('next/link', () => ({
  default: ({
    href,
    children,
    className,
  }: {
    href: string
    children: React.ReactNode
    className?: string
  }) => (
    <a href={href} className={className}>
      {children}
    </a>
  ),
}))

const { default: WaitsOnHeatmap } = await import('./WaitsOnHeatmap')
const { default: OverdueTable, overdueItemText } = await import('./OverdueTable')
const { overdueAction } = await import('./overdue-links')
const { reportMoney, shortName, personColumn } = await import('./format')

const row = (o: Partial<OverdueRow>): OverdueRow => ({
  key: 'k',
  itemType: 'invoice',
  subjectType: 'client_invoice',
  subjectId: '00000000-0000-7000-8000-000000000001',
  ref: 'INDUS/INV10001',
  label: 'Buyer',
  enquiryId: null,
  enquiryRef: null,
  linkRef: null,
  value: 42180,
  valueNote: null,
  dueAt: null,
  overdueMinutes: 18 * 1440,
  waitsOn: 'owner',
  waitsOnUserId: 'u',
  waitsOnName: 'Owner Example',
  waitsOnInitials: 'OE',
  actionKey: 'call_accounts',
  marginPct: null,
  belowFloor: false,
  ...o,
})

describe('reports · overdue parts', () => {
  it('heatmap prints zero as a dot, totals per row and column, and carries a hidden table', () => {
    const html = renderToStaticMarkup(
      <WaitsOnHeatmap
        columns={['Owner · OE', 'Helper · HE', 'Assistant']}
        rows={[{ key: 'a', label: 'Invoices overdue', values: [2, 0, 1], total: 3 }]}
        totals={[2, 0, 1]}
        total={3}
      />
    )
    expect(html).toContain('>·<')
    expect(html).toMatch(/<figcaption[^>]*>.*By who it waits on/)
    expect(html).toContain('<table class="sr-only">')
    expect(html).toContain('<th scope="row">Total</th><td>2</td><td>0</td><td>1</td><td>3</td>')
  })

  it('overdue chips: warn under 7 days, bad from 7', () => {
    const html = renderToStaticMarkup(
      <OverdueTable
        rows={[
          row({ key: 'a' }),
          row({ key: 'b', overdueMinutes: 2 * 1440, ref: 'INDUS/INV10002' }),
        ]}
        currency="USD"
        deskMinutes={540}
        floorPct={12}
        marginsHidden={false}
      />
    )
    expect(html).toMatch(/data-tone="bad"[^>]*>[^<]*18 days|18 days/)
    expect(html).toContain('USD 42,180')
    expect(html).toContain('href="/money/invoices/INV10001"')
    expect(html).toContain('Create call task')
  })

  it('opens the place where each kind of work is done', () => {
    const id = '00000000-0000-7000-8000-000000000009'
    expect(
      overdueAction(row({ itemType: 'supplier_rfq', subjectId: id, linkRef: 'ENQ-2026-0001' }))
    ).toEqual({
      label: 'Escalate',
      href: `/enquiries/ENQ-2026-0001/rfqs?recipient=${id}`,
    })
    expect(overdueAction(row({ itemType: 'proposal', linkRef: 'A-26-12-04-0001' }))).toEqual({
      label: 'Review',
      href: '/review?card=A-26-12-04-0001',
    })
    expect(overdueAction(row({ itemType: 'callback', subjectId: id }))).toEqual({
      label: 'Call',
      href: `/callbacks?item=${id}`,
    })
    expect(
      overdueAction(row({ itemType: 'quotation_not_sent', linkRef: 'ENQ-2026-0002' }))?.href
    ).toBe('/enquiries/ENQ-2026-0002/quotation')
    expect(overdueAction(row({ itemType: 'inspection', linkRef: 'SO-0001' }))?.href).toBe(
      '/orders/SO-0001/inspection'
    )
    expect(overdueAction(row({ itemType: 'advance', linkRef: 'SO-0001' }))?.href).toBe(
      '/orders/SO-0001/advance'
    )
    expect(overdueAction(row({ itemType: 'quotation_not_sent', linkRef: null }))).toBeNull()
  })

  it('prints a proposal margin only for a viewer who may see it', () => {
    const p = row({
      itemType: 'proposal',
      ref: 'INDUS/Q26938',
      label: 'Approve quotation',
      marginPct: 9.8,
      belowFloor: true,
    })
    expect(overdueItemText(p, { marginsHidden: false, floorPct: 12, belowFloor: true })).toBe(
      'INDUS/Q26938 · 9.8% margin'
    )
    expect(
      overdueItemText(
        { ...p, marginPct: null },
        { marginsHidden: true, floorPct: 12, belowFloor: true }
      )
    ).toBe('INDUS/Q26938 · below floor')
    expect(
      overdueItemText(
        { ...p, marginPct: null },
        { marginsHidden: true, floorPct: 12, belowFloor: false }
      )
    ).toBe('INDUS/Q26938 · Approve quotation')
  })

  it('formats money and people for the report', () => {
    expect(reportMoney('USD', 312_400, true)).toBe('USD 312k')
    expect(reportMoney('USD', 1_284_000, true)).toBe('USD 1.28m')
    expect(reportMoney('USD', 61_410)).toBe('USD 61,410')
    expect(reportMoney('USD', null)).toBe('—')
    expect(shortName('Krishan Bhatia')).toBe('Krishan B.')
    expect(personColumn('Ayush Bhatia', 'AB')).toBe('Ayush · AB')
  })
})
