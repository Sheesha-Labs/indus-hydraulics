'use client'

import { Button, Kbd, SearchInput } from '@indus/ops-ui/controls'
import {
  formatHotkey,
  useEscapeLayer,
  useHotkeyList,
  type HotkeyListing,
} from '@indus/ops-ui/lib/use-hotkeys'
import { Drawer, useToast } from '@indus/ops-ui/overlay'
import { InlineState } from '@indus/ops-ui/states'
import type { Route } from 'next'
import Link from 'next/link'
import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import { useEffect, useRef, useState, useTransition, type ReactNode } from 'react'
import {
  askHelpAction,
  helpArticle,
  helpPanelData,
  messageHelperAction,
  searchHelpAction,
  type HelpPanelData,
} from '../../actions/help'
import type { HelpAnswer } from '../../server/help/ask'
import type { HelpArticleView, HelpSearchHit } from '../../server/help/search'
import { useShell } from './Providers'
import { useReturnFocus } from './use-return-focus'

/** Every answer says so (S35-T04): Help reads, it never changes a record. */
const READ_ONLY = 'It cannot change anything from here.'
const FIELD =
  'io-focus-field border-io-stroke rounded-io-ctl bg-io-card text-io-ink placeholder:text-io-ink-3 w-full border px-3 py-2.5 text-[13px] leading-[1.5]'

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-2">
      <h3 className="io-eyebrow m-0">{title}</h3>
      {children}
    </section>
  )
}

/** The registry's shortcuts by heading, in registration order (05 §7.7: Help lists the registry). */
function groupShortcuts(list: readonly HotkeyListing[]): Array<[string, HotkeyListing[]]> {
  const groups = new Map<string, HotkeyListing[]>()
  for (const h of list) {
    const g = h.group ?? 'Other'
    groups.set(g, [...(groups.get(g) ?? []), h])
  }
  return [...groups]
}

/** `**word**` from a search snippet, drawn bold. */
function Marked({ text }: { text: string }) {
  return (
    <>
      {text.split(/(\*\*[^*]+\*\*)/).map((p, i) =>
        p.startsWith('**') && p.endsWith('**') ? (
          <b key={i} className="text-io-ink font-medium">
            {p.slice(2, -2)}
          </b>
        ) : (
          <span key={i}>{p}</span>
        )
      )}
    </>
  )
}

/** A how-to row: title and reading time; opens its article inline (board 227's card). */
function ArticleRows({
  items,
  open,
  onToggle,
  right,
}: {
  items: readonly HelpArticleView[]
  open: string | null
  onToggle: (slug: string) => void
  right: 'minutes' | 'chevron'
}) {
  return (
    <ul className="m-0 flex list-none flex-col p-0">
      {items.map((a) => (
        <li key={a.slug} className="border-io-line border-t">
          <button
            type="button"
            aria-expanded={open === a.slug}
            onClick={() => onToggle(a.slug)}
            className="io-focus text-io-ink hover:bg-io-paper flex w-full items-center justify-between gap-3 py-2.5 text-left text-[13px]"
          >
            <span>{a.title}</span>
            <span
              className={
                right === 'minutes' ? 'text-io-accent text-[12px] tabular-nums' : 'text-io-ink-3'
              }
            >
              {right === 'minutes' ? `${a.minutes} min` : '›'}
            </span>
          </button>
          {open === a.slug ? <ArticleCard a={a} /> : null}
        </li>
      ))}
    </ul>
  )
}

function ArticleCard({ a }: { a: HelpArticleView }) {
  return (
    <div
      data-part="help-article"
      className="border-io-line rounded-io-card mb-3 flex flex-col gap-2 border px-[18px] py-4"
    >
      <span className="io-eyebrow">How to · {a.title}</span>
      {a.body.split(/\n\s*\n/).map((p, i) => (
        <p key={i} className="text-io-ink-2 m-0 text-[12.5px] leading-[1.6]">
          {p}
        </p>
      ))}
    </div>
  )
}

function AnswerCard({ a, onArticle }: { a: HelpAnswer; onArticle: (slug: string) => void }) {
  if (a.kind === 'none')
    return (
      <div className="border-io-line rounded-io-card bg-io-paper text-io-ink-2 border px-4 py-3 text-[12.5px]">
        {a.note}
      </div>
    )
  return (
    <div
      data-part="help-answer"
      className="border-io-line rounded-io-card bg-io-accent-faint flex flex-col gap-2.5 border px-[18px] py-4"
    >
      {a.kind === 'data' ? (
        <span className="text-io-ink-3 text-[11.5px]">Looked up: {a.queryText}</span>
      ) : null}
      <p className="text-io-ink m-0 text-[13px] leading-[1.6]">{a.answer}</p>
      <span className="flex flex-wrap gap-1.5">
        {a.kind === 'article' ? (
          <button
            type="button"
            onClick={() => onArticle(a.slug)}
            className="io-focus border-io-line text-io-accent rounded-full border bg-white px-2.5 py-1 text-[12px]"
          >
            {a.title} ↗
          </button>
        ) : (
          a.sources.map((s) => (
            <Link
              key={s.href}
              href={s.href as Route}
              className="io-focus border-io-line text-io-accent rounded-full border bg-white px-2.5 py-1 text-[12px]"
            >
              {s.ref} ↗
            </Link>
          ))
        )}
      </span>
      <span className="text-io-ink-3 text-[11.5px]">{READ_ONLY}</span>
    </div>
  )
}

/** "Something wrong? Message <Helper>" (Owner): a note with the page and record attached. */
function MessageHelper({ name, pathname }: { name: string; pathname: string }) {
  const [open, setOpen] = useState(false)
  const [text, setText] = useState('')
  const [pending, start] = useTransition()
  const { toast } = useToast()
  const record =
    pathname.match(/\/(?:enquiries|orders|quotations)\/([A-Z]{2,4}[-/][\w/-]+)/)?.[1] ?? null
  if (!open)
    return (
      <div className="flex w-full items-center justify-between gap-3">
        <span className="text-io-ink text-[13px]">Something wrong?</span>
        <Button onClick={() => setOpen(true)}>Message {name}</Button>
      </div>
    )
  return (
    <form
      className="flex w-full flex-col gap-2"
      onSubmit={(e) => {
        e.preventDefault()
        start(async () => {
          const r = await messageHelperAction({ text, pageUrl: pathname, recordRef: record })
          if (!r.success) toast({ kind: 'error', title: r.error })
          else {
            toast({ kind: 'success', title: `Sent to ${name}, with this page attached.` })
            setText('')
            setOpen(false)
          }
        })
      }}
    >
      <label className="text-io-ink text-[13px]" htmlFor="help-message">
        What went wrong?
      </label>
      <textarea
        id="help-message"
        rows={3}
        maxLength={2000}
        value={text}
        onChange={(e) => setText(e.target.value)}
        className={FIELD}
      />
      <span className="text-io-ink-3 text-[11.5px]">
        Sends a note to {name} with the current page{record ? ` and ${record}` : ''} attached, so
        they see what you saw.
      </span>
      <span className="flex justify-end gap-2">
        <Button variant="ghost" onClick={() => setOpen(false)}>
          Cancel
        </Button>
        <Button type="submit" busy={pending} disabled={!text.trim()}>
          Message {name}
        </Button>
      </span>
    </form>
  )
}

/**
 * S06 · Help panel (boards S06A and 227): docked on the right (no scrim, no trap). Search help, the how-tos for
 * this page, Ask the Assistant (how-tos answered from articles with no model; data questions as one typed query
 * run by code), the board's How to list, the keyboard shortcuts generated from the hotkey registry, and, for the
 * Owner, a message to the Helper. Opened from the avatar menu, `?`, or an empty state's `?help=<article>`.
 * Escape closes it; focus goes back to whatever opened it. Read-only except the message.
 */
export default function HelpPanel() {
  const shell = useShell()
  const open = shell.panels.help
  const panel = useRef<HTMLDivElement>(null)
  useReturnFocus(open, { restore: true, within: panel })
  useEscapeLayer(open, () => shell.close('help'))
  const pathname = usePathname()
  const params = useSearchParams()
  const router = useRouter()
  const shortcuts = useHotkeyList()
  const [data, setData] = useState<HelpPanelData | null>(null)
  const [query, setQuery] = useState('')
  const [hits, setHits] = useState<HelpSearchHit[] | null>(null)
  const [question, setQuestion] = useState('')
  const [answer, setAnswer] = useState<HelpAnswer | null>(null)
  const [asking, startAsk] = useTransition()
  const [expanded, setExpanded] = useState<string | null>(null)
  const [linked, setLinked] = useState<HelpArticleView | null>(null)
  const searchRef = useRef<HTMLDivElement>(null)

  // An empty state's "Forward an enquiry" links to `?help=<slug>`: open the panel on that article.
  const asked = params.get('help')
  useEffect(() => {
    if (!asked || !/^[a-z0-9][a-z0-9.-]{0,80}$/.test(asked)) return
    shell.open('help')
    let live = true
    void helpArticle(asked).then((r) => {
      if (!live || !r.success || !r.data) return
      setLinked(r.data)
      setExpanded(r.data.slug)
    })
    const next = new URLSearchParams(params.toString())
    next.delete('help')
    const qs = next.toString()
    router.replace(`${pathname}${qs ? `?${qs}` : ''}` as Route, { scroll: false })
    return () => {
      live = false
    }
  }, [asked])

  useEffect(() => {
    if (!open) return
    searchRef.current?.querySelector('input')?.focus()
    let live = true
    void helpPanelData(pathname).then((r) => {
      if (live) setData(r.success ? r.data : null)
    })
    return () => {
      live = false
    }
  }, [open, pathname])

  useEffect(() => {
    const q = query.trim()
    if (q.length < 2) return
    let live = true
    const t = setTimeout(() => {
      void searchHelpAction(q).then((r) => {
        if (live) setHits(r.success ? r.data : [])
      })
    }, 200)
    return () => {
      live = false
      clearTimeout(t)
    }
  }, [query])

  const toggle = (slug: string) => setExpanded((s) => (s === slug ? null : slug))
  const showArticle = (slug: string) => {
    setExpanded(slug)
    void helpArticle(slug).then((r) => {
      if (r.success && r.data) setLinked(r.data)
    })
  }
  const ask = () =>
    startAsk(async () => {
      const r = await askHelpAction(question)
      setAnswer(r.success ? r.data : { kind: 'none', note: r.error })
    })

  const searching = query.trim().length >= 2
  const howTos = (data?.howTos ?? []).filter(
    (a) => !data?.onThisPage.some((b) => b.slug === a.slug)
  )
  const extra =
    linked &&
    !data?.onThisPage.some((a) => a.slug === linked.slug) &&
    !howTos.some((a) => a.slug === linked.slug)
      ? linked
      : null

  return (
    <div ref={panel} className="contents">
      <Drawer
        open={open}
        onOpenChange={(next) => (next ? shell.open('help') : shell.close('help'))}
        modal={false}
        // 400, as the S03/S06 boards draw the docked panels (README: 400–460); the kit's ladder starts at 420.
        className="w-[400px]"
        variant="shell"
        title="Help"
        {...(data?.contact
          ? { footer: <MessageHelper name={data.contact} pathname={pathname} /> }
          : {})}
      >
        <div ref={searchRef}>
          <SearchInput
            placeholder="Search help"
            aria-label="Search help"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value)
              if (e.target.value.trim().length < 2) setHits(null)
            }}
          />
        </div>
        {searching ? (
          <Section title="Results">
            {hits === null ? (
              <InlineState kind="loading" />
            ) : hits.length === 0 ? (
              <p className="text-io-ink-3 m-0 text-[12.5px]">No help article matches.</p>
            ) : (
              <ul className="m-0 flex list-none flex-col p-0">
                {hits.map((h) => (
                  <li key={h.slug} className="border-io-line border-t">
                    <button
                      type="button"
                      aria-expanded={expanded === h.slug}
                      onClick={() => toggle(h.slug)}
                      className="io-focus hover:bg-io-paper flex w-full flex-col gap-0.5 py-2.5 text-left"
                    >
                      <span className="text-io-ink text-[13px]">{h.title}</span>
                      <span className="text-io-ink-3 text-[12px]">
                        <Marked text={h.snippet} />
                      </span>
                    </button>
                    {expanded === h.slug ? <ArticleCard a={h} /> : null}
                  </li>
                ))}
              </ul>
            )}
          </Section>
        ) : null}
        <Section title="On this page">
          {data === null ? (
            <InlineState kind="loading" />
          ) : data.onThisPage.length === 0 ? (
            <p className="text-io-ink-3 m-0 text-[12.5px]">No articles for this page yet.</p>
          ) : (
            <ArticleRows
              items={data.onThisPage}
              open={expanded}
              onToggle={toggle}
              right="minutes"
            />
          )}
        </Section>
        <Section title="Ask the Assistant">
          <form
            className="flex flex-col gap-2"
            onSubmit={(e) => {
              e.preventDefault()
              if (question.trim().length >= 3) ask()
            }}
          >
            <label htmlFor="help-question" className="sr-only">
              Ask the Assistant about the console
            </label>
            <textarea
              id="help-question"
              rows={2}
              maxLength={300}
              value={question}
              placeholder="Why didn't a supplier get the RFQ for an enquiry?"
              onChange={(e) => setQuestion(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault()
                  if (question.trim().length >= 3) ask()
                }
              }}
              className={FIELD}
            />
            <span className="text-io-ink-3 text-[11.5px]">
              {data && !data.ask.ok
                ? data.ask.reason
                : `Answers about using the console and its records. ${READ_ONLY}`}
            </span>
            <span className="flex justify-end">
              <Button type="submit" size="sm" busy={asking} disabled={question.trim().length < 3}>
                Ask
              </Button>
            </span>
          </form>
          {answer ? <AnswerCard a={answer} onArticle={showArticle} /> : null}
        </Section>
        {howTos.length || extra ? (
          <Section title="How to">
            <ArticleRows
              items={extra ? [extra, ...howTos] : howTos}
              open={expanded}
              onToggle={toggle}
              right="chevron"
            />
          </Section>
        ) : null}
        <Section title="Keyboard shortcuts">
          <dl className="m-0 flex flex-col gap-3">
            {groupShortcuts(shortcuts).map(([group, keys]) => (
              <div key={group} className="flex flex-col gap-1">
                <dt className="text-io-ink-2 text-[12px] font-medium">{group}</dt>
                {keys.map((h) => (
                  <dd
                    key={h.keys}
                    className="text-io-ink-2 m-0 flex items-center justify-between gap-3 text-[12.5px]"
                  >
                    <span>{h.label}</span>
                    <Kbd keys={formatHotkey(h.keys, true)} />
                  </dd>
                ))}
              </div>
            ))}
          </dl>
        </Section>
      </Drawer>
    </div>
  )
}
