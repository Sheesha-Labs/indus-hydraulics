import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { opsDb, PrismaClient } from '@indus/ops-db'
import { localDatabaseUrl } from '../mail-send/testing/fixture'
import { scanBriefForLeaks } from './testing/brief-leaks'

/**
 * The brief on the local database (S30-T04): built from the Owner's real Today, rendered, and scanned against every
 * company, alias and contact name in the database and for money; a planted client name is caught; sent once a day.
 */
const DB_URL = localDatabaseUrl()
const SUPER = 'postgresql://postgres:postgres@localhost:54329/ops_s04'
process.env.NEXT_PUBLIC_OPS_BASE_URL ??= 'http://localhost:3150'
vi.mock('@sentry/nextjs', () => ({ captureException: () => undefined, withScope: () => undefined }))
vi.mock('next/cache', () => ({
  unstable_cache: (fn: () => unknown) => fn,
  revalidateTag: () => undefined,
  revalidatePath: () => undefined,
}))

const brief = await import('./brief')
const { renderBrief } = await import('./brief-render')

describe.skipIf(!DB_URL)('morning brief · local database', () => {
  const su = new PrismaClient({ datasourceUrl: SUPER })
  let ownerId = ''
  const sentKeys: string[] = []

  beforeAll(async () => {
    ownerId = (await opsDb.user.findFirstOrThrow({ where: { role: 'owner', status: 'active' } })).id
  })

  afterAll(async () => {
    await su.$transaction(async (t) => {
      await t.$executeRawUnsafe(`SET LOCAL session_replication_role = replica`)
      await t.$executeRawUnsafe(
        `DELETE FROM ops.outbound_email WHERE "idempotencyKey" = ANY($1::text[])`,
        sentKeys
      )
    })
    await su.$disconnect()
    await opsDb.$disconnect()
  })

  const template = async () =>
    opsDb.emailTemplate.findUniqueOrThrow({
      where: { key: 'morning_brief' },
      select: { subjectTemplate: true, bodyTemplate: true },
    })

  it('carries no name and no amount', async () => {
    const model = (await brief.buildBrief(ownerId))!
    const out = renderBrief({
      model,
      template: await template(),
      weekday: 'Thursday',
      briefTime: '07:30',
      link: (p) => `http://localhost:3150${p}`,
    })
    expect(await scanBriefForLeaks(out.html + out.text + out.subject)).toEqual([])
  })

  it('catches a planted client name', async () => {
    const client = await opsDb.company.findFirstOrThrow({
      where: { isClient: true, name: { not: '' } },
      select: { name: true },
    })
    expect(await scanBriefForLeaks(`<p>${client.name}</p>`)).toContain(client.name)
    expect(await scanBriefForLeaks('<p>AED 12,500</p>')).toEqual(['money: AED 1'])
  })

  it('sends once a day, and not to a person with it off', async () => {
    await opsDb.userPreference.upsert({
      where: { userId: ownerId },
      create: { userId: ownerId, briefEnabled: true },
      update: { briefEnabled: true },
    })
    const at = new Date('2026-12-09T03:30:00Z')
    sentKeys.push(`brief:${ownerId}:2026-12-09`, `evening:${ownerId}:2026-12-09`)
    const first = await brief.sendBrief(ownerId, 'morning', at)
    expect(['sent', 'suppressed_preview', 'failed']).toContain(first.status)
    expect((await brief.sendBrief(ownerId, 'morning', at)).status).toBe('duplicate')
    const pref = await opsDb.userPreference.findUniqueOrThrow({ where: { userId: ownerId } })
    if (!pref.eveningSummary)
      expect((await brief.sendBrief(ownerId, 'evening', at)).status).toBe('off')
    const row = await opsDb.outboundEmail.findFirstOrThrow({
      where: { idempotencyKey: `brief:${ownerId}:2026-12-09` },
      select: { kind: true, channel: true, subject: true },
    })
    expect(row).toMatchObject({ kind: 'morning_brief', channel: 'system' })
    expect(row.subject).toMatch(/^Wednesday brief · /)
  })
})
