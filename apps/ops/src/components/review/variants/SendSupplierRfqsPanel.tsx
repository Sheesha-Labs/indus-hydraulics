'use client'

import { Button, PaneTabs, Select } from '@indus/ops-ui/controls'
import { DocumentPage } from '@indus/ops-ui/document'
import { RenderedEmail } from '@indus/ops-ui/mail'
import { useToast } from '@indus/ops-ui/overlay'
import { SignoffTag } from '@indus/ops-ui/status'
import type { Route } from 'next'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useState, useTransition } from 'react'
import {
  addRfqRecipientAction,
  removeRfqRecipientAction,
} from '../../../app/(console)/review/actions/rfq-recipients'
import type { SendRfqsPanel } from '../../../data/rfq-review-panel'
import RfqEmailBody from '../../sourcing/RfqEmailBody'

/**
 * Board 105 · Send supplier RFQs in Review (S12-T06): beside the one ProposalCard, "Preview · per supplier" — one
 * tab per supplier with the email exactly as it will go and the A4 RFQ (Open full size ↗ → board 63) — then the
 * identifier check by category for that supplier, and the supplier list's edits: take a supplier off, add one.
 * Either edit redrafts the RFQ; the new card replaces this one.
 */
export default function SendSupplierRfqsPanel({ panel }: { panel: SendRfqsPanel }) {
  const router = useRouter()
  const { toast } = useToast()
  const [pending, start] = useTransition()
  const [tab, setTab] = useState(panel.tabs[0]?.recipientId ?? '')
  const [adding, setAdding] = useState('')
  const t = panel.tabs.find((x) => x.recipientId === tab) ?? panel.tabs[0]
  const base = { enquiryId: panel.enquiryId, enquiryRef: panel.enquiryRef, rfqId: panel.rfqId }
  const run = (ok: string, fn: () => Promise<{ success: boolean; error?: string }>) =>
    start(async () => {
      const r = await fn()
      if (!r.success) toast({ kind: 'error', title: r.error ?? 'It did not work.' })
      else toast({ kind: 'success', title: ok })
      router.refresh()
    })
  return (
    <div data-built="review-rfq-panel" className="flex flex-col gap-4">
      <header className="flex items-baseline justify-between gap-3">
        <h2 className="io-eyebrow m-0 flex items-center gap-2">
          Preview · per supplier
          {panel.awaitingSignoff ? <SignoffTag /> : null}
        </h2>
        <span className="text-io-ink-3 text-[12px]">
          Same RFQ to all {panel.tabs.length}; currency line differs
        </span>
      </header>
      {t ? (
        <PaneTabs
          aria-label="Supplier"
          items={panel.tabs.map((x) => ({ key: x.recipientId, label: x.short }))}
          value={t.recipientId}
          onValueChange={setTab}
        >
          <div className="flex flex-col items-stretch gap-4 pt-3">
            {t.draft ? (
              <RenderedEmail
                subject={t.draft.subject}
                from={t.draft.from}
                to={t.draft.to}
                {...(t.draft.cc ? { cc: t.draft.cc } : {})}
                time="Draft"
                attachments={t.draft.attachments.map((name) => ({
                  name,
                  fileType: 'PDF' as const,
                }))}
                body={
                  <RfqEmailBody
                    text={t.draft.bodyText}
                    linesBlock={panel.linesBlock}
                    lines={panel.lines}
                    opener={t.opener}
                  />
                }
              />
            ) : (
              <p className="text-io-ink-3 m-0 text-[13px]">No draft yet for {t.supplier}.</p>
            )}
            <div className="flex min-w-0 flex-col items-center gap-2 overflow-hidden">
              {panel.doc ? (
                <DocumentPage data={panel.doc.data} letterhead={panel.doc.letterhead} scale="w" />
              ) : null}
              <Link
                href={panel.previewHref as Route}
                className="text-io-accent hover:text-io-accent-hover io-focus text-[12.5px]"
              >
                Open full size ↗
              </Link>
            </div>
          </div>
        </PaneTabs>
      ) : null}

      {t ? (
        <section
          aria-labelledby="panel-check-title"
          className="rounded-io-card border-io-line bg-io-card flex flex-col gap-1 border px-5 py-4"
        >
          <h3 id="panel-check-title" className="io-eyebrow m-0 pb-1">
            Identifier check · board 63 rules
          </h3>
          {t.checked ? (
            <ul className="m-0 flex list-none flex-col gap-1.5 p-0 text-[13px]">
              {t.rows.map((r) => (
                <li key={r.key} className="flex items-start justify-between gap-3">
                  <span className="flex items-start gap-2">
                    <span
                      role="img"
                      aria-label={r.ok ? 'Clear' : 'Found'}
                      className={`${r.ok ? 'bg-io-ok-tint text-io-ok' : 'bg-io-bad-tint text-io-bad'} rounded-io-pill mt-0.5 grid size-4 flex-none place-items-center text-[10px] font-semibold`}
                    >
                      {r.ok ? '✓' : '!'}
                    </span>
                    <span className="text-io-ink">{r.label}</span>
                  </span>
                  <span className="text-io-ink-3 text-right">{r.ok ? 'not found' : r.detail}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-io-warn m-0 text-[13px]">Not checked yet.</p>
          )}
          <div className="mt-2 flex items-center gap-3 text-[12.5px]">
            <Link
              href={t.editHref as Route}
              className="text-io-accent hover:text-io-accent-hover io-focus"
            >
              Edit {t.short}’s email
            </Link>
            {panel.canEdit && panel.tabs.length > 1 ? (
              <Button
                size="xs"
                variant="ghost"
                disabled={pending}
                onClick={() =>
                  run(`${t.supplier} taken off; redrafting`, () =>
                    removeRfqRecipientAction({ ...base, recipientId: t.recipientId })
                  )
                }
              >
                Take {t.short} off this RFQ
              </Button>
            ) : null}
          </div>
        </section>
      ) : null}

      {panel.canEdit ? (
        <form
          aria-label="Add a supplier"
          className="flex items-end gap-2"
          onSubmit={(e) => {
            e.preventDefault()
            if (adding)
              run('Supplier added; redrafting', () =>
                addRfqRecipientAction({ ...base, supplierId: adding })
              )
          }}
        >
          <label className="text-io-ink-3 flex flex-1 flex-col gap-1 text-[12px]">
            + Add supplier
            <Select
              size="md"
              value={adding}
              onChange={(e) => setAdding(e.target.value)}
              aria-label="Supplier to add"
              options={[
                { value: '', label: 'Choose a supplier of this trade' },
                ...panel.candidates.map((c) => ({
                  value: c.supplierId,
                  label: `${c.name}${c.disabled ? ` · ${c.disabled}` : ''}`,
                  disabled: !!c.disabled,
                })),
              ]}
            />
          </label>
          <Button size="md" type="submit" disabled={!adding || pending}>
            Add
          </Button>
        </form>
      ) : null}
    </div>
  )
}
