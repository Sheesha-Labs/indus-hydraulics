'use client'

import { EMPTY_KEYS, PAGE_KEYS, isTipKey, tipText, type EmptyKey } from '@indus/ops-core'
import { Button } from '@indus/ops-ui/controls'
import { TipBubble, useToast } from '@indus/ops-ui/overlay'
import { EmptyState } from '@indus/ops-ui/states'
import { Chip, SignoffTag } from '@indus/ops-ui/status'
import { useRouter } from 'next/navigation'
import { useTransition } from 'react'
import {
  confirmHelpArticleAction,
  saveHelpArticleAction,
} from '../../app/(console)/settings/help-content/actions/help-content'
import type { HelpContentRow } from '../../data/settings-help-content'
import HeaderActions from '../route/HeaderActions'
import LeaveGuard from './LeaveGuard'
import { useDirtyForm } from './useDirtyForm'

const FRAME =
  'io-focus-field border-io-stroke bg-io-card text-io-ink rounded-io-ctl w-full min-w-0 border px-3 text-[13px]'
const RO = 'bg-io-paper border-io-line text-io-ink-2'
const CARD = 'rounded-io-card border-io-line bg-io-card flex flex-col gap-3 border px-[18px] py-4'

/** The preview as the console shows it: the Help panel's article card, the tip bubble, or the empty state. */
function Preview({ a, title, body }: { a: HelpContentRow; title: string; body: string }) {
  if (a.kind === 'tip') {
    const key = a.slug.replace(/^tip\./, '')
    return <TipBubble text={isTipKey(key) ? tipText(key, { body }, { undo_minutes: 5 }) : body} />
  }
  if (a.kind === 'empty_state') {
    const key = a.slug.replace(/^empty\./, '') as EmptyKey
    const action = EMPTY_KEYS[key]?.action
    return (
      <EmptyState
        mark="IH"
        title={title}
        text={body}
        actions={
          action ? (
            <span className="border-io-stroke rounded-io-ctl border px-3 py-1.5 text-[12.5px]">
              {action.label}
            </span>
          ) : null
        }
      />
    )
  }
  return (
    <div className="border-io-line rounded-io-card flex flex-col gap-2 border px-[18px] py-4">
      <span className="io-eyebrow">How to · {title}</span>
      {body.split(/\n\s*\n/).map((p, i) => (
        <p key={i} className="text-io-ink-2 m-0 text-[12.5px] leading-[1.6]">
          {p}
        </p>
      ))}
    </div>
  )
}

/**
 * S35-T05 editor: title, text (plain paragraphs, no HTML), the pages a how-to belongs to, and whether it is
 * shown; the preview renders it exactly as Help, a tip or an empty state would. Save sits in the header while the
 * form is changed; an Owner's save confirms awaiting copy. A Helper reads.
 */
export default function HelpContentEditor({ a, canEdit }: { a: HelpContentRow; canEdit: boolean }) {
  const form = useDirtyForm({
    title: a.title,
    body: a.body,
    pageKeys: a.pageKeys,
    published: a.published,
  })
  const v = form.value
  const [pending, start] = useTransition()
  const { toast } = useToast()
  const router = useRouter()
  const save = () =>
    start(async () => {
      const r = await saveHelpArticleAction({ slug: a.slug, ...v, version: a.version })
      if (!r.success) {
        toast({ kind: 'error', title: r.error })
        return
      }
      toast({
        kind: 'success',
        title: `${v.title} saved${r.data.confirmed ? ' and confirmed' : ''}`,
      })
      form.commit()
      router.refresh()
    })
  const togglePage = (k: string) =>
    form.set(
      'pageKeys',
      v.pageKeys.includes(k) ? v.pageKeys.filter((x) => x !== k) : [...v.pageKeys, k]
    )
  return (
    <div
      data-built="settings-help-editor"
      className="grid min-w-0 grid-cols-[minmax(0,1fr)_340px] items-start gap-4"
    >
      <LeaveGuard changes={form.changed.length} />
      <HeaderActions>
        {canEdit ? (
          form.dirty ? (
            <span className="flex items-center gap-2">
              <Button variant="ghost" size="sm" onClick={form.reset}>
                Discard
              </Button>
              <Button variant="primary" size="sm" busy={pending} onClick={save}>
                Save
              </Button>
            </span>
          ) : a.awaiting ? (
            <Button
              size="sm"
              busy={pending}
              onClick={() =>
                start(async () => {
                  const r = await confirmHelpArticleAction({ slug: a.slug, version: a.version })
                  if (!r.success) toast({ kind: 'error', title: r.error })
                  else {
                    toast({ kind: 'success', title: `${a.title} confirmed` })
                    router.refresh()
                  }
                })
              }
            >
              Confirm as written
            </Button>
          ) : null
        ) : (
          <Chip tone="n" label="Owner only" />
        )}
      </HeaderActions>
      <section className={CARD}>
        <div className="flex items-start justify-between gap-2">
          <h2 className="io-eyebrow m-0 font-normal">{a.slug}</h2>
          {a.awaiting ? <SignoffTag /> : null}
        </div>
        <label className="flex flex-col gap-1.5">
          <span className="text-io-ink-2 text-[12px] font-medium">Title</span>
          <input
            value={v.title}
            readOnly={!canEdit}
            onChange={(e) => form.set('title', e.target.value)}
            className={`${FRAME} h-io-field ${canEdit ? '' : RO}`}
          />
        </label>
        <label className="flex flex-col gap-1.5">
          <span className="text-io-ink-2 text-[12px] font-medium">Text</span>
          <textarea
            value={v.body}
            readOnly={!canEdit}
            rows={a.kind === 'how_to' ? 8 : 4}
            onChange={(e) => form.set('body', e.target.value)}
            className={`${FRAME} resize-y py-2 leading-[1.55] ${canEdit ? '' : RO}`}
          />
          <span className="text-io-ink-3 text-[11.5px]">
            Plain words; a blank line starts a new paragraph.
            {a.kind === 'tip'
              ? ' **Word** draws a control’s name in bold; {undo_minutes} is the undo window.'
              : ''}
          </span>
        </label>
        {a.kind === 'how_to' ? (
          <fieldset className="m-0 flex flex-col gap-1.5 border-0 p-0">
            <legend className="text-io-ink-2 mb-1.5 text-[12px] font-medium">Shown on</legend>
            <span className="flex flex-wrap gap-1.5">
              {PAGE_KEYS.map((k) => (
                <label
                  key={k}
                  className="has-[:checked]:border-io-accent has-[:checked]:bg-io-accent-faint border-io-line rounded-full border px-2 py-0.5 text-[12px]"
                >
                  <input
                    type="checkbox"
                    className="sr-only"
                    checked={v.pageKeys.includes(k)}
                    disabled={!canEdit}
                    onChange={() => togglePage(k)}
                  />
                  {k}
                </label>
              ))}
            </span>
          </fieldset>
        ) : null}
        <label className="flex items-center gap-2 text-[13px]">
          <input
            type="checkbox"
            checked={v.published}
            disabled={!canEdit}
            onChange={(e) => form.set('published', e.target.checked)}
          />
          Shown in the console
        </label>
      </section>
      <section className={CARD} data-part="help-preview">
        <span className="io-eyebrow">Preview</span>
        <Preview a={a} title={v.title} body={v.body} />
      </section>
    </div>
  )
}
