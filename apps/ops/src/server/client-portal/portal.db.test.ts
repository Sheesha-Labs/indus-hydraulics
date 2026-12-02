import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { z } from 'zod'
import { opsDb } from '@indus/ops-db'
import { localDatabaseUrl, memoryStorage } from '../mail-send/testing/fixture'

/**
 * The client-page actions (S18-T03) on the local database: every call re-verifies the token and the link's state
 * (regenerated, replaced, withdrawn and expired links refused), the per-link limit trips on the 11th submission,
 * the honeypot and the 1.5 s minimum hold, and an upload is checked for size and magic bytes before anything is
 * recorded (a refused file writes no row).
 */
const DB_URL = localDatabaseUrl()
vi.mock('@sentry/nextjs', () => ({ captureException: () => undefined, withScope: () => undefined }))
vi.mock('next/cache', () => ({
  unstable_cache: (fn: () => unknown) => fn,
  revalidateTag: () => undefined,
}))
vi.mock('next/headers', () => ({
  headers: async () =>
    new Headers({
      'x-real-ip': `203.0.113.${Math.floor(Math.random() * 200) + 1}`,
      'user-agent': 'test',
    }),
}))

const TAG = Date.now().toString(36)

describe.skipIf(!DB_URL)('client page actions · local database', () => {
  let links: typeof import('../documents/links')
  let define: typeof import('../../lib/define-client-action')
  let portal: typeof import('./portal')
  let storage: typeof import('../storage/storage')
  const objects = new Map<string, Uint8Array>()
  let ownerId = ''
  let n = 0

  async function link(status: 'active' | 'regenerated' | 'replaced' | 'withdrawn' | 'expired') {
    n += 1
    const d = await opsDb.document.create({
      data: {
        kind: 'quotation',
        direction: 'produced',
        number: `INDUS/QPORT${TAG}${n}`,
        status: 'approved',
        subjectType: 'quotation',
        subjectId: randomUUID(),
        currentVersion: 1,
        versions: { create: { version: 1, dataSnapshot: {}, createdByKind: 'system' } },
      },
      select: { id: true },
    })
    const l = await links.createShareLink({
      kind: 'quotation',
      documentId: d.id,
      by: { kind: 'user', id: ownerId },
      ...(status === 'expired' ? { now: new Date(Date.now() - 400 * 86_400_000) } : {}),
    })
    if (status === 'regenerated') await links.regenerateLink(l.id, { kind: 'system' })
    if (status === 'withdrawn') await links.withdrawLink(l.id, 'test', { kind: 'system' })
    if (status === 'replaced')
      await opsDb.shareLink.update({
        where: { id: l.id },
        data: { status: 'replaced', replacedByDocumentId: d.id },
      })
    return { ...l, token: l.url.split('/').pop()! }
  }

  beforeAll(async () => {
    process.env.OPS_DOC_TOKEN_SECRET = Buffer.alloc(48, 9).toString('base64')
    process.env.NEXT_PUBLIC_OPS_BASE_URL = 'http://localhost:3150'
    storage = await import('../storage/storage')
    storage.setStorageForTests(memoryStorage(objects))
    links = await import('../documents/links')
    define = await import('../../lib/define-client-action')
    portal = await import('./portal')
    ownerId = (
      await opsDb.user.findFirstOrThrow({
        where: { role: 'owner', status: 'active' },
        select: { id: true },
      })
    ).id
  })

  afterAll(async () => {
    storage.setStorageForTests(null)
    await opsDb.$disconnect()
  })

  const echo = (limit: 'submit' | 'upload' | 'none', humanCheck = false) =>
    define.defineClientAction({
      name: 'echo',
      schema: z.object({ token: z.string() }),
      prefix: '/q',
      limit,
      humanCheck,
      handler: async (_i, ctx) => ctx.link.link.id,
    })

  it('re-verifies the token and refuses every link that is not live', async () => {
    const call = echo('none')
    const live = await link('active')
    expect(await call({ token: live.token })).toEqual({ success: true, data: live.id })
    for (const s of ['regenerated', 'replaced', 'withdrawn', 'expired'] as const) {
      const l = await link(s)
      const r = await call({ token: l.token })
      expect({ s, ok: r.success }).toEqual({ s, ok: false })
      expect(r.success ? null : r.state).toBe(s)
    }
    const r = await call({ token: `${live.token.split('.')[0]}.${'A'.repeat(43)}` })
    expect(r).toMatchObject({ success: false, state: 'invalid', error: 'This link is not valid.' })
  })

  it('trips the per-link submission limit on the 11th call', async () => {
    const call = echo('submit')
    const l = await link('active')
    const results = []
    for (let i = 0; i < 11; i++) results.push(await call({ token: l.token }))
    expect(results.slice(0, 10).every((r) => r.success)).toBe(true)
    expect(results[10]).toMatchObject({
      success: false,
      error: expect.stringMatching(/Too many attempts/),
    })
  })

  it('drops a filled honeypot quietly and refuses a form sent faster than a person', async () => {
    const call = echo('none', true)
    const l = await link('active')
    expect(await call({ token: l.token, website: 'spam', fillMs: 9_000 } as never)).toEqual({
      success: true,
      data: undefined,
    })
    expect(await call({ token: l.token, fillMs: 300 } as never)).toMatchObject({ success: false })
    expect(await call({ token: l.token } as never)).toMatchObject({ success: false })
    expect(await call({ token: l.token, fillMs: 2_000 } as never)).toEqual({
      success: true,
      data: l.id,
    })
  })

  it('refuses an oversized upload before a URL is issued, and wrong magic bytes after it, writing nothing', async () => {
    const l = await link('active')
    const ctxCall = define.defineClientAction({
      name: 'slot',
      schema: z.object({ token: z.string(), name: z.string(), size: z.number() }),
      prefix: '/q',
      limit: 'upload',
      handler: (i, ctx) => portal.createClientUpload(ctx, { name: i.name, size: i.size }),
    })
    const big = await ctxCall({ token: l.token, name: 'po.pdf', size: 30 * 1024 * 1024 })
    expect(big).toMatchObject({ success: false, error: expect.stringMatching(/over \d+ MB/) })
    const exe = await ctxCall({ token: l.token, name: 'po.exe', size: 100 })
    expect(exe).toMatchObject({ success: false })
    const ok = await ctxCall({ token: l.token, name: 'po.pdf', size: 100 })
    expect(ok.success).toBe(true)
    const key = ok.success ? ok.data.key : ''
    expect(key).toMatch(new RegExp(`^client/${l.id}/[0-9a-f-]{36}\\.pdf$`))
    // The "PDF" is plain text: refused on read-back, removed, and no stored_file row.
    objects.set(
      `ops-uploads/${key}`,
      new TextEncoder().encode('MZ this is not a PDF at all, just bytes')
    )
    const accept = define.defineClientAction({
      name: 'accept',
      schema: z.object({ token: z.string(), key: z.string() }),
      prefix: '/q',
      limit: 'none',
      handler: (i, ctx) =>
        portal.acceptQuotationOnline(
          {
            name: 'Test Person',
            email: 'buyer@example.test',
            poToFollow: false,
            po: { key: i.key, filename: 'po.pdf' },
          },
          ctx
        ),
    })
    const before = await opsDb.clientPortalSubmission.count({ where: { shareLinkId: l.id } })
    const r = await accept({ token: l.token, key })
    expect(r).toMatchObject({
      success: false,
      error: 'That file is not the PDF or image it says it is.',
    })
    expect(await opsDb.clientPortalSubmission.count({ where: { shareLinkId: l.id } })).toBe(before)
    expect(await opsDb.storedFile.count({ where: { path: key } })).toBe(0)
    expect(objects.has(`ops-uploads/${key}`)).toBe(false)
  })

  it('a fresh link is asked from an expired or regenerated link only, three a day, with who asked', async () => {
    const fresh = await import('./fresh-link')
    const call = define.defineClientAction({
      name: 'fresh',
      schema: z.object({ token: z.string(), email: z.string().optional() }),
      prefix: '/q',
      states: ['expired', 'regenerated', 'replaced'],
      limit: 'fresh',
      handler: (i, ctx) => fresh.requestFreshLink({ email: i.email }, ctx),
    })
    expect((await call({ token: (await link('active')).token })).success).toBe(false)
    expect((await call({ token: (await link('withdrawn')).token })).success).toBe(false)
    const l = await link('expired')
    const r = []
    for (let i = 0; i < 4; i++) r.push(await call({ token: l.token, email: 'Buyer@Example.test' }))
    expect(r.map((x) => x.success)).toEqual([true, true, true, false])
    const subs = await opsDb.clientPortalSubmission.findMany({
      where: { shareLinkId: l.id, kind: 'request_fresh_link' },
    })
    expect(subs).toHaveLength(3)
    expect(subs[0]!.email).toBe('buyer@example.test')
    expect(
      await opsDb.notification.count({
        where: { dedupeKey: `fresh_link:${subs[0]!.id}`, event: 'fresh_link_requested' },
      })
    ).toBeGreaterThan(0)
    const g = await link('regenerated')
    expect((await call({ token: g.token })).success).toBe(true)
  })

  it('strips HTML from a change request message', () => {
    expect(portal.plainMessage('<p>Please <b>quote</b></p>\n\n\n\nline 1')).toBe(
      'Please quote \n\nline 1'
    )
  })
})
