'use client'

import { useState, type ReactNode } from 'react'
import dynamic from 'next/dynamic'
import { Button } from '@indus/ui'
import { trackEvent } from '../../lib/analytics'

// Loaded on first click: the form, the country list and Radix Dialog stay out
// of the hub's first load.
const CatalogueDialog = dynamic(() => import('./CatalogueDialog'), { ssr: false })

type Props = {
  slug: string
  title: string
  edition: string
  children: ReactNode
}

/** The hub's "Download PDF": opens the details form, then the catalogue in a new tab. */
export default function CatalogueDownloadButton({ slug, title, edition, children }: Props) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <Button
        type="button"
        kind="primary"
        aria-haspopup="dialog"
        aria-label={`Download the ${title} (PDF)`}
        onClick={() => {
          setOpen(true)
          trackEvent('catalogue_form_open', { slug })
        }}
      >
        {children}
      </Button>
      {open ? (
        <CatalogueDialog
          slug={slug}
          title={title}
          edition={edition}
          onClose={() => setOpen(false)}
        />
      ) : null}
    </>
  )
}
