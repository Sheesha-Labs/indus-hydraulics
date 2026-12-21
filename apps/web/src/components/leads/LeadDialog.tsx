'use client'

import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react'
import * as Dialog from '@radix-ui/react-dialog'
import { buttonVariants } from '@indus/ui'
import { DIAL_COUNTRIES } from '@indus/domain'
import CountryPicker, { countryPickerOpen } from '../phone/CountryPicker'
import { GCC_ORDER, cleanPhoneInput, defaultPhoneCountry, orderCountries } from '../../lib/phone'
import { CALLBACK_STORAGE } from '../../lib/callback/rules'
import {
  DATASHEET_CONTACT_KEY,
  DATASHEET_FIELDS,
  readSavedContact,
  validateDatasheetFields,
  type DatasheetField,
  type DatasheetFieldErrors,
  type LeadFormResult,
} from '../../lib/datasheet-lead'

type Props = {
  /** Small line above the title, e.g. "Product datasheet". */
  eyebrow: string
  title: string
  /** Muted line under the title, e.g. "Part 12345". */
  subtitle?: string
  /** `open`: the answer is a link, opened in a new tab. `record`: nothing opens. */
  mode: 'open' | 'record'
  /** What the tab says while the server answers, e.g. "Opening datasheet…". */
  openingLabel: string
  /** Submit button text for each mode. */
  submitLabel: string
  /** Extra fields the action needs (the part number, the catalogue). */
  fields: Record<string, string>
  submit: (fd: FormData) => Promise<LeadFormResult>
  copy: {
    /** Screen-reader line once the link has opened / the request is recorded. */
    announceOpened: string
    announceRecorded: string
    /** Success panel. */
    openedTitle: string
    openedLinkText: string
    recordedTitle: string
    recordedBody: (email: string) => ReactNode
    privacy: string
  }
  onSuccess?: () => void
  onClose: () => void
}

type Status = 'idle' | 'submitting' | 'success' | 'error' | 'rate_limited'

/**
 * The lead dialog behind every "give us your details first" button: a centred
 * dialog asking name, email, company and phone. Callers pass the copy and the
 * server action (the product page's datasheet, the catalogues hub's PDFs). On
 * success a link opens in a new tab (`open` mode), or the request is only
 * recorded (`record` mode).
 *
 * The new tab is opened synchronously in the submit handler, before the
 * server answers, and pointed at the PDF once it does — a tab opened after an
 * `await` is no longer a user gesture and pop-up blockers stop it. If the
 * browser blocks it anyway, the success panel carries the link.
 *
 * Radix Dialog supplies the focus trap, Escape, scroll lock and focus return,
 * as for the call-back prompt.
 */
export default function LeadDialog({
  eyebrow,
  title,
  subtitle,
  mode,
  openingLabel,
  submitLabel,
  fields,
  submit: submitAction,
  copy,
  onSuccess,
  onClose,
}: Props) {
  const saved = useMemo(() => {
    try {
      return readSavedContact(window.localStorage.getItem(DATASHEET_CONTACT_KEY))
    } catch {
      return null
    }
  }, [])
  const defaultIso = useMemo(() => defaultPhoneCountry(DIAL_COUNTRIES), [])
  const ordered = useMemo(
    () => orderCountries(DIAL_COUNTRIES, saved?.iso ?? defaultIso),
    [saved, defaultIso]
  )
  const topCount = useMemo(() => {
    const top = new Set<string>([saved?.iso ?? defaultIso, ...GCC_ORDER])
    let n = 0
    while (n < ordered.length && top.has(ordered[n]![0])) n++
    return n
  }, [ordered, saved, defaultIso])

  const [values, setValues] = useState({
    name: saved?.name ?? '',
    email: saved?.email ?? '',
    company: saved?.company ?? '',
    phone: saved?.phone ?? '',
  })
  const [iso, setIso] = useState(saved?.iso ?? ordered[0]?.[0] ?? 'AE')
  const [attempted, setAttempted] = useState(false)
  const [serverErrors, setServerErrors] = useState<DatasheetFieldErrors>({})
  const [status, setStatus] = useState<Status>('idle')
  const [url, setUrl] = useState<string | null>(null)
  // Set when the dialog mounts, for the server's too-fast-to-be-a-person check.
  const openedAt = useRef(0)
  useEffect(() => {
    openedAt.current = Date.now()
  }, [])
  const ids = { name: useId(), email: useId(), company: useId(), phone: useId(), err: useId() }

  const dial = ordered.find((c) => c[0] === iso)?.[1] ?? '+971'
  const errors: DatasheetFieldErrors = attempted
    ? { ...serverErrors, ...validateDatasheetFields({ ...values, dial }) }
    : serverErrors
  const busy = status === 'submitting'

  const set = (key: keyof typeof values) => (v: string) => {
    setServerErrors({})
    setValues((prev) => ({ ...prev, [key]: key === 'phone' ? cleanPhoneInput(v) : v }))
  }

  const focus = (form: HTMLFormElement, key: DatasheetField) =>
    form.querySelector<HTMLInputElement>(`[name="${key}"]`)?.focus()

  async function submit(form: HTMLFormElement) {
    if (busy || status === 'success') return
    setAttempted(true)
    setServerErrors({})
    const found = validateDatasheetFields({ ...values, dial })
    const bad = DATASHEET_FIELDS.find((k) => found[k])
    if (bad) {
      focus(form, bad)
      return
    }

    // Before any await: still inside the click, so the browser allows it.
    let tab: Window | null = null
    if (mode === 'open') {
      try {
        tab = window.open('', '_blank')
        if (tab) {
          tab.document.title = openingLabel
          tab.document.body.textContent = openingLabel
        }
      } catch {
        tab = null
      }
    }

    const fd = new FormData()
    for (const [k, v] of Object.entries(fields)) fd.set(k, v)
    fd.set('name', values.name)
    fd.set('email', values.email.trim().toLowerCase())
    fd.set('company', values.company)
    fd.set('phoneCountry', iso)
    fd.set('phone', values.phone)
    fd.set('pageUrl', `${window.location.origin}${window.location.pathname}`)
    fd.set('referrer', document.referrer)
    try {
      const utm = JSON.parse(window.sessionStorage.getItem(CALLBACK_STORAGE.utm) ?? '{}') as Record<
        string,
        string
      >
      for (const [k, v] of Object.entries(utm)) fd.set(k, v)
    } catch {
      // No stored campaign.
    }
    const trap = new FormData(form).get('website')
    fd.set('website', typeof trap === 'string' ? trap : '')
    fd.set('elapsedMs', String(Date.now() - openedAt.current))

    setStatus('submitting')
    try {
      const result = await submitAction(fd)
      if (result.success) {
        const href = result.data.url
        if (tab && href) {
          tab.opener = null
          tab.location.href = new URL(href, window.location.origin).toString()
        } else tab?.close()
        setUrl(href)
        setStatus('success')
        try {
          window.localStorage.setItem(DATASHEET_CONTACT_KEY, JSON.stringify({ ...values, iso }))
        } catch {
          // Storage blocked: the form is simply empty next time.
        }
        onSuccess?.()
        return
      }
      tab?.close()
      if (result.error === 'invalid') {
        setServerErrors(result.fieldErrors)
        setStatus('idle')
        const first = DATASHEET_FIELDS.find((k) => result.fieldErrors[k])
        if (first) focus(form, first)
        return
      }
      setStatus(result.error === 'rate_limited' ? 'rate_limited' : 'error')
    } catch {
      tab?.close()
      setStatus('error')
    }
  }

  const fieldCls = (invalid: boolean) =>
    'h-11 w-full rounded-md border bg-ih-surface px-[14px] text-[14px] text-ih-ink outline-none ' +
    'transition-[border-color,box-shadow] duration-150 placeholder:text-ih-muted ' +
    'focus:border-ih-accent focus:ring-[3px] focus:ring-ih-accent-soft read-only:bg-ih-surface-2 ' +
    'max-[767px]:text-[16px] ' +
    (invalid ? 'border-ih-danger ring-[3px] ring-ih-danger-soft' : 'border-ih-border-strong')
  const labelCls = 'mb-1.5 block text-[12px] font-medium text-ih-ink-2'
  const errorCls = 'mt-[5px] text-[11.5px] text-ih-danger-ink'

  const text = (
    key: 'name' | 'email' | 'company',
    label: string,
    extra: { type?: string; autoComplete: string; placeholder: string; inputMode?: 'email' }
  ) => (
    <div>
      <label htmlFor={ids[key]} className={labelCls}>
        {label}
      </label>
      <input
        id={ids[key]}
        name={key}
        type={extra.type ?? 'text'}
        inputMode={extra.inputMode}
        autoComplete={extra.autoComplete}
        placeholder={extra.placeholder}
        value={values[key]}
        readOnly={busy}
        aria-invalid={!!errors[key] || undefined}
        aria-describedby={errors[key] ? `${ids.err}-${key}` : undefined}
        onChange={(e) => set(key)(e.target.value)}
        className={fieldCls(!!errors[key])}
      />
      {errors[key] ? (
        <p id={`${ids.err}-${key}`} className={errorCls}>
          {errors[key]}
        </p>
      ) : null}
    </div>
  )

  return (
    <Dialog.Root open modal onOpenChange={(o) => !o && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay className="bg-ih-scrim fixed inset-0 z-[90] grid animate-[ih-fade-in_180ms_ease-out] place-items-center overflow-y-auto px-4 py-8">
          <Dialog.Content
            aria-describedby={undefined}
            onEscapeKeyDown={(e) => {
              // An open country list takes the Escape; the dialog stays.
              if (countryPickerOpen()) e.preventDefault()
            }}
            className="bg-ih-surface relative w-[min(480px,calc(100vw-32px))] animate-[ih-cb-rise_220ms_cubic-bezier(.2,.7,.2,1)] rounded-lg px-7 pt-7 pb-6 shadow-[0_24px_64px_rgba(10,16,30,.28)] outline-none motion-reduce:animate-[ih-fade-in_180ms_ease-out] sm:px-8"
          >
            <Dialog.Close
              aria-label="Close"
              className="text-ih-muted hover:bg-ih-surface-2 hover:text-ih-ink focus-visible:outline-ih-accent absolute top-3 right-3 grid h-10 w-10 place-items-center rounded-md transition-colors focus-visible:outline-2 focus-visible:outline-offset-2"
            >
              <svg
                width="18"
                height="18"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.6"
                strokeLinecap="round"
                aria-hidden="true"
              >
                <path d="M6 6l12 12M18 6 6 18" />
              </svg>
            </Dialog.Close>

            <p className="text-ih-accent text-[11px] font-semibold tracking-[0.1em] uppercase">
              {eyebrow}
            </p>
            <Dialog.Title className="text-ih-ink mt-1.5 pr-10 text-[20px] leading-snug font-medium tracking-[-0.01em]">
              {title}
            </Dialog.Title>
            {subtitle ? (
              <p className="text-ih-muted mt-1 text-[12.5px] tabular-nums">{subtitle}</p>
            ) : null}

            <div aria-live="polite" className="sr-only">
              {status === 'success'
                ? mode === 'open'
                  ? copy.announceOpened
                  : copy.announceRecorded
                : ''}
            </div>

            {status === 'success' ? (
              <div className="pt-5">
                <p className="text-ih-ink text-[15px] font-medium">
                  {url ? copy.openedTitle : copy.recordedTitle}
                </p>
                <p className="text-ih-ink-2 mt-1.5 text-[14px] leading-[1.55]">
                  {url ? (
                    <>
                      If it didn&rsquo;t open,{' '}
                      <a
                        href={url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-ih-accent hover:text-ih-accent-hover underline underline-offset-[3px]"
                      >
                        {copy.openedLinkText}
                      </a>
                      .
                    </>
                  ) : (
                    copy.recordedBody(values.email.trim().toLowerCase())
                  )}
                </p>
                <Dialog.Close className={`${buttonVariants({ kind: 'outline', size: 'md' })} mt-5`}>
                  Back to the page
                </Dialog.Close>
              </div>
            ) : (
              <form
                noValidate
                onSubmit={(e) => {
                  e.preventDefault()
                  void submit(e.currentTarget)
                }}
                className="relative mt-5 flex flex-col gap-4"
              >
                <input
                  type="text"
                  name="website"
                  tabIndex={-1}
                  autoComplete="off"
                  aria-hidden="true"
                  className="absolute top-0 -left-[9999px] h-px w-px opacity-0"
                />
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  {text('name', 'Name', { autoComplete: 'name', placeholder: 'Full name' })}
                  {text('company', 'Company', {
                    autoComplete: 'organization',
                    placeholder: 'Company name',
                  })}
                </div>
                {text('email', 'Work email', {
                  type: 'email',
                  inputMode: 'email',
                  autoComplete: 'email',
                  placeholder: 'name@company.com',
                })}
                <div>
                  <label htmlFor={ids.phone} className={labelCls}>
                    Phone / WhatsApp
                  </label>
                  <div className="relative">
                    <div
                      className={`bg-ih-surface focus-within:border-ih-accent focus-within:ring-ih-accent-soft flex h-11 overflow-hidden rounded-md border transition-[border-color,box-shadow] duration-150 focus-within:ring-[3px] ${
                        errors.phone
                          ? 'border-ih-danger ring-ih-danger-soft ring-[3px]'
                          : 'border-ih-border-strong'
                      }`}
                    >
                      <CountryPicker
                        countries={ordered}
                        topCount={topCount}
                        value={iso}
                        disabled={busy}
                        onChange={setIso}
                      />
                      <input
                        id={ids.phone}
                        name="phone"
                        type="tel"
                        inputMode="tel"
                        autoComplete="tel-national"
                        placeholder="52 123 4567"
                        value={values.phone}
                        readOnly={busy}
                        aria-invalid={!!errors.phone || undefined}
                        aria-describedby={errors.phone ? `${ids.err}-phone` : undefined}
                        onChange={(e) => set('phone')(e.target.value)}
                        className="text-ih-ink placeholder:text-ih-muted min-w-0 flex-1 border-0 bg-transparent px-[14px] text-[14px] tabular-nums outline-none max-[767px]:text-[16px]"
                      />
                    </div>
                  </div>
                  {errors.phone ? (
                    <p id={`${ids.err}-phone`} className={errorCls}>
                      {errors.phone}
                    </p>
                  ) : null}
                </div>

                {status === 'error' || status === 'rate_limited' ? (
                  <p role="alert" className="text-ih-danger-ink text-[12.5px] leading-[1.5]">
                    {status === 'rate_limited'
                      ? 'Too many requests from this network. Please try again in an hour.'
                      : 'That didn’t go through. Please try again.'}
                  </p>
                ) : null}

                <button
                  type="submit"
                  disabled={busy}
                  aria-busy={busy || undefined}
                  className={buttonVariants({ kind: 'primary', size: 'lg', block: true })}
                >
                  {busy ? 'Sending…' : submitLabel}
                </button>
                <p className="text-ih-muted -mt-1 text-center text-[12px] leading-[1.5]">
                  {copy.privacy}
                </p>
              </form>
            )}
          </Dialog.Content>
        </Dialog.Overlay>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
