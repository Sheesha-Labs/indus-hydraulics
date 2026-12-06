'use client'

import { useState, type ReactNode } from 'react'
import dynamic from 'next/dynamic'
import { trackEvent } from '../../lib/analytics'

// Loaded on first click: the form, the country list and Radix Dialog stay out
// of the product page's first load.
const DatasheetDialog = dynamic(() => import('./DatasheetDialog'), { ssr: false })

type Props = {
  sku: string
  productTitle: string
  mode: 'download' | 'request'
  className?: string
  ariaLabel?: string
  children: ReactNode
}

/** Any "Datasheet" button on the product page: opens the datasheet form. */
export default function DatasheetButton({
  sku,
  productTitle,
  mode,
  className,
  ariaLabel,
  children,
}: Props) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <button
        type="button"
        aria-haspopup="dialog"
        aria-label={ariaLabel}
        data-datasheet-action={mode}
        onClick={() => {
          setOpen(true)
          trackEvent('datasheet_form_open', { sku, mode })
        }}
        className={className}
      >
        {children}
      </button>
      {open ? (
        <DatasheetDialog
          sku={sku}
          productTitle={productTitle}
          mode={mode}
          onClose={() => setOpen(false)}
        />
      ) : null}
    </>
  )
}
