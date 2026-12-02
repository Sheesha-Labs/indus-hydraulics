import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { opsDb } from '@indus/ops-db'
import { localDatabaseUrl } from '../mail-send/testing/fixture'

/**
 * Client document links on the local database (S18-T01): create, regenerate, withdraw, replace, expiry and
 * resolve each state. The row decides: a regenerated or withdrawn link is refused on the very next resolve.
 */
const DB_URL = localDatabaseUrl()
vi.mock('@sentry/nextjs', () => ({ captureException: () => undefined, withScope: () => undefined }))
vi.mock('next/cache', () => ({
  unstable_cache: (fn: () => unknown) => fn,
  revalidateTag: () => undefined,
}))

const TAG = Date.now().toString(36)

describe.skipIf(!DB_URL)('document links · local database', () => {
  let links: typeof import('./links')
  let ownerId = ''
  const docs: string[] = []

  async function makeDocument(withFile: boolean, n: number): Promise<string> {
    const file = withFile
      ? await opsDb.storedFile.create({
          data: {
            bucket: 'ops-documents',
            path: `quotation/2026/links-${TAG}-${n}.pdf`,
            filename: `links-${TAG}-${n}.pdf`,
            mimeType: 'application/pdf',
            sizeBytes: 10,
            sha256: 'a'.repeat(64),
            source: 'generated',
          },
          select: { id: true },
        })
      : null
    const d = await opsDb.document.create({
      data: {
        kind: 'quotation',
        direction: 'produced',
        number: `INDUS/QLINK${TAG}${n}`,
        status: 'approved',
        subjectType: 'quotation',
        subjectId: randomUUID(),
        currentVersion: 1,
        versions: {
          create: {
            version: 1,
            fileId: file?.id ?? null,
            dataSnapshot: {},
            createdByKind: 'system',
          },
        },
      },
      select: { id: true },
    })
    docs.push(d.id)
    return d.id
  }

  const tokenOf = (url: string) => url.split('/').pop()!
  const owner = () => ({ kind: 'user' as const, id: ownerId })

  beforeAll(async () => {
    process.env.OPS_DOC_TOKEN_SECRET = Buffer.alloc(48, 7).toString('base64')
    process.env.NEXT_PUBLIC_OPS_BASE_URL = 'http://localhost:3150'
    links = await import('./links')
    ownerId = (
      await opsDb.user.findFirstOrThrow({
        where: { role: 'owner', status: 'active' },
        select: { id: true },
      })
    ).id
  })

  afterAll(async () => {
    const ids = (
      await opsDb.shareLink.findMany({ where: { documentId: { in: docs } }, select: { id: true } })
    ).map((l) => l.id)
    await opsDb.shareLink.updateMany({
      where: { regeneratedFromId: { in: ids } },
      data: { regeneratedFromId: null },
    })
    await opsDb.shareLink.deleteMany({ where: { id: { in: ids } } })
    // Documents and versions are never deleted by ops_app (REVOKE DELETE); the test rows stay, as elsewhere.
    await opsDb.$disconnect()
  })

  it('creates an active link whose URL carries only a signed token, and resolves it', async () => {
    const id = await makeDocument(true, 1)
    const out = await links.createShareLink({ kind: 'quotation', documentId: id, by: owner() })
    expect(out.url).toMatch(/^http:\/\/localhost:3150\/q\/[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/)
    expect(out.url).not.toContain('INDUS')
    const row = await opsDb.shareLink.findUniqueOrThrow({ where: { id: out.id } })
    expect(row.tokenHash).toBe(links.tokenHashOf(row.lid))
    expect(row.status).toBe('active')
    const { expiryDays } = (
      await opsDb.settingsEntry.findUniqueOrThrow({ where: { key: 'links' } })
    ).value as { expiryDays: number }
    expect(Math.round((row.expiresAt.getTime() - Date.now()) / 86_400_000)).toBe(expiryDays)
    expect((await opsDb.document.findUniqueOrThrow({ where: { id } })).shareOnline).toBe(true)
    const r = await links.resolveToken(tokenOf(out.url), '/q')
    expect(r.state).toBe('active')
    expect(r.state !== 'invalid' && r.document?.id).toBe(id)
    const ev = await opsDb.activityEvent.findFirst({
      where: { subjectType: 'document', subjectId: id, field: 'share_link' },
    })
    expect(ev?.after).toBe('active')
  })

  it('a token under another prefix, a forged one and an unknown lid are invalid', async () => {
    const id = await makeDocument(true, 2)
    const out = await links.createShareLink({ kind: 'quotation', documentId: id, by: owner() })
    expect((await links.resolveToken(tokenOf(out.url), '/d')).state).toBe('invalid')
    const t = tokenOf(out.url)
    expect((await links.resolveToken(`${t.split('.')[0]}.${'A'.repeat(43)}`, '/q')).state).toBe(
      'invalid'
    )
    expect(
      (
        await links.resolveToken(
          links.signLink({ lid: links.newLid(), expiresAt: new Date(Date.now() + 1e6) }),
          '/q'
        )
      ).state
    ).toBe('invalid')
    expect((await links.resolveToken('nonsense', '/q')).state).toBe('invalid')
  })

  it('generating while the version has no file', async () => {
    const id = await makeDocument(false, 3)
    const out = await links.createShareLink({ kind: 'quotation', documentId: id, by: owner() })
    expect((await links.resolveToken(tokenOf(out.url), '/q')).state).toBe('generating')
  })

  it('regenerate: the old URL is regenerated at once, the new one active', async () => {
    const id = await makeDocument(true, 4)
    const first = await links.createShareLink({ kind: 'quotation', documentId: id, by: owner() })
    const second = await links.regenerateLink(first.id, owner())
    expect((await links.resolveToken(tokenOf(first.url), '/q')).state).toBe('regenerated')
    expect((await links.resolveToken(tokenOf(second.url), '/q')).state).toBe('active')
    expect(
      (await opsDb.shareLink.findUniqueOrThrow({ where: { id: second.id } })).regeneratedFromId
    ).toBe(first.id)
    await expect(links.regenerateLink(first.id, owner())).rejects.toThrow(/live link/)
  })

  it('withdraw records who, when and why, and the next resolve is withdrawn', async () => {
    const id = await makeDocument(true, 5)
    const out = await links.createShareLink({ kind: 'quotation', documentId: id, by: owner() })
    expect(await links.withdrawLink(out.id, 'sharing turned off', owner())).toBe(true)
    expect(await links.withdrawLink(out.id, 'again', owner())).toBe(false)
    const row = await opsDb.shareLink.findUniqueOrThrow({ where: { id: out.id } })
    expect(row).toMatchObject({
      status: 'withdrawn',
      withdrawnById: ownerId,
      withdrawnReason: 'sharing turned off',
    })
    expect((await links.resolveToken(tokenOf(out.url), '/q')).state).toBe('withdrawn')
  })

  it('markReplaced moves every active link of the old document to replaced, naming the revision', async () => {
    const r1 = await makeDocument(true, 6)
    const r2 = await makeDocument(true, 7)
    const a = await links.createShareLink({ kind: 'quotation', documentId: r1, by: owner() })
    const n = await opsDb.$transaction((tx) => links.markReplaced(tx, r1, r2, owner()))
    expect(n).toBe(1)
    const r = await links.resolveToken(tokenOf(a.url), '/q')
    expect(r.state).toBe('replaced')
    expect(r.state !== 'invalid' && r.link.replacedByDocumentId).toBe(r2)
  })

  it('expiry: a past expiry reads expired, extending it reopens the same URL', async () => {
    const id = await makeDocument(true, 8)
    const out = await links.createShareLink({
      kind: 'quotation',
      documentId: id,
      by: owner(),
      now: new Date(Date.now() - 61 * 86_400_000),
    })
    expect((await links.resolveToken(tokenOf(out.url), '/q')).state).toBe('expired')
    await opsDb.shareLink.update({
      where: { id: out.id },
      data: { expiresAt: new Date(Date.now() + 86_400_000) },
    })
    expect((await links.resolveToken(tokenOf(out.url), '/q')).state).toBe('active')
    const until = await links.setLinkExpiry(out.id, 30, owner())
    expect(Math.round((until.getTime() - Date.now()) / 86_400_000)).toBe(30)
    await expect(links.setLinkExpiry(out.id, 45, owner())).rejects.toThrow(/30, 60 or 90/)
  })

  it('a voided document reads as withdrawn', async () => {
    const id = await makeDocument(true, 9)
    const out = await links.createShareLink({ kind: 'quotation', documentId: id, by: owner() })
    await opsDb.document.update({ where: { id }, data: { status: 'void' } })
    expect((await links.resolveToken(tokenOf(out.url), '/q')).state).toBe('withdrawn')
  })
})
