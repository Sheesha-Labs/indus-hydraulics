'use client'

import { useRouter } from 'next/navigation'
import { useState, useTransition } from 'react'
import type { ShareKind } from '@indus/ops-core'
import { Button, Select, Toggle } from '@indus/ops-ui/controls'
import { ConfirmDialog, useToast } from '@indus/ops-ui/overlay'
import {
  copyShareLinkAction,
  regenerateShareLinkAction,
  revokeShareLinkAction,
  setShareLinkExpiryAction,
  setShareOnlineAction,
} from '../../app/(console)/documents/[id]/share/actions/sharing'

const DAY = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric',
  month: 'short',
  timeZone: 'Asia/Dubai',
})
const day = (iso: string) => DAY.format(new Date(iso)).replace('Sept', 'Sep')
const KIND_WORD: Record<ShareKind, string> = {
  quotation: 'quotations',
  order_acknowledgement: 'order acknowledgements',
  proforma_invoice: 'proformas',
  tax_invoice: 'tax invoices',
  delivery_note: 'delivery notes',
  order_status: 'the order status page',
}

/**
 * Board 232's first card: Share online (its default for the kind said beside it), the link with Copy link and
 * Regenerate, the expiry (30 · 60 · 90 days) and Revoke. Regenerate and Revoke confirm first: the old URL stops on
 * the client's next request.
 */
export default function SharingPanel({
  documentId,
  kind,
  defaultOn,
  link,
}: {
  documentId: string
  kind: ShareKind
  defaultOn: boolean
  link: { id: string; url: string; expiresAt: string; days: number } | null
}) {
  const router = useRouter()
  const { toast } = useToast()
  const [pending, start] = useTransition()
  const [error, setError] = useState<string | null>(null)
  const [confirm, setConfirm] = useState<'regenerate' | 'revoke' | null>(null)
  const [reason, setReason] = useState('')
  const shown = link ? link.url.replace(/^https?:\/\//, '') : null

  function run<T>(
    p: Promise<{ success: true; data: T } | { success: false; error: string }>,
    done?: string
  ) {
    setError(null)
    start(async () => {
      const r = await p
      if (!r.success) setError(r.error)
      else {
        if (done) toast({ kind: 'success', title: done })
        router.refresh()
      }
    })
  }

  return (
    <section
      aria-label="Share online"
      data-part="share-panel"
      className="bg-io-card border-io-line rounded-io-card flex flex-col gap-3 border p-5"
    >
      <div className="flex items-center justify-between gap-4">
        <Toggle
          checked={!!link}
          disabled={pending}
          label="Share online"
          onCheckedChange={(on) =>
            run(
              setShareOnlineAction({ documentId, kind, on, page: documentId }),
              on ? 'Shared online' : 'Sharing turned off'
            )
          }
        />
        <span className="text-io-ink-3 text-[12.5px]">
          {defaultOn ? 'On' : 'Off'} by default for {KIND_WORD[kind]}
        </span>
      </div>
      {link ? (
        <>
          <div className="flex items-center gap-2">
            <input
              aria-label="Client link"
              readOnly
              value={shown!}
              className="border-io-stroke rounded-io-ctl bg-io-card text-io-ink h-io-btn min-w-0 flex-1 truncate border px-3 text-[13px]"
            />
            <Button
              variant="secondary"
              onClick={() =>
                start(async () => {
                  const r = await copyShareLinkAction({ linkId: link.id })
                  if (!r.success) return setError(r.error)
                  await navigator.clipboard.writeText(r.data.url).catch(() => undefined)
                  toast({ kind: 'success', title: 'Link copied' })
                })
              }
            >
              Copy link
            </Button>
            <Button variant="secondary" onClick={() => setConfirm('regenerate')}>
              Regenerate
            </Button>
          </div>
          <p className="text-io-ink-3 m-0 text-[12.5px]">
            Regenerate invalidates the old link; the client sees “This link has expired”.
          </p>
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <span className="io-eyebrow">Link expiry</span>
              <Select
                aria-label="Link expiry"
                value={String([30, 60, 90].includes(link.days) ? link.days : 60)}
                onChange={(e) =>
                  run(
                    setShareLinkExpiryAction({
                      linkId: link.id,
                      days: Number(e.target.value) as 30 | 60 | 90,
                      page: documentId,
                    }),
                    'Expiry changed'
                  )
                }
                options={[30, 60, 90].map((d) => ({
                  value: String(d),
                  label: d === link.days ? `${d} days · ${day(link.expiresAt)}` : `${d} days`,
                }))}
              />
            </div>
            <Button variant="ghost" size="sm" onClick={() => setConfirm('revoke')}>
              Revoke
            </Button>
          </div>
        </>
      ) : (
        <p className="text-io-ink-3 m-0 text-[12.5px]">
          Not shared: the client has the PDF from the email only.
        </p>
      )}
      {error ? (
        <p role="alert" className="text-io-bad m-0 text-[12.5px]">
          {error}
        </p>
      ) : null}
      {link ? (
        <>
          <ConfirmDialog
            open={confirm === 'regenerate'}
            onOpenChange={(o) => setConfirm(o ? 'regenerate' : null)}
            title="Regenerate the client link?"
            consequences={[
              'The old link stops working at once: the client sees “This link has expired”.',
              'A new link is made; copy it and send it to the client yourself.',
            ]}
            confirmLabel="Regenerate"
            onConfirm={async () => {
              const r = await regenerateShareLinkAction({ linkId: link.id, page: documentId })
              if (r.success) {
                toast({ kind: 'success', title: 'New link made' })
                router.refresh()
              }
              return r.success ? { success: true, data: undefined } : r
            }}
          />
          <ConfirmDialog
            open={confirm === 'revoke'}
            onOpenChange={(o) => setConfirm(o ? 'revoke' : null)}
            title="Revoke the client link?"
            text={
              <label className="flex flex-col gap-1.5 text-[13px]">
                <span>Reason (for the record)</span>
                <input
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  className="io-focus-field border-io-stroke rounded-io-ctl h-io-btn border px-3"
                />
              </label>
            }
            consequences={['The page shows “No longer available” from the next visit.']}
            confirmLabel="Revoke link"
            onConfirm={async () => {
              const r = await revokeShareLinkAction({ linkId: link.id, reason, page: documentId })
              if (r.success) {
                toast({ kind: 'success', title: 'Link revoked' })
                router.refresh()
              }
              return r.success ? { success: true, data: undefined } : r
            }}
          />
        </>
      ) : null}
    </section>
  )
}
