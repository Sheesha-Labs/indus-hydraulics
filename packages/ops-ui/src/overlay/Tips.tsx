'use client'

import { tipRuns, type TipKey } from '@indus/ops-core'
import * as RadixPopover from '@radix-ui/react-popover'
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { cn } from '../lib/cn'
import { LAYER } from './styles'

/**
 * Guided tips (S35-T03, board 226): a navy bubble beside a control the first time it is on screen, one at a
 * time, "Got it" to dismiss for good (per user, on the server) and Escape to hide it for this session. Tips are
 * supplementary: the bubble is non-modal, never takes focus and never covers the control's own action. Without
 * a TipsProvider an anchor renders its child alone (the kit, tests, the client portal).
 */
export interface TipsProviderProps {
  /** Each tip's text, variables already filled (`**word**` draws bold). */
  copy: Readonly<Partial<Record<TipKey, string>>>
  /** Keys this user has already dismissed. */
  dismissed: readonly TipKey[]
  /** Persist "Got it" (the server action). */
  onDismiss: (key: TipKey) => void
  children: ReactNode
}

interface TipsApi {
  seen: (key: TipKey, owner: string) => void
  unseen: (key: TipKey, owner: string) => void
  activeOwner: string | null
  active: TipKey | null
  text: (key: TipKey) => string | undefined
  dismiss: (key: TipKey) => void
  hide: (key: TipKey) => void
}

const TipsContext = createContext<TipsApi | null>(null)

/**
 * The queue rule: of the tips whose control is on screen, in the order they first appeared, the first that is
 * neither dismissed nor hidden this session and has copy. One at a time. Pure.
 */
export function nextTip(
  seen: ReadonlyArray<{ key: TipKey; owner: string }>,
  gone: ReadonlySet<TipKey>,
  hidden: ReadonlySet<TipKey>,
  hasCopy: (key: TipKey) => boolean
): { key: TipKey; owner: string } | null {
  return seen.find((s) => !gone.has(s.key) && !hidden.has(s.key) && hasCopy(s.key)) ?? null
}

export function TipsProvider({ copy, dismissed, onDismiss, children }: TipsProviderProps) {
  // What this session added on top of the server's list, tagged with the list it applies to: when "Show tips
  // again" refreshes the page the server's list changes, these fall away, and every tip may show once more.
  const base = dismissed.join(',')
  const [local, setLocal] = useState<{ base: string; gone: TipKey[]; hidden: TipKey[] }>({
    base,
    gone: [],
    hidden: [],
  })
  const mine = local.base === base ? local : { base, gone: [], hidden: [] }
  const gone = useMemo(() => new Set<TipKey>([...dismissed, ...mine.gone]), [dismissed, mine.gone])
  const hidden = useMemo(() => new Set<TipKey>(mine.hidden), [mine.hidden])
  const [seen, setSeen] = useState<Array<{ key: TipKey; owner: string }>>([])

  const seenTip = useCallback((key: TipKey, owner: string) => {
    setSeen((s) => (s.some((x) => x.owner === owner) ? s : [...s, { key, owner }]))
  }, [])
  const unseen = useCallback((_key: TipKey, owner: string) => {
    setSeen((s) => s.filter((x) => x.owner !== owner))
  }, [])
  const dismiss = useCallback(
    (key: TipKey) => {
      setLocal((l) => {
        const cur = l.base === base ? l : { base, gone: [], hidden: [] }
        return { ...cur, gone: [...cur.gone, key] }
      })
      onDismiss(key)
    },
    [onDismiss, base]
  )
  const hide = useCallback(
    (key: TipKey) =>
      setLocal((l) => {
        const cur = l.base === base ? l : { base, gone: [], hidden: [] }
        return { ...cur, hidden: [...cur.hidden, key] }
      }),
    [base]
  )

  const next = nextTip(seen, gone, hidden, (k) => Boolean(copy[k]))
  const api = useMemo<TipsApi>(
    () => ({
      seen: seenTip,
      unseen,
      activeOwner: next?.owner ?? null,
      active: next?.key ?? null,
      text: (k) => copy[k],
      dismiss,
      hide,
    }),
    [seenTip, unseen, next?.owner, next?.key, copy, dismiss, hide]
  )
  return <TipsContext.Provider value={api}>{children}</TipsContext.Provider>
}

/** A modal dialog or the command bar owns focus: no tip opens over it. */
function overlayOpen(): boolean {
  return Boolean(document.querySelector('[role="dialog"][aria-modal="true"], [role="alertdialog"]'))
}

export interface TipAnchorProps {
  tipKey: TipKey
  children: ReactNode
  side?: 'top' | 'right' | 'bottom' | 'left'
  className?: string
}

/** Wrap a control that carries a tip. Registers once it is on screen; shows the bubble when it is its turn. */
export function TipAnchor({ tipKey, children, side = 'bottom', className }: TipAnchorProps) {
  const api = useContext(TipsContext)
  const owner = useId()
  const ref = useRef<HTMLSpanElement>(null)
  const [blocked, setBlocked] = useState(false)

  // seen/unseen are stable callbacks: the anchor registers once, not on every queue change.
  const seen = api?.seen
  const unseen = api?.unseen
  useEffect(() => {
    if (!seen || !unseen || !ref.current || typeof IntersectionObserver === 'undefined') return
    const el = ref.current
    const io = new IntersectionObserver((entries) => {
      for (const e of entries) {
        if (e.isIntersecting) seen(tipKey, owner)
        else unseen(tipKey, owner)
      }
    })
    io.observe(el)
    return () => {
      io.disconnect()
      unseen(tipKey, owner)
    }
  }, [tipKey, owner, seen, unseen])

  const mine = api?.activeOwner === owner
  useEffect(() => {
    if (!mine) return
    const check = () => setBlocked(overlayOpen())
    const first = setTimeout(check, 0)
    const t = setInterval(check, 500)
    return () => {
      clearTimeout(first)
      clearInterval(t)
    }
  }, [mine])

  if (!api) return <>{children}</>
  const text = api.text(tipKey)
  const open = mine && !blocked && Boolean(text)
  const done = () => {
    api.dismiss(tipKey)
    ref.current?.querySelector<HTMLElement>('a,button,[tabindex]')?.focus()
  }
  return (
    <RadixPopover.Root open={open}>
      <RadixPopover.Anchor asChild>
        <span ref={ref} data-tip-anchor={tipKey} className={cn('inline-flex', className)}>
          {children}
        </span>
      </RadixPopover.Anchor>
      <RadixPopover.Portal>
        <RadixPopover.Content
          side={side}
          align="start"
          sideOffset={10}
          collisionPadding={12}
          onOpenAutoFocus={(e) => e.preventDefault()}
          onCloseAutoFocus={(e) => e.preventDefault()}
          onEscapeKeyDown={() => api.hide(tipKey)}
          onInteractOutside={(e) => e.preventDefault()}
          aria-label="Tip"
          className={cn(LAYER.float, 'outline-none')}
        >
          <TipBubble text={text ?? ''} onGotIt={done} />
          <RadixPopover.Arrow asChild width={12} height={6}>
            <span className="bg-io-navy block size-3 -translate-y-[6px] rotate-45" />
          </RadixPopover.Arrow>
        </RadixPopover.Content>
      </RadixPopover.Portal>
    </RadixPopover.Root>
  )
}

/** Board 226's bubble: navy, radius 10, 14 × 14, 12.5/1.55 white, control names bold, "Got it" bottom right. */
export function TipBubble({
  text,
  onGotIt,
  className,
}: {
  text: string
  onGotIt?: () => void
  className?: string
}) {
  return (
    <div
      data-part="tip"
      className={cn(
        'rounded-io-card bg-io-navy shadow-io-e3 flex w-[300px] flex-col gap-2 px-3.5 pt-3.5 pb-3 text-[12.5px] leading-[1.55] text-white motion-safe:transition-opacity',
        className
      )}
    >
      <p className="m-0">
        {tipRuns(text).map((r, i) =>
          r.bold ? (
            <b key={i} className="font-medium">
              {r.text}
            </b>
          ) : (
            <span key={i}>{r.text}</span>
          )
        )}
      </p>
      <button
        type="button"
        onClick={onGotIt}
        className="io-focus rounded-io-tag self-end text-[12.5px] text-white/80 hover:text-white"
      >
        Got it
      </button>
    </div>
  )
}
