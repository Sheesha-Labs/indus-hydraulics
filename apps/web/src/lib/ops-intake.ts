import 'server-only'

import { unstable_cache } from 'next/cache'
import { after } from 'next/server'
import { db, type Prisma } from '@indus/db'
import {
  INTAKE_EVENT_NAME,
  WebsiteSubmissionV1,
  toOutboxRow,
  type WebsiteSubmissionInput,
} from '@indus/intake'
import { inngest } from '../inngest/client'

/**
 * The website's half of the Indus Operations intake (S19, C25, ADR-23).
 *
 * Every enquiry form and the call-back popup keep writing their own rows exactly as before. When
 * `store_settings."intakeRoute"` is not 'admin', they ALSO write one `ops_intake_event` row in the same
 * transaction (so a submission can never reach the website tables and miss Operations), then nudge Operations
 * with an Inngest event after the response has gone. The nudge is only the fast path: Operations sweeps
 * unconsumed rows every two minutes, so a failed send loses nothing and never fails the visitor's request.
 *
 *   admin  the website alone (today): nothing new is written
 *   both   the dark run: Operations records everything; the website's email still acknowledges the visitor
 *   ops    after the S21 cutover: Operations acknowledges, so the website's email drops the visitor from CC
 */
export type IntakeRoute = 'admin' | 'both' | 'ops'

const ROUTES: readonly IntakeRoute[] = ['admin', 'both', 'ops']

/** Cached for a minute with NO tag, so flipping the route never purges anything and cache-tags.test is unaffected. */
const cachedRoute = unstable_cache(
  async (): Promise<IntakeRoute> => {
    const row = await db.storeSettings.findFirst({ select: { intakeRoute: true } })
    const route = row?.intakeRoute as IntakeRoute | undefined
    return route && ROUTES.includes(route) ? route : 'admin'
  },
  ['ops-intake-route'],
  { revalidate: 60 }
)

/** The route; any failure to read it means 'admin', the behaviour the website has always had. */
export async function getIntakeRoute(): Promise<IntakeRoute> {
  try {
    return await cachedRoute()
  } catch (err) {
    console.error('[ops-intake] could not read the intake route; using admin', err)
    return 'admin'
  }
}

/**
 * One outbox row, written with the caller's transaction client. Returns its id.
 *
 * A payload the contract refuses is logged and skipped (null), never thrown: a schema mismatch must not roll
 * back the website's own row and cost the visitor their enquiry. It is validated before any statement runs, so
 * skipping it leaves the transaction clean. A database error still throws, which is the point of the shared
 * transaction.
 */
export async function writeIntakeEvent(
  tx: Prisma.TransactionClient,
  payload: WebsiteSubmissionInput
): Promise<string | null> {
  if (!WebsiteSubmissionV1.safeParse(payload).success) {
    console.error(
      '[ops-intake] submission refused by the intake contract; not sent to Operations',
      {
        table: payload.legacy.table,
        id: payload.legacy.id,
      }
    )
    return null
  }
  const row = toOutboxRow(payload)
  const created = await tx.opsIntakeEvent.create({
    data: { ...row, payload: row.payload as unknown as Prisma.InputJsonValue },
    select: { id: true },
  })
  return created.id
}

const SEND_TIMEOUT_MS = 3_000

/** The fast path to Operations. Never throws; gives up after three seconds (the sweep is the safety net). */
export async function fireIntakeEvent(id: string): Promise<boolean> {
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    await Promise.race([
      inngest.send({ id: `intake:${id}`, name: INTAKE_EVENT_NAME, data: { id } }),
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error('timed out')), SEND_TIMEOUT_MS)
      }),
    ])
    return true
  } catch (err) {
    console.error(
      '[ops-intake] the intake event was not sent; the Operations sweep will pick it up',
      err
    )
    return false
  } finally {
    if (timer) clearTimeout(timer)
  }
}

/** After the response has gone (`after()`), or at once outside a request (scripts, tests). */
export function fireAfterResponse(id: string | null): void {
  if (!id) return
  try {
    after(() => fireIntakeEvent(id))
  } catch {
    void fireIntakeEvent(id)
  }
}

/** The visitor stays in CC of the website's email except once Operations acknowledges (route 'ops'). */
export function dropsVisitorCc(route: IntakeRoute): boolean {
  return route === 'ops'
}

const E164 = /^\+[1-9]\d{6,14}$/

/** A typed phone becomes E.164 only when it already is one once spaces and punctuation are gone. */
export function phoneAsE164(raw: string | null | undefined): string | undefined {
  const digits = (raw ?? '').replace(/[\s().-]/g, '')
  const plus = digits.startsWith('00') ? `+${digits.slice(2)}` : digits
  return E164.test(plus) ? plus : undefined
}

export interface RfqSubmissionInput {
  form: 'contact' | 'markets' | 'manufacturing' | 'quality_control' | 'industries'
  name: string
  company?: string | null
  email: string
  phone?: string | null
  country?: string | null
  message?: string | null
  attachments?: readonly {
    bucket: string
    path: string
    label: string
    size: number
    contentType: string
  }[]
  pageUrl?: string | null
  market?: string | null
  rfq: { id: string; code: string }
}

/** The submission an enquiry form sends Operations: what the form already has, nothing more. */
export function buildRfqSubmission(i: RfqSubmissionInput): WebsiteSubmissionInput {
  const phone = phoneAsE164(i.phone)
  return {
    v: 1,
    kind: 'website_rfq',
    form: i.form,
    contact: {
      name: i.name.slice(0, 200),
      email: i.email,
      ...(i.company ? { company: i.company.slice(0, 200) } : {}),
      ...(phone ? { phoneE164: phone } : {}),
      ...(i.country ? { country: i.country.slice(0, 80) } : {}),
    },
    lines: [],
    ...(i.message ? { message: i.message.slice(0, 8_000) } : {}),
    page: {
      ...(i.pageUrl ? { url: i.pageUrl } : {}),
      ...(i.market ? { market: i.market } : {}),
    },
    campaign: {},
    attachments: (i.attachments ?? []).slice(0, 6).map((a) => ({
      bucket: a.bucket,
      path: a.path,
      filename: a.label.slice(0, 200) || 'attachment',
      size: a.size,
      mime: a.contentType,
    })),
    legacy: { table: 'rfqs', id: i.rfq.id, code: i.rfq.code },
  }
}

export interface CallbackSubmissionInput {
  id: string
  name: string
  email: string
  phoneE164: string
  phoneCountry: string
  category: string | null
  description: string | null
  surface: string
  trigger: string
  deskOpen: boolean
  pageUrl: string | null
  pageTitle: string | null
  referrer: string | null
  market: string | null
  utm: {
    source: string | null
    medium: string | null
    campaign: string | null
    term: string | null
    content: string | null
  }
  ipHash: string | null
  requestedAt: Date
}

/** The submission the call-back popup sends Operations. */
export function buildCallbackSubmission(c: CallbackSubmissionInput): WebsiteSubmissionInput {
  const opt = <T extends string>(v: T | null) => (v ? v : undefined)
  return {
    v: 1,
    kind: 'callback',
    form: 'callback',
    contact: {
      name: c.name.slice(0, 200),
      email: c.email,
      phoneE164: c.phoneE164,
      phoneCountry: c.phoneCountry,
    },
    lines: [],
    callback: {
      ...(c.category ? { category: c.category } : {}),
      ...(c.description ? { description: c.description } : {}),
      surface: c.surface,
      trigger: c.trigger,
      deskOpen: c.deskOpen,
      requestedAt: c.requestedAt.toISOString(),
    },
    page: {
      ...(c.pageUrl ? { url: c.pageUrl } : {}),
      ...(c.pageTitle ? { title: c.pageTitle } : {}),
      ...(c.referrer ? { referrer: c.referrer } : {}),
      ...(c.market ? { market: c.market } : {}),
    },
    campaign: Object.fromEntries(
      Object.entries(c.utm)
        .map(([k, v]) => [k, opt(v)])
        .filter(([, v]) => v !== undefined)
    ),
    attachments: [],
    legacy: { table: 'callback_leads', id: c.id },
    ...(c.ipHash ? { ipHash: c.ipHash } : {}),
  }
}
