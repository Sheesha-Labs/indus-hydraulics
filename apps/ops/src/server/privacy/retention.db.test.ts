import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { opsDb, PrismaClient } from '@indus/ops-db'
import { localDatabaseUrl } from '../mail-send/testing/fixture'

/**
 * The retention purge (S34-T06) on the local database, run as ops_maint (the owner connection switches to the
 * role, so the grants are what is tested), with Storage in memory: a dry run changes nothing and counts; a live
 * run clears the old message's body and purges its attachment file, keeps the newer message, the Gmail ids and a
 * file a generated document uses; a receipt is written with counts only.
 */
const DB_URL = localDatabaseUrl()
const SUPER = 'postgresql://postgres:postgres@localhost:54329/ops_s04'
vi.mock('@sentry/nextjs', () => ({ captureException: () => undefined, withScope: () => undefined }))

const removed: string[] = []
const { setStorageForTests } = await import('../storage/storage')
setStorageForTests({
  kind: 'local',
  createSignedUploadUrl: async () => ({ url: '' }),
  createSignedUrl: async () => null,
  openRead: async () => null,
  remove: async (b, k) => {
    removed.push(`${b}/${k}`)
  },
  upload: async () => ({ existed: false }),
})
const { purgeMessageBatch, retentionCutoff, wouldPurge, writePurgeReceipt } =
  await import('./retention')

describe.skipIf(!DB_URL)('retention purge · local database', () => {
  const su = new PrismaClient({ datasourceUrl: SUPER })
  const stamp = String(Date.now())
  const ids = { thread: '', old: '', recent: '', file: '', mailbox: '', receipt: '' }
  const cutoff = retentionCutoff(new Date('2026-12-07T10:00:00+04:00'), 5)

  beforeAll(async () => {
    ids.mailbox = (await su.mailbox.findFirstOrThrow({ select: { id: true } })).id
    ids.thread = (
      await su.mailThread.create({
        data: { mailboxId: ids.mailbox, gmailThreadId: `ret-${stamp}` },
        select: { id: true },
      })
    ).id
    ids.file = (
      await su.storedFile.create({
        data: {
          bucket: 'ops-mail',
          path: `ret/${stamp}.pdf`,
          filename: 'a.pdf',
          mimeType: 'application/pdf',
          sizeBytes: 1200,
          sha256: 'x'.repeat(64),
          source: 'gmail_attachment',
        },
        select: { id: true },
      })
    ).id
    const mk = (n: string, sentAt: Date) =>
      su.mailMessage.create({
        data: {
          mailboxId: ids.mailbox,
          threadId: ids.thread,
          gmailMessageId: `ret-${stamp}-${n}`,
          direction: 'inbound',
          fromAddress: 'a@example.test',
          subject: `Old ${n}`,
          bodyText: 'Body text',
          sentAt,
        },
        select: { id: true },
      })
    ids.old = (await mk('o', new Date('2019-01-10T08:00:00Z'))).id
    ids.recent = (await mk('r', new Date('2026-11-01T08:00:00Z'))).id
    await su.mailAttachment.create({
      data: {
        messageId: ids.old,
        gmailAttachmentId: `ret-${stamp}`,
        filename: 'a.pdf',
        mimeType: 'application/pdf',
        sizeBytes: 1200,
        fileId: ids.file,
      },
    })
  })

  afterAll(async () => {
    await su.$transaction(async (t) => {
      await t.$executeRawUnsafe(`SET LOCAL session_replication_role = replica`)
      await t.$executeRawUnsafe(
        `DELETE FROM ops.mail_attachment WHERE "messageId" = ANY($1::uuid[])`,
        [ids.old, ids.recent]
      )
      await t.$executeRawUnsafe(`DELETE FROM ops.mail_message WHERE id = ANY($1::uuid[])`, [
        ids.old,
        ids.recent,
      ])
      await t.$executeRawUnsafe(`DELETE FROM ops.mail_thread WHERE id = $1::uuid`, ids.thread)
      await t.$executeRawUnsafe(`DELETE FROM ops.stored_file WHERE id = $1::uuid`, ids.file)
      if (ids.receipt)
        await t.$executeRawUnsafe(`DELETE FROM ops.activity_event WHERE id = $1::uuid`, ids.receipt)
    })
    setStorageForTests(null)
    await su.$disconnect()
    await opsDb.$disconnect()
  })

  it('cuts off five calendar years back in Dubai', () => {
    expect(cutoff.toISOString()).toBe('2021-12-06T20:00:00.000Z')
  })

  it('dry run counts and changes nothing', async () => {
    const c = await wouldPurge(su, cutoff, new Date())
    expect(c.messages).toBeGreaterThanOrEqual(1)
    expect(c.files).toBeGreaterThanOrEqual(1)
    expect((await su.mailMessage.findUniqueOrThrow({ where: { id: ids.old } })).bodyText).toBe(
      'Body text'
    )
  })

  it('live clears the old body and purges its file, keeping the rest', async () => {
    let total = 0
    for (let i = 0; i < 50; i += 1) {
      const b = await purgeMessageBatch(su, cutoff)
      total += b.messages
      if (b.messages < 500) break
    }
    expect(total).toBeGreaterThanOrEqual(1)
    const old = await su.mailMessage.findUniqueOrThrow({ where: { id: ids.old } })
    expect(old).toMatchObject({
      bodyText: null,
      gmailMessageId: `ret-${stamp}-o`,
      subject: 'Old o',
    })
    expect(old.bodyPurgedAt).not.toBeNull()
    expect((await su.mailMessage.findUniqueOrThrow({ where: { id: ids.recent } })).bodyText).toBe(
      'Body text'
    )
    expect(
      (await su.storedFile.findUniqueOrThrow({ where: { id: ids.file } })).purgedAt
    ).not.toBeNull()
    expect(removed).toContain(`ops-mail/ret/${stamp}.pdf`)
    await writePurgeReceipt(su, {
      mode: 'live',
      cutoff,
      counts: { messages: total, files: 1, bytes: 1200, documentTexts: 0, exports: 0 },
      durationMs: 5,
    })
    const r = await su.activityEvent.findFirstOrThrow({
      where: { kind: 'retention_purge' },
      orderBy: { at: 'desc' },
    })
    expect(r.note).toMatch(/^Purged \d+ message bodies, 1 files$/)
    ids.receipt = r.id
  })
})
