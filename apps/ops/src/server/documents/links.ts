import 'server-only'
import { createHmac, randomBytes } from 'node:crypto'
import {
  linkState,
  prefixForKind,
  signDocToken,
  verifyDocToken,
  type DocMac,
  type LinkPrefix,
  type LinkState,
  type ShareKind,
} from '@indus/ops-core'
import { opsDb, type $Enums, type Prisma } from '@indus/ops-db'
import { sha256Hex } from '../../lib/crypto'
import { env } from '../../lib/env'
import { SafeError } from '../../lib/safe-message'
import { TX_OPTIONS } from '../../lib/tx-options'
import { writeTracked } from '../assistant/write-tracked'
import { getSetting } from '../settings/get'

/**
 * Client document links (S18-T01, ADR-16, C20, C27). One `ops.share_link` row per link; the URL carries a token
 * that names the row's `lid` and is signed with OPS_DOC_TOKEN_SECRET. The signature proves Ops minted the link,
 * the row decides whether it still opens: regenerate, withdraw, replace and a changed expiry take effect on the
 * very next request. A token is never stored: `tokenHash` is sha256(lid), and "Copy link" re-signs the row.
 *
 *   createShareLink   a new active link for one document (or an order's status page), expiring after `links`
 *   regenerateLink    the old row → regenerated (its URL shows "This link has expired"); a new row and URL
 *   withdrawLink      → withdrawn with who, when and why ("No longer available")
 *   markReplaced      every active link of a document → replaced by its revision (R2)
 *   setLinkExpiry     a new expiry (30 · 60 · 90 days from now)
 *   resolveToken      the state a client sees for a token under a path prefix; nothing about a bad token leaks
 *   linkUrl           the URL of a row, re-signed with the current secret
 */
export type LinkActor = { kind: 'user'; id: string } | { kind: 'system' }

const mac: DocMac = (secret, message) =>
  new Uint8Array(createHmac('sha256', secret).update(message).digest())

function secrets(): { current: string; previous: string | null } | null {
  const e = env()
  if (!e.OPS_DOC_TOKEN_SECRET) return null
  return { current: e.OPS_DOC_TOKEN_SECRET, previous: e.OPS_DOC_TOKEN_SECRET_PREVIOUS ?? null }
}

/** Client links can be made: the signing secret is set (S18). Without it nothing offers or makes a link. */
export function linksEnabled(): boolean {
  return secrets() !== null
}

export const newLid = (): string => randomBytes(16).toString('base64url')
export const tokenHashOf = (lid: string): string => sha256Hex(`ops-doc-lid:${lid}`)

const DAY_MS = 86_400_000

/**
 * The origin client links are written with. Production writes the D14 host from `links.public_host`; every other
 * environment writes its own base URL, so a local or preview email never points at production.
 */
export async function publicOrigin(): Promise<string> {
  const e = env()
  if (e.APP_ENV !== 'production' && e.NEXT_PUBLIC_OPS_BASE_URL)
    return new URL(e.NEXT_PUBLIC_OPS_BASE_URL).origin
  const { host } = await getSetting('links.public_host')
  return `${/^localhost(:\d+)?$/.test(host) ? 'http' : 'https'}://${host}`
}

export function signLink(row: { lid: string; expiresAt: Date }): string {
  const s = secrets()
  if (!s) throw new SafeError('Client links are not set up yet (OPS_DOC_TOKEN_SECRET).')
  return signDocToken(
    { lid: row.lid, exp: Math.max(1, Math.floor(row.expiresAt.getTime() / 1000)) },
    s.current,
    mac
  )
}

export async function linkUrl(row: {
  lid: string
  expiresAt: Date
  pathPrefix: string
}): Promise<string> {
  return `${await publicOrigin()}${row.pathPrefix}/${signLink(row)}`
}

function documentKindOf(kind: ShareKind): $Enums.DocumentKind | null {
  return kind === 'order_status' ? null : kind
}

export interface CreateLinkInput {
  kind: ShareKind
  documentId?: string | null
  orderId?: string | null
  /** Inside a caller's transaction this is required: read `links` before the transaction (pool of one). */
  expiresInDays?: number
  by: LinkActor
  enquiryId?: string | null
  now?: Date
}

/** The default expiry in days (`links`). Read it before any transaction: the pool holds one connection. */
export async function linkExpiryDays(): Promise<number> {
  return (await getSetting('links')).expiryDays
}

/** Inside the caller's transaction (T07 creates the quotation's link in the approving Tx1). */
export async function createShareLinkTx(
  tx: Prisma.TransactionClient,
  i: CreateLinkInput & { expiresInDays: number }
): Promise<{ id: string; lid: string; expiresAt: Date; pathPrefix: LinkPrefix }> {
  if (!!i.documentId === !!i.orderId) throw new Error('a link opens one document or one order')
  if (i.kind === 'order_status' ? !i.orderId : !i.documentId)
    throw new Error('order_status links an order; every other kind links a document')
  const now = i.now ?? new Date()
  const days = i.expiresInDays
  const lid = newLid()
  const pathPrefix = prefixForKind(i.kind)
  const row = await writeTracked(
    tx,
    {
      actor: i.by,
      enquiryId: i.enquiryId ?? null,
      subjectType: i.documentId ? 'document' : 'order',
      subjectId: (i.documentId ?? i.orderId)!,
      changes: [{ field: 'share_link', before: null, after: 'active', kind: 'link' }],
      note: `Shared online · link expires in ${days} days`,
    },
    (t) =>
      t.shareLink.create({
        data: {
          lid,
          tokenHash: tokenHashOf(lid),
          status: 'active',
          documentKind: documentKindOf(i.kind),
          pathPrefix,
          documentId: i.documentId ?? null,
          orderId: i.orderId ?? null,
          expiresAt: new Date(now.getTime() + days * DAY_MS),
          createdById: i.by.kind === 'user' ? i.by.id : null,
        },
        select: { id: true, lid: true, expiresAt: true },
      })
  )
  if (i.documentId)
    await tx.document.update({ where: { id: i.documentId }, data: { shareOnline: true } })
  return { ...row, pathPrefix }
}

export async function createShareLink(
  i: CreateLinkInput
): Promise<{ id: string; url: string; expiresAt: Date }> {
  const days = i.expiresInDays ?? (await linkExpiryDays())
  const row = await opsDb.$transaction(
    (tx) => createShareLinkTx(tx, { ...i, expiresInDays: days }),
    TX_OPTIONS
  )
  return { id: row.id, url: await linkUrl(row), expiresAt: row.expiresAt }
}

const LINK_SELECT = {
  id: true,
  lid: true,
  status: true,
  documentId: true,
  orderId: true,
  documentKind: true,
  pathPrefix: true,
  expiresAt: true,
} as const

/** The old URL stops at once ("This link has expired"); the new row starts a fresh expiry. */
export async function regenerateLink(
  linkId: string,
  by: LinkActor,
  now = new Date()
): Promise<{ id: string; url: string; expiresAt: Date }> {
  const expiryDays = await linkExpiryDays()
  const created = await opsDb.$transaction(async (tx) => {
    const old = await tx.shareLink.findUniqueOrThrow({ where: { id: linkId }, select: LINK_SELECT })
    if (old.status !== 'active') throw new SafeError('Only a live link can be regenerated.')
    const lid = newLid()
    return writeTracked(
      tx,
      {
        actor: by,
        subjectType: old.documentId ? 'document' : 'order',
        subjectId: (old.documentId ?? old.orderId)!,
        changes: [{ field: 'share_link', before: 'active', after: 'regenerated', kind: 'link' }],
        note: 'Link regenerated · the old link now shows “This link has expired”',
      },
      async (t) => {
        const moved = await t.shareLink.updateMany({
          where: { id: old.id, status: 'active' },
          data: { status: 'regenerated' },
        })
        if (moved.count !== 1) throw new SafeError('The link changed; reload and try again.')
        return t.shareLink.create({
          data: {
            lid,
            tokenHash: tokenHashOf(lid),
            status: 'active',
            documentKind: old.documentKind,
            pathPrefix: old.pathPrefix,
            documentId: old.documentId,
            orderId: old.orderId,
            regeneratedFromId: old.id,
            expiresAt: new Date(now.getTime() + expiryDays * DAY_MS),
            createdById: by.kind === 'user' ? by.id : null,
          },
          select: { id: true, lid: true, expiresAt: true, pathPrefix: true },
        })
      }
    )
  }, TX_OPTIONS)
  return { id: created.id, url: await linkUrl(created), expiresAt: created.expiresAt }
}

export async function withdrawLinkTx(
  tx: Prisma.TransactionClient,
  linkId: string,
  reason: string,
  by: LinkActor,
  now = new Date()
): Promise<boolean> {
  const row = await tx.shareLink.findUniqueOrThrow({
    where: { id: linkId },
    select: { id: true, status: true, documentId: true, orderId: true },
  })
  if (row.status === 'withdrawn') return false
  await writeTracked(
    tx,
    {
      actor: by,
      subjectType: row.documentId ? 'document' : 'order',
      subjectId: (row.documentId ?? row.orderId)!,
      changes: [{ field: 'share_link', before: row.status, after: 'withdrawn', kind: 'link' }],
      note: `Link withdrawn · ${reason}`,
    },
    (t) =>
      t.shareLink.update({
        where: { id: row.id },
        data: {
          status: 'withdrawn',
          withdrawnAt: now,
          withdrawnById: by.kind === 'user' ? by.id : null,
          withdrawnReason: reason.trim().slice(0, 300) || 'withdrawn',
          revokedAt: now,
        },
      })
  )
  return true
}

export async function withdrawLink(
  linkId: string,
  reason: string,
  by: LinkActor,
  now = new Date()
): Promise<boolean> {
  return opsDb.$transaction((tx) => withdrawLinkTx(tx, linkId, reason, by, now), TX_OPTIONS)
}

/** Every active (or expired-but-active) link of the old document → replaced by the revision. */
export async function markReplaced(
  tx: Prisma.TransactionClient,
  oldDocumentId: string,
  newDocumentId: string,
  by: LinkActor
): Promise<number> {
  const links = await tx.shareLink.findMany({
    where: { documentId: oldDocumentId, status: 'active' },
    select: { id: true },
  })
  if (!links.length) return 0
  await writeTracked(
    tx,
    {
      actor: by,
      subjectType: 'document',
      subjectId: oldDocumentId,
      changes: [{ field: 'share_link', before: 'active', after: 'replaced', kind: 'link' }],
      note: `Replaced by a revision · ${links.length} link${links.length === 1 ? '' : 's'}`,
    },
    (t) =>
      t.shareLink.updateMany({
        where: { id: { in: links.map((l) => l.id) }, status: 'active' },
        data: { status: 'replaced', replacedByDocumentId: newDocumentId },
      })
  )
  return links.length
}

export async function setLinkExpiry(
  linkId: string,
  days: number,
  by: LinkActor,
  now = new Date()
): Promise<Date> {
  if (![30, 60, 90].includes(days)) throw new SafeError('Choose 30, 60 or 90 days.')
  return opsDb.$transaction(async (tx) => {
    const row = await tx.shareLink.findUniqueOrThrow({
      where: { id: linkId },
      select: { id: true, status: true, expiresAt: true, documentId: true, orderId: true },
    })
    if (row.status !== 'active') throw new SafeError('Only a live link has an expiry to change.')
    const expiresAt = new Date(now.getTime() + days * DAY_MS)
    await writeTracked(
      tx,
      {
        actor: by,
        subjectType: row.documentId ? 'document' : 'order',
        subjectId: (row.documentId ?? row.orderId)!,
        changes: [
          {
            field: 'share_link.expiresAt',
            before: row.expiresAt.toISOString(),
            after: expiresAt.toISOString(),
            kind: 'link',
          },
        ],
        note: `Link expiry · ${days} days`,
      },
      (t) => t.shareLink.update({ where: { id: row.id }, data: { expiresAt } })
    )
    return expiresAt
  }, TX_OPTIONS)
}

// ── Resolving a token (client pages) ─────────────────────────────────────────────────────────

export interface ResolvedLink {
  id: string
  lid: string
  status: $Enums.ShareLinkStatus
  pathPrefix: string
  documentKind: $Enums.DocumentKind | null
  documentId: string | null
  orderId: string | null
  expiresAt: Date
  replacedByDocumentId: string | null
  openCount: number
}

export interface ResolvedDocument {
  id: string
  kind: $Enums.DocumentKind
  number: string | null
  revision: number
  subjectType: $Enums.RecordType | null
  subjectId: string | null
  enquiryId: string | null
  orderId: string | null
  companyId: string | null
  status: $Enums.DocumentStatus
}

export interface ResolvedVersion {
  id: string
  version: number
  fileId: string | null
  dataSnapshot: unknown
}

export type Resolved =
  | { state: 'invalid' }
  | {
      state: LinkState
      link: ResolvedLink
      document: ResolvedDocument | null
      version: ResolvedVersion | null
    }

/**
 * One indexed read (the row by lid, with its document and the document's current version). A bad signature,
 * an unknown lid, a token opened under another prefix or a missing secret is 'invalid': the page says only
 * "This link is not valid".
 */
export async function resolveToken(
  token: string,
  expectedPrefix: LinkPrefix,
  now = new Date()
): Promise<Resolved> {
  const s = secrets()
  if (!s) return { state: 'invalid' }
  const check = verifyDocToken(token, s, now.getTime(), mac)
  if (!check.ok && check.reason !== 'expired') return { state: 'invalid' }
  const row = await opsDb.shareLink.findUnique({
    where: { lid: check.lid },
    select: {
      id: true,
      lid: true,
      status: true,
      pathPrefix: true,
      documentKind: true,
      documentId: true,
      orderId: true,
      expiresAt: true,
      replacedByDocumentId: true,
      openCount: true,
      document: {
        select: {
          id: true,
          kind: true,
          number: true,
          revision: true,
          subjectType: true,
          subjectId: true,
          enquiryId: true,
          orderId: true,
          companyId: true,
          status: true,
          currentVersion: true,
          versions: {
            orderBy: { version: 'desc' },
            take: 1,
            select: { id: true, version: true, fileId: true, dataSnapshot: true },
          },
        },
      },
    },
  })
  if (!row || row.pathPrefix !== expectedPrefix) return { state: 'invalid' }
  const { document, ...link } = row
  const version = document?.versions[0] ?? null
  // A voided document (an undone quotation) is never served; its link reads as withdrawn.
  const voided = document?.status === 'void' || document?.status === 'cancelled'
  // Approved in this moment and not yet rendered (S18-T07: the row is made in the approving transaction).
  const state = voided
    ? 'withdrawn'
    : document?.status === 'draft'
      ? row.expiresAt.getTime() <= now.getTime() || row.status !== 'active'
        ? linkState({ status: row.status, expiresAt: row.expiresAt, fileReady: false }, now)
        : 'generating'
      : linkState(
          {
            status: row.status,
            expiresAt: row.expiresAt,
            fileReady: row.orderId ? true : !!version?.fileId,
          },
          now
        )
  return {
    state,
    link,
    document: document
      ? {
          id: document.id,
          kind: document.kind,
          number: document.number,
          revision: document.revision,
          subjectType: document.subjectType,
          subjectId: document.subjectId,
          enquiryId: document.enquiryId,
          orderId: document.orderId,
          companyId: document.companyId,
          status: document.status,
        }
      : null,
    version,
  }
}

/** The active link of a document, if it has one (console reads, the R2 banner). */
export async function activeLinkOf(documentId: string) {
  return opsDb.shareLink.findFirst({
    where: { documentId, status: 'active' },
    orderBy: { createdAt: 'desc' },
    select: { id: true, lid: true, expiresAt: true, pathPrefix: true },
  })
}
