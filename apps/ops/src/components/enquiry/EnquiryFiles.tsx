import { formatDate } from '@indus/ops-ui/format'
import { EmptyState } from '@indus/ops-ui/states'
import { DataTable, type Column } from '@indus/ops-ui/table'
import type { EnquiryFileRow } from '../../data/enquiry-files'

/** The enquiry's Files tab (T2): one list of the client's, the suppliers' and our files; a name opens the file. */
const SOURCE: Record<EnquiryFileRow['source'], string> = {
  mail_in: 'Mail in',
  mail_out: 'Mail out',
  upload: 'Upload',
  issued: 'Issued by us',
}

function size(n: number | null): string {
  if (n == null) return '—'
  if (n < 1024) return `${n} B`
  if (n < 1024 * 1024) return `${Math.round(n / 1024)} KB`
  return `${(n / 1024 / 1024).toFixed(1)} MB`
}

export default function EnquiryFiles({ rows }: { rows: EnquiryFileRow[] }) {
  if (!rows.length)
    return (
      <EmptyState
        title="No files yet"
        text="Attachments on this enquiry’s mail, uploads and the documents Ops issues list here."
        align="left"
      />
    )
  const columns: Column<EnquiryFileRow>[] = [
    {
      key: 'file',
      label: 'File',
      type: 'ref',
      value: (r) => r.filename,
      sub: (r) => (r.fileId ? undefined : 'Not stored yet: open it from the email'),
      href: (r) => (r.fileId ? `/api/files/${r.fileId}` : undefined),
    },
    { key: 'source', label: 'Source', type: 'text', value: (r) => SOURCE[r.source] },
    { key: 'detail', label: 'Detail', type: 'muted', value: (r) => r.detail ?? '—' },
    { key: 'size', label: 'Size', type: 'num', value: (r) => size(r.sizeBytes) },
    { key: 'when', label: 'Date', type: 'muted', value: (r) => formatDate(r.at) },
  ]
  return (
    <DataTable
      caption="Files on this enquiry"
      gridClass="grid-cols-[minmax(0,1.6fr)_110px_minmax(0,1.2fr)_80px_90px]"
      columns={columns}
      rows={rows}
      rowKey={(r) => r.key}
    />
  )
}
