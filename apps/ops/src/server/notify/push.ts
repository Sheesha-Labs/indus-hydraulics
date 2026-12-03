import 'server-only'
import { opsDb } from '@indus/ops-db'
import webpush from 'web-push'
import { additionalData, open, seal, sha256Hex } from '../../lib/crypto'
import { env } from '../../lib/env'

/**
 * Web Push (S30-T02, C43: no native app). A browser subscribes through the service worker `/sw.js`; its endpoint
 * is stored with the two keys sealed (AES-GCM, OPS_TOKEN_KEYS, bound to the endpoint). `sendPush` sends one
 * payload — a title, a body and a console path, never an amount, a bank detail or a secret — and retires a
 * subscription the push service says is gone (404, 410).
 *
 * Without the VAPID keys nobody can subscribe and the dispatcher emails urgent alerts instead.
 */
export function pushConfigured(): boolean {
  const e = env()
  return Boolean(e.VAPID_PUBLIC_KEY && e.VAPID_PRIVATE_KEY && e.VAPID_SUBJECT)
}

/** The public key the browser subscribes with (not a secret; read through a read action, not NEXT_PUBLIC). */
export function vapidPublicKey(): string | null {
  return pushConfigured() ? env().VAPID_PUBLIC_KEY! : null
}

const keysAad = (endpoint: string) => additionalData('push_subscription.keys', sha256Hex(endpoint))

export interface BrowserSubscription {
  endpoint: string
  keys: { p256dh: string; auth: string }
}

/** Store (or refresh) this browser's subscription for the person and the session that made it. */
export async function saveSubscription(input: {
  userId: string
  sessionId: string | null
  subscription: BrowserSubscription
  label: string
  userAgent: string | null
}): Promise<{ id: string }> {
  const { endpoint, keys } = input.subscription
  const aad = keysAad(endpoint)
  const data = {
    userId: input.userId,
    sessionId: input.sessionId,
    p256dh: seal(keys.p256dh, aad),
    auth: seal(keys.auth, aad),
    label: input.label,
    userAgent: input.userAgent,
    revokedAt: null,
    failedCount: 0,
    failedAt: null,
  }
  return opsDb.pushSubscription.upsert({
    where: { endpoint },
    create: { endpoint, ...data },
    update: data,
    select: { id: true },
  })
}

/** "Turn off" on a device: the person's own subscription only. */
export async function revokeSubscription(userId: string, id: string): Promise<boolean> {
  const { count } = await opsDb.pushSubscription.updateMany({
    where: { id, userId, revokedAt: null },
    data: { revokedAt: new Date() },
  })
  return count === 1
}

export interface PushPayload {
  title: string
  body: string
  /** A console path ("/review?card=…"); anything else is replaced by /today. */
  url: string
  /** Collapses repeats of the same thing on the phone. */
  tag: string
}

const CURRENCY =
  /\b(?:AED|USD|EUR|GBP|SAR|QAR|OMR|KWD|BHD|INR|CNY|JPY)\s?[\d.,]+|[\d.,]+\s?(?:AED|USD|EUR|GBP|SAR|QAR|OMR|KWD|BHD|INR|CNY|JPY)\b/i
const IBAN = /\b[A-Z]{2}\d{2}(?:\s?[A-Z0-9]{4}){3,7}(?:\s?[A-Z0-9]{1,3})?\b/
/** Any run of nine or more digits (an account, card or IBAN body). */
const LONG_NUMBER = /\d(?:[\s-]?\d){8,}/
const GENERIC_BODY = 'Open Indus Operations for the details.'

/**
 * What may leave for a phone's lock screen: no money amounts and no account numbers in the title or body
 * (they are replaced with a generic line), and only a console-relative path.
 */
export function safePushPayload(p: PushPayload): PushPayload {
  const leaks = (s: string) => CURRENCY.test(s) || IBAN.test(s) || LONG_NUMBER.test(s)
  return {
    title: leaks(p.title) ? 'Indus Operations' : p.title.slice(0, 120),
    body: leaks(p.body) ? GENERIC_BODY : p.body.slice(0, 240),
    url: p.url.startsWith('/') && !p.url.startsWith('//') ? p.url : '/today',
    tag: p.tag.slice(0, 120),
  }
}

type Sender = (
  sub: { endpoint: string; keys: { p256dh: string; auth: string } },
  payload: string,
  options: webpush.RequestOptions
) => Promise<{ statusCode: number }>

const defaultSender: Sender = (sub, payload, options) =>
  webpush.sendNotification(sub, payload, options)

export type PushOutcome = 'sent' | 'gone' | 'failed' | 'not_configured'

/** Send one payload to one stored subscription. */
export async function sendPush(
  subscriptionId: string,
  payload: PushPayload,
  options: { urgent?: boolean; send?: Sender } = {}
): Promise<PushOutcome> {
  if (!pushConfigured()) return 'not_configured'
  const row = await opsDb.pushSubscription.findUnique({ where: { id: subscriptionId } })
  if (!row || row.revokedAt) return 'gone'
  const aad = keysAad(row.endpoint)
  const e = env()
  try {
    await (options.send ?? defaultSender)(
      {
        endpoint: row.endpoint,
        keys: {
          p256dh: open(row.p256dh, aad).toString('utf8'),
          auth: open(row.auth, aad).toString('utf8'),
        },
      },
      JSON.stringify(safePushPayload(payload)),
      {
        TTL: 3600,
        urgency: options.urgent ? 'high' : 'normal',
        vapidDetails: {
          subject: e.VAPID_SUBJECT!,
          publicKey: e.VAPID_PUBLIC_KEY!,
          privateKey: e.VAPID_PRIVATE_KEY!,
        },
      }
    )
    await opsDb.pushSubscription.update({
      where: { id: row.id },
      data: { lastUsedAt: new Date(), failedCount: 0 },
    })
    return 'sent'
  } catch (error) {
    const status = (error as { statusCode?: number }).statusCode
    if (status === 404 || status === 410) {
      await opsDb.pushSubscription.update({
        where: { id: row.id },
        data: { revokedAt: new Date() },
      })
      return 'gone'
    }
    await opsDb.pushSubscription.update({
      where: { id: row.id },
      data: { failedCount: { increment: 1 }, failedAt: new Date() },
    })
    return 'failed'
  }
}

/** Every live subscription of these people. */
export function liveSubscriptions(userIds: readonly string[]) {
  return opsDb.pushSubscription.findMany({
    where: { userId: { in: [...userIds] }, revokedAt: null },
    select: { id: true, userId: true },
  })
}
