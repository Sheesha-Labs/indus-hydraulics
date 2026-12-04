import { formatDate, formatMoney, formatQty } from '@indus/ops-ui/format'
import { EmptyState } from '@indus/ops-ui/states'
import { DataTable, type Column } from '@indus/ops-ui/table'
import type { SupplierPoRow, SupplierPriceRow, SupplierRfqRow } from '../../data/supplier-activity'

/**
 * Board 129 · RFQs and quotes, Prices and Orders (wired to S12, S15, S16 and S24): read-only lists of what Ops holds
 * for one supplier, newest first. Each row links to the enquiry or order it belongs to.
 */
const EM = '—'
const day = (d: Date | null) => (d ? formatDate(d) : EM)

export function SupplierRfqsSection({ rows }: { rows: SupplierRfqRow[] }) {
  if (!rows.length)
    return (
      <EmptyState
        title="No RFQs or quotes yet"
        text="Every RFQ sent to this supplier and every quote captured from them lists here."
        align="left"
      />
    )
  const columns: Column<SupplierRfqRow>[] = [
    {
      key: 'rfq',
      label: 'RFQ',
      type: 'ref',
      value: (r) => r.rfqRef,
      sub: (r) => r.enquiryRef,
      href: (r) => `/enquiries/${r.enquiryRef}/rfqs`,
    },
    { key: 'status', label: 'Status', type: 'text', value: (r) => r.status },
    { key: 'sent', label: 'Sent', type: 'muted', value: (r) => day(r.sentAt) },
    {
      key: 'replied',
      label: 'Replied',
      type: 'muted',
      value: (r) => day(r.repliedAt),
      sub: (r) => (r.chasers ? `${r.chasers} chaser${r.chasers === 1 ? '' : 's'}` : undefined),
    },
    {
      key: 'quote',
      label: 'Quote',
      type: 'money',
      value: (r) =>
        r.quote ? formatMoney(r.quote.currency ?? '', r.quote.total).text.trim() || EM : EM,
      sub: (r) => r.quote?.status,
    },
  ]
  return (
    <DataTable
      caption="RFQs and quotes"
      gridClass="grid-cols-[minmax(0,1.2fr)_130px_90px_110px_minmax(0,1fr)]"
      columns={columns}
      rows={rows}
      rowKey={(r) => r.id}
    />
  )
}

export function SupplierPricesSection({ rows }: { rows: SupplierPriceRow[] }) {
  if (!rows.length)
    return (
      <EmptyState
        title="No prices yet"
        text="Prices quoted by this supplier, by part, appear once their quotes are captured."
        align="left"
      />
    )
  const columns: Column<SupplierPriceRow>[] = [
    {
      key: 'part',
      label: 'Part',
      type: 'text',
      value: (r) => r.partNo ?? EM,
      sub: (r) => r.description || undefined,
    },
    {
      key: 'qty',
      label: 'Qty',
      type: 'num',
      value: (r) => (r.qty ? formatQty(r.qty, r.uom ?? undefined) : EM),
    },
    {
      key: 'price',
      label: 'Unit price',
      type: 'money',
      value: (r) => formatMoney(r.currency ?? '', r.unitPrice).text.trim() || EM,
    },
    { key: 'lead', label: 'Lead time', type: 'muted', value: (r) => r.lead ?? EM },
    {
      key: 'when',
      label: 'Quoted',
      type: 'ref',
      value: (r) => day(r.quotedAt),
      sub: (r) => r.enquiryRef,
      href: (r) => `/enquiries/${r.enquiryRef}/compare`,
    },
  ]
  return (
    <DataTable
      caption="Prices quoted"
      gridClass="grid-cols-[minmax(0,1.6fr)_90px_130px_110px_110px]"
      columns={columns}
      rows={rows}
      rowKey={(r) => r.id}
    />
  )
}

export function SupplierOrdersSection({ rows }: { rows: SupplierPoRow[] }) {
  if (!rows.length)
    return (
      <EmptyState
        title="No purchase orders yet"
        text="Supplier POs, their ready dates and deliveries list here once orders start."
        align="left"
      />
    )
  const columns: Column<SupplierPoRow>[] = [
    {
      key: 'po',
      label: 'PO',
      type: 'ref',
      value: (r) => r.number ?? 'Draft',
      sub: (r) => (r.revision > 1 ? `${r.orderRef} · revision ${r.revision}` : r.orderRef),
      href: (r) => `/orders/${r.orderRef}/suppliers`,
    },
    { key: 'status', label: 'Status', type: 'text', value: (r) => r.status },
    { key: 'sent', label: 'Sent', type: 'muted', value: (r) => day(r.sentAt) },
    { key: 'ready', label: 'Ready', type: 'muted', value: (r) => day(r.ready) },
    {
      key: 'total',
      label: 'Total',
      type: 'money',
      value: (r) => formatMoney(r.currency, r.total).text,
    },
  ]
  return (
    <DataTable
      caption="Purchase orders"
      gridClass="grid-cols-[minmax(0,1.2fr)_130px_90px_90px_140px]"
      columns={columns}
      rows={rows}
      rowKey={(r) => r.id}
    />
  )
}
