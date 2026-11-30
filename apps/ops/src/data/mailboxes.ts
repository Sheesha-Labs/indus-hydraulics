import 'server-only'
import { opsDb } from '@indus/ops-db'
import type {
  ConnectedMailboxView,
  ConnectOutcome,
  ConnectRole,
} from '../components/mailboxes/ConnectMailboxModal'
import { can, type OpsUser } from '../lib/access'
import { env } from '../lib/env'
import {
  backfillView,
  labelKeysFor,
  sendSub,
  sinceText,
  statusLine,
  type BackfillView,
  type MailboxRoleValue,
  type MailboxStatusWord,
} from '../lib/mailbox-card-copy'
import { grantedCapabilities } from '../server/gmail/oauth'
import { signatureLines } from '../server/gmail/send-as'
import { sentInCapDay } from '../server/mail-send/slot'
import { getSetting } from '../server/settings/get'

/** Page reads for the mailbox screens (boards 80, 85, 86). */

export type ConnectContext = {
  domain: string
  dataLocation: string
  ownerName: string
  allowedRoles: ConnectRole[]
}

export async function getConnectContext(user: OpsUser): Promise<ConnectContext> {
  const [consent, owner] = await Promise.all([
    getSetting('mailbox.consent'),
    opsDb.user.findFirst({ where: { role: 'owner', status: 'active' }, select: { name: true } }),
  ])
  const allowedRoles: ConnectRole[] =
    user.role === 'owner'
      ? ['client', 'supplier', 'read_only', 'personal']
      : can(user, 'send_supplier_mail')
        ? ['supplier']
        : []
  return {
    domain: env().GOOGLE_WORKSPACE_DOMAIN.toLowerCase(),
    dataLocation: consent.dataLocation,
    ownerName: owner?.name ?? 'the Owner',
    allowedRoles,
  }
}

export async function getConnectedMailbox(id: string): Promise<ConnectedMailboxView | null> {
  const m = await opsDb.mailbox.findUnique({
    where: { id },
    select: {
      id: true,
      address: true,
      role: true,
      grantedEmail: true,
      canSend: true,
      signatureHtml: true,
      sendAsAliases: true,
    },
  })
  if (!m) return null
  return {
    id: m.id,
    address: m.address,
    role: m.role,
    grantedEmail: m.grantedEmail,
    canSend: m.canSend,
    signatureLines: signatureLines(m.signatureHtml),
    aliases: m.sendAsAliases,
  }
}

const OUTCOMES: readonly ConnectOutcome[] = [
  'connected',
  'drafts_only',
  'wrong_account',
  'blocked_by_admin',
  'denied',
  'expired',
  'not_configured',
  'error',
]
const ROLES: readonly ConnectRole[] = ['client', 'supplier', 'read_only', 'personal']

export type ConnectReturn = {
  step: 4
  role?: ConnectRole
  outcome: ConnectOutcome
  mailbox: ConnectedMailboxView | null
}

/** The callback's redirect query (`?connect=<role>&step=4&outcome=…&mailbox=…`), validated, or null. */
export async function readConnectReturn(
  q: Record<string, string | string[] | undefined>
): Promise<ConnectReturn | null> {
  const one = (k: string) => (typeof q[k] === 'string' ? (q[k] as string) : undefined)
  const outcome = one('outcome') as ConnectOutcome | undefined
  if (!outcome || !OUTCOMES.includes(outcome)) return null
  const role = one('connect') as ConnectRole | undefined
  const id = one('mailbox')
  const mailbox = id && /^[0-9a-f-]{36}$/i.test(id) ? await getConnectedMailbox(id) : null
  return { step: 4, outcome, mailbox, ...(role && ROLES.includes(role) ? { role } : {}) }
}

/** Board 80: the Client and Supplier mailbox cards of setup step 2. */
export type SetupMailboxCard = {
  role: 'client' | 'supplier'
  address: string
  connected: boolean
  canSend: boolean
  ownerName: string | null
  ownerInitials: string | null
  signatureLines: string[]
}

export async function getSetupMailboxCards(domain: string): Promise<SetupMailboxCard[]> {
  const rows = await opsDb.mailbox.findMany({
    where: { role: { in: ['client', 'supplier'] } },
    select: {
      role: true,
      address: true,
      status: true,
      canSend: true,
      signatureHtml: true,
      owner: { select: { name: true, initials: true } },
    },
    orderBy: { createdAt: 'asc' },
  })
  const cards: SetupMailboxCard[] = []
  for (const role of ['client', 'supplier'] as const) {
    const row = rows.find((r) => r.role === role)
    const connected = !!row && !['disconnected', 'token_expired', 'revoked'].includes(row.status)
    cards.push({
      role,
      address: row?.address ?? `${role === 'client' ? 'sales' : 'purchase'}@${domain}`,
      connected,
      canSend: !!row?.canSend,
      ownerName: row?.owner?.name ?? null,
      ownerInitials: row?.owner?.initials ?? null,
      signatureLines: signatureLines(row?.signatureHtml),
    })
  }
  return cards
}

// ── Board 85 · Settings › Mailboxes ──────────────────────────────────────────────────────────

export type MailboxCardView = {
  id: string
  address: string
  displayName: string
  ownerInitials: string | null
  ownerName: string | null
  role: MailboxRoleValue
  status: string
  statusWord: MailboxStatusWord
  statusText: string
  messagesToday: number
  sinceLastMessage: string | null
  pushLive: boolean
  backfill: BackfillView | null
  sentToday: number
  dailySendCap: number
  permissions: { read: boolean; drafts: boolean; send: boolean; labels: boolean }
  /** What the granted scopes allow (a toggle beyond them is locked). */
  allowed: { read: boolean; drafts: boolean; send: boolean; labels: boolean }
  sendSub: string
  /** Archive is shown and always off: "Off: mail stays in your inbox". */
  archiveSub: string
  labels: string[]
  sample: { label: string; from: string; subject: string } | null
  signatureLines: string[]
  paused: boolean
  broken: boolean
}

export type MailboxesPage = {
  cards: MailboxCardView[]
  canManage: boolean
  testAddresses: string[]
}

/** Midnight GST today as a UTC instant ("messages read today"). */
function startOfGstDay(now: Date): Date {
  const gst = new Date(now.getTime() + 4 * 3_600_000)
  return new Date(Date.UTC(gst.getUTCFullYear(), gst.getUTCMonth(), gst.getUTCDate()) - 4 * 3_600_000)
}

/**
 * Two queries (acceptance check): every mailbox with its sync state, owner, Indus labels and latest labelled
 * message in one findMany, and one grouped count of today's messages. Settings come from the settings cache.
 */
export async function getMailboxesPage(user: OpsUser, now = new Date()): Promise<MailboxesPage> {
  const [rows, today] = await Promise.all([
    opsDb.mailbox.findMany({
      orderBy: [{ role: 'asc' }, { createdAt: 'asc' }],
      include: {
        syncState: true,
        owner: { select: { id: true, name: true, initials: true } },
        labels: { where: { name: { startsWith: 'Indus/' } }, select: { name: true, gmailLabelId: true } },
        messages: {
          where: { direction: 'inbound', gmailLabelIds: { isEmpty: false } },
          orderBy: { sentAt: 'desc' },
          take: 1,
          select: { fromName: true, fromAddress: true, subject: true, gmailLabelIds: true },
        },
      },
    }),
    opsDb.mailMessage.groupBy({
      by: ['mailboxId'],
      where: { receivedAt: { gte: startOfGstDay(now) } },
      _count: { _all: true },
    }),
  ])
  const [names, timing, tests] = await Promise.all([
    getSetting('mail.label_names'),
    getSetting('send.timing'),
    getSetting('mail.test_allowlist'),
  ])
  const counts = new Map(today.map((t) => [t.mailboxId, t._count._all]))
  // The Cc on supplier mail is the live client mailbox (as the send envelope uses), not a disconnected one.
  const clientAddress =
    (rows.find((r) => r.role === 'client' && r.status === 'live') ?? rows.find((r) => r.role === 'client'))
      ?.address ?? null

  const cards = rows.map((r): MailboxCardView => {
    const role = r.role as MailboxRoleValue
    const sync = r.syncState
    const status = statusLine({
      status: r.status,
      lastMessageAt: sync?.lastMessageAt ?? null,
      lastSyncAt: sync?.lastSuccessfulSyncAt ?? null,
      pausedAt: r.pausedAt,
      pausedByInitials:
        r.pausedById === user.id ? user.initials : r.pausedById === r.owner?.id ? (r.owner?.initials ?? null) : null,
      capReset: timing.capReset,
      now,
    })
    const scopes = grantedCapabilities(r.scopes.join(' '))
    const byId = new Map(r.labels.map((l) => [l.gmailLabelId, l.name]))
    const latest = r.messages[0]
    const sampleLabel = latest?.gmailLabelIds.map((id) => byId.get(id)).find(Boolean)
    return {
      id: r.id,
      address: r.address,
      displayName: r.displayName,
      ownerInitials: r.owner?.initials ?? null,
      ownerName: r.owner?.name ?? null,
      role,
      status: r.status,
      statusWord: status.word,
      statusText: status.text,
      messagesToday: counts.get(r.id) ?? 0,
      sinceLastMessage: sinceText(sync?.lastMessageAt ?? null, now),
      pushLive: !!sync?.watchExpiresAt && sync.watchExpiresAt > now,
      backfill: backfillView({
        months: r.backfillMonths,
        total: r.backfillTotal,
        state: (sync?.backfillState as Parameters<typeof backfillView>[0]['state']) ?? null,
      }),
      sentToday: sentInCapDay(sync ?? null, now, timing.capReset),
      dailySendCap: r.dailySendCap,
      permissions: { read: r.canRead, drafts: r.canDraft, send: r.canSend, labels: r.canLabel },
      allowed: {
        read: scopes.canRead,
        drafts: scopes.canDraft,
        send: scopes.canSend && (role === 'client' || role === 'supplier'),
        labels: scopes.canLabel,
      },
      sendSub: sendSub(role, role === 'supplier' ? clientAddress : null),
      archiveSub: r.owner?.id === user.id ? 'Off: mail stays in your inbox' : 'Off: mail stays in the inbox',
      labels: labelKeysFor(role).map((k) => names[k]),
      sample:
        latest && sampleLabel
          ? {
              label: sampleLabel,
              from: latest.fromName?.trim() || latest.fromAddress,
              subject: latest.subject ?? '(no subject)',
            }
          : null,
      signatureLines: signatureLines(r.signatureHtml),
      paused: r.status === 'paused',
      broken: ['disconnected', 'token_expired', 'revoked'].includes(r.status),
    }
  })
  return {
    cards,
    canManage: user.role === 'owner',
    testAddresses: user.role === 'owner' ? tests.addresses : [],
  }
}
