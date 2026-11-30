import { beforeAll, describe, expect, it, vi } from 'vitest'
import { opsDb } from '@indus/ops-db'
import { localDatabaseUrl } from '../server/mail-send/testing/fixture'
import { seedGroups, seedSourcing, seedTracker, type SourcingSeed } from '../server/sourcing/testing/sourcing-seed'

/**
 * Board 137 data (S12-T07) on the local database: every row with its word, lines, reply-by, chasers and last
 * message, the four counts, a filter that hides without renumbering, and a withdrawn row marked not counted.
 */
const DB_URL = localDatabaseUrl()
vi.mock('next/cache', () => ({ unstable_cache: (fn: () => unknown) => fn, revalidateTag: () => undefined }))

const TAG = `s12t${Date.now().toString(36)}`

describe.skipIf(!DB_URL)('supplier RFQ tracker · local database', () => {
  let data: typeof import('./rfq-tracker')
  let seed: SourcingSeed
  let threads: Record<string, string> = {}

  beforeAll(async () => {
    data = await import('./rfq-tracker')
    seed = await seedSourcing(opsDb, { tag: TAG, ref: `ENQ-2094-${String(Date.now()).slice(-6)}` })
    const groups = await seedGroups(opsDb, seed)
    const mailbox =
      (await opsDb.mailbox.findFirst({ where: { address: 'e2e-s12t-purchase@example.test' }, select: { id: true } })) ??
      (await opsDb.mailbox.create({
        data: {
          address: 'e2e-s12t-purchase@example.test',
          displayName: 'Purchase',
          role: 'supplier',
          status: 'live',
          canSend: true,
        },
        select: { id: true },
      }))
    threads = (await seedTracker(opsDb, seed, groups, { tag: TAG, purchaseMailboxId: mailbox.id })).threadIds
  })

  it('lists every recipient and the group waiting for research, with the counts', async () => {
    const t = (await data.getRfqTracker(seed.ref))!
    expect(t.total).toBe(11)
    expect(t.counts).toEqual({ all: 11, 'needs-you': 2, waiting: 5, quoted: 2 })
    expect(t.openedTracking).toBe(false)
    const by = (word: string) => t.rows.find((r) => r.word === word)!
    expect(by('Quoted')).toMatchObject({ lines: '4/4', chasers: '0', threadId: threads.quoted })
    expect(by('Quoted').lastMessage).toMatch(new RegExp(`^Q-${TAG} · `))
    expect(by('Auto-reply').chipLabel).toMatch(/^Auto-reply · until \d{1,2} \w{3}/)
    expect(by('Auto-reply').lastMessage).toBe('Out of office · Sales Desk')
    expect(by('Replied: question').lastMessage).toMatch(/^“Need brand preference\?” · /)
    expect(by('Partial quote')).toMatchObject({ lines: '1/2', lastMessage: 'ZCKD21 not in stock' })
    expect(by('No reply')).toMatchObject({ chasers: '2' })
    expect(by('No reply').lastMessage).toMatch(/^Chaser 2 · /)
    expect(by('Bounced')).toMatchObject({ lines: '—', replyBy: '—', lastMessage: 'rfq@ mailbox full' })
    expect(by('Scheduled')).toMatchObject({ lines: '—', lastMessage: 'Mon 09:00 IST', threadId: null })
    expect(by('Regretted').lastMessage).toBe('“API 140 discontinued”')
    expect(by('Withdrawn')).toMatchObject({
      notCounted: true,
      bucket: null,
      chasers: '—',
      lastMessage: 'Supplier blocked · not counted',
    })
    const research = t.rows.find((r) => r.supplier === null)!
    expect(research).toMatchObject({ status: null, word: 'Draft', lastMessage: 'Waiting for research' })
    expect(research.groupLabel).toMatch(/· Tong spares · proprietary$/)
    // The ref and group head each RFQ's first row only.
    expect(t.rows.filter((r) => r.groupLabel).length).toBe(5)
  })

  it('a filter hides rows and still heads each shown RFQ with its ref', async () => {
    const t = (await data.getRfqTracker(seed.ref, 'needs-you'))!
    expect(t.rows.map((r) => r.word).sort()).toEqual(['Bounced', 'Replied: question'])
    expect(t.rows.every((r) => r.groupLabel)).toBe(true)
    expect(t.counts.all).toBe(11)
    const q = (await data.getRfqTracker(seed.ref, 'quoted'))!
    expect(q.rows.map((r) => r.word).sort()).toEqual(['Partial quote', 'Quoted'])
  })

  it('an escalated chase needs you whatever its status', () => {
    expect(data.bucketOf('no_reply', true)).toBe('needs-you')
    expect(data.bucketOf('no_reply', false)).toBe('waiting')
    expect(data.bucketOf('withdrawn', true)).toBeNull()
    expect(data.bucketOf('regretted', false)).toBeNull()
    expect(data.trackerFilterSchema.parse('nonsense')).toBe('all')
  })

  it('returns null for an enquiry that is not on record', async () => {
    expect(await data.getRfqTracker('ENQ-2094-NOPE')).toBeNull()
  })
})
