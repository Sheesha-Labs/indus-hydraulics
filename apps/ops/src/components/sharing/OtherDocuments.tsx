'use client'

import { useRouter } from 'next/navigation'
import { useState, useTransition } from 'react'
import type { ShareKind } from '@indus/ops-core'
import { Toggle } from '@indus/ops-ui/controls'
import { setShareOnlineAction } from '../../app/(console)/documents/[id]/share/actions/sharing'

/** Board 232 Other documents: the order's OA, PI, invoice, DN and status page, each shared on its own. */
export default function OtherDocuments({
  page,
  rows,
}: {
  page: string
  rows: {
    id: string
    label: string
    kind: ShareKind
    on: boolean
    documentId: string | null
    orderId: string | null
  }[]
}) {
  const router = useRouter()
  const [pending, start] = useTransition()
  const [error, setError] = useState<string | null>(null)
  if (!rows.length) return null
  return (
    <section
      aria-label="Other documents"
      className="bg-io-card border-io-line rounded-io-card flex flex-col gap-3 border p-5"
    >
      <h2 className="io-eyebrow m-0">Other documents</h2>
      <ul className="m-0 flex list-none flex-col gap-2.5 p-0">
        {rows.map((r) => (
          <li key={r.id} className="flex items-center justify-between gap-3 text-[13.5px]">
            <span>{r.label}</span>
            <Toggle
              checked={r.on}
              disabled={pending}
              aria-label={`Share ${r.label} online`}
              onCheckedChange={(on) =>
                start(async () => {
                  const res = await setShareOnlineAction({
                    ...(r.documentId ? { documentId: r.documentId } : { orderId: r.orderId! }),
                    kind: r.kind,
                    on,
                    page,
                  })
                  setError(res.success ? null : res.error)
                  router.refresh()
                })
              }
            />
          </li>
        ))}
      </ul>
      {error ? (
        <p role="alert" className="text-io-bad m-0 text-[12.5px]">
          {error}
        </p>
      ) : null}
    </section>
  )
}
