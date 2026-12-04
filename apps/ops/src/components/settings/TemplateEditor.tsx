'use client'

import { checkTemplate, fillTemplate, sampleValue, templateError } from '@indus/ops-core'
import { Button } from '@indus/ops-ui/controls'
import { useToast } from '@indus/ops-ui/overlay'
import { Chip, SignoffTag } from '@indus/ops-ui/status'
import type { Route } from 'next'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useMemo, useRef, useTransition } from 'react'
import {
  saveEmailTemplateAction,
  toggleLearnFromSentAction,
} from '../../app/(console)/settings/templates/actions/templates'
import type { TemplateView } from '../../data/settings-templates'
import HeaderActions from '../route/HeaderActions'
import LeaveGuard from './LeaveGuard'
import { useDirtyForm } from './useDirtyForm'

const FRAME =
  'io-focus-field border-io-stroke bg-io-card text-io-ink rounded-io-ctl w-full min-w-0 border px-3 text-[13px]'
const RO = 'bg-io-paper border-io-line text-io-ink-2'
const CARD = 'rounded-io-card border-io-line bg-io-card flex flex-col gap-3 border px-[18px] py-4'

/**
 * Board 216 editor (S34-T03): subject and body with the template's variables beside them (click inserts at the
 * cursor), tone notes, a preview filled with stand-in values, and Learn from my sent mail. An unknown variable or
 * a broken brace is shown at once and keeps Save off; Save sits in the header while the form is changed.
 */
export default function TemplateEditor({ t, canEdit }: { t: TemplateView; canEdit: boolean }) {
  const form = useDirtyForm({ subject: t.subject, body: t.body, toneNotes: t.toneNotes })
  const v = form.value
  const body = useRef<HTMLTextAreaElement>(null)
  const [pending, start] = useTransition()
  const { toast } = useToast()
  const router = useRouter()
  const error = templateError(checkTemplate({ subject: v.subject, body: v.body }, t.variables))
  const preview = useMemo(() => {
    const values = Object.fromEntries(t.variables.map((k) => [k, sampleValue(k)]))
    return {
      subject: fillTemplate(v.subject, values).text,
      body: fillTemplate(v.body, values).text,
      fallback: t.variables.some((k) => k === 'salutation' || k.endsWith('first_name')),
    }
  }, [v.subject, v.body, t.variables])
  const insert = (name: string) => {
    const el = body.current
    const token = `{${name}}`
    if (!el) return form.set('body', `${v.body}${token}`)
    const at = el.selectionStart ?? v.body.length
    form.set('body', `${v.body.slice(0, at)}${token}${v.body.slice(el.selectionEnd ?? at)}`)
  }
  const from =
    t.mailboxRole === 'client'
      ? 'sales@'
      : t.mailboxRole === 'supplier'
        ? 'purchase@'
        : 'the system sender'
  return (
    <div
      data-built="settings-templates-editor"
      className="grid min-w-0 grid-cols-[minmax(0,1fr)_300px] items-start gap-4"
    >
      <LeaveGuard changes={form.changed.length} />
      <HeaderActions>
        {canEdit ? (
          form.dirty ? (
            <span className="flex items-center gap-2">
              <Button variant="ghost" size="sm" onClick={form.reset}>
                Discard
              </Button>
              <Button
                variant="primary"
                size="sm"
                busy={pending}
                disabled={!!error}
                onClick={() =>
                  start(async () => {
                    const r = await saveEmailTemplateAction({
                      key: t.key,
                      ...v,
                      version: t.version,
                    })
                    if (!r.success) {
                      toast({ kind: 'error', title: r.error })
                      return
                    }
                    toast({ kind: 'success', title: `${t.label} saved` })
                    form.commit()
                    router.refresh()
                  })
                }
              >
                Save
              </Button>
            </span>
          ) : null
        ) : (
          <Chip tone="n" label="Owner only" />
        )}
      </HeaderActions>
      <div className="flex min-w-0 flex-col gap-4">
        <section className={CARD}>
          <div className="flex items-start justify-between gap-2">
            <span className="flex flex-col gap-0.5">
              <h2 className="io-eyebrow m-0 font-normal">{t.label}</h2>
              <span className="text-io-ink-3 text-[12.5px]">From {from}</span>
            </span>
            {t.awaiting ? <SignoffTag /> : null}
          </div>
          <label className="flex flex-col gap-1.5">
            <span className="text-io-ink-2 text-[12px] font-medium">Subject</span>
            <input
              value={v.subject}
              readOnly={!canEdit}
              onChange={(e) => form.set('subject', e.target.value)}
              className={`${FRAME} h-io-field ${canEdit ? '' : RO}`}
            />
          </label>
          <label className="flex flex-col gap-1.5">
            <span className="text-io-ink-2 text-[12px] font-medium">Email</span>
            <textarea
              ref={body}
              value={v.body}
              readOnly={!canEdit}
              rows={12}
              onChange={(e) => form.set('body', e.target.value)}
              aria-invalid={error ? true : undefined}
              className={`${FRAME} resize-y py-2 leading-[1.55] ${canEdit ? '' : RO} ${error ? 'border-io-bad-solid' : ''}`}
            />
          </label>
          {error ? (
            <p role="alert" className="text-io-bad m-0 text-[12px]">
              {error}
            </p>
          ) : null}
          <label className="flex flex-col gap-1.5">
            <span className="io-eyebrow">Tone notes</span>
            <textarea
              value={v.toneNotes}
              readOnly={!canEdit}
              rows={2}
              onChange={(e) => form.set('toneNotes', e.target.value)}
              className={`${FRAME} resize-y py-2 ${canEdit ? '' : RO}`}
            />
          </label>
        </section>
        <section className={CARD} data-part="template-preview">
          <span className="io-eyebrow">Preview with stand-in values</span>
          <div className="rounded-io-ctl bg-io-paper border-io-line flex flex-col gap-2 border px-3 py-2.5 text-[12.5px]">
            <span className="font-medium">{preview.subject}</span>
            <span className="leading-[1.55] whitespace-pre-wrap">{preview.body}</span>
          </div>
          {preview.fallback ? (
            <p className="text-io-ink-3 m-0 text-[12px]">
              &ldquo;Sir or Madam&rdquo; is used when the contact has no first name. A variable the
              record cannot fill blocks the send until it is set.
            </p>
          ) : null}
        </section>
      </div>
      <div className="flex flex-col gap-4">
        <section className={CARD}>
          <span className="io-eyebrow">Mailbox</span>
          <span className="text-[13px]">{from}</span>
        </section>
        <section className={CARD}>
          <span className="flex items-center justify-between gap-2">
            <span className="io-eyebrow">Learn from my sent mail</span>
            <input
              type="checkbox"
              aria-label="Learn from my sent mail"
              disabled={!canEdit || pending}
              defaultChecked={t.learnFromSent}
              onChange={(e) =>
                start(async () => {
                  const r = await toggleLearnFromSentAction({ key: t.key, on: e.target.checked })
                  if (!r.success) toast({ kind: 'error', title: r.error })
                })
              }
            />
          </span>
          <p className="text-io-ink-2 m-0 text-[12.5px]">
            Adjusts phrasing from your last 200 sent emails of this kind. Learned phrases appear in{' '}
            <Link
              href={'/assistant/learned' as Route}
              className="text-io-accent io-focus rounded-io-tag underline underline-offset-2"
            >
              Preferences learned
            </Link>
            .
          </p>
        </section>
        <section className={CARD}>
          <span className="io-eyebrow">Variables</span>
          <span className="flex flex-wrap gap-1.5">
            {t.variables.length ? (
              t.variables.map((name) => (
                <button
                  key={name}
                  type="button"
                  disabled={!canEdit}
                  onClick={() => insert(name)}
                  className="io-focus rounded-io-tag bg-io-warn-tint text-io-warn px-1.5 py-0.5 text-[11.5px]"
                >
                  {`{${name}}`}
                </button>
              ))
            ) : (
              <span className="text-io-ink-3 text-[12.5px]">This template takes no variables.</span>
            )}
          </span>
        </section>
      </div>
    </div>
  )
}
