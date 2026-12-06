import type { DatasheetLink } from '../lib/datasheet-link'
import DatasheetButton from './datasheet/DatasheetButton'

type Props = { sku: string; productTitle: string; link: DatasheetLink }

/**
 * The datasheet block every product page carries, listed or future.
 *
 * Its button opens the datasheet form: with a datasheet attached the form
 * opens it in a new tab, otherwise it records a request. Attaching a PDF in
 * the admin switches the block over with no code change and no deploy.
 */
export default function DatasheetCard({ sku, productTitle, link }: Props) {
  const ready = link.action === 'download'
  return (
    <div className="border-ih-border bg-ih-surface mt-1 mb-6 flex items-center gap-3 rounded-lg border p-4">
      <div
        aria-hidden="true"
        className="border-ih-border bg-ih-surface-2 text-ih-accent grid h-11 w-9 shrink-0 place-items-center rounded-sm border text-[9px] font-medium tracking-[0.06em]"
      >
        PDF
      </div>
      <div className="min-w-0 flex-1">
        <div className="truncate text-[13px] font-medium">Product datasheet</div>
        <div className="text-ih-muted mt-0.5 truncate text-[11px] tabular-nums">
          {ready ? `${sku} · PDF · ${link.language.toUpperCase()}` : `${sku} · sent on request`}
        </div>
      </div>
      <DatasheetButton
        sku={sku}
        productTitle={productTitle}
        mode={link.action}
        ariaLabel={ready ? `Download the ${sku} datasheet (PDF)` : `Request the ${sku} datasheet`}
        className="border-ih-border-strong text-ih-ink hover:border-ih-accent hover:text-ih-accent flex h-10 shrink-0 cursor-pointer items-center rounded-[var(--radius-md)] border px-3.5 text-[12.5px] font-medium transition-colors"
      >
        {ready ? '↓ Download' : 'Request'}
      </DatasheetButton>
    </div>
  )
}
