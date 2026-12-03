import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { opsDb, PrismaClient } from '@indus/ops-db'
import { localDatabaseUrl } from '../mail-send/testing/fixture'

/**
 * Board 181 on the local database (S30-T02): the page shows the drawn defaults; saving writes the channels and
 * the summary; a locked safety alert cannot be changed by the service, and the CHECK refuses a direct update too.
 */
const DB_URL = localDatabaseUrl()
const SUPER = 'postgresql://postgres:postgres@localhost:54329/ops_s04'
vi.mock('@sentry/nextjs', () => ({ captureException: () => undefined, withScope: () => undefined }))

const prefs = await import('./preferences')

describe.skipIf(!DB_URL)('notification preferences · local database', () => {
  const su = new PrismaClient({ datasourceUrl: SUPER })
  const stamp = String(Date.now()).slice(-6)
  let userId = ''

  beforeAll(async () => {
    userId = (
      await opsDb.user.create({
        data: {
          email: `prefs-${stamp}@example.test`,
          name: 'Prefs Test',
          initials: 'PR',
          role: 'helper',
          status: 'active',
        },
        select: { id: true },
      })
    ).id
  })

  afterAll(async () => {
    await su.$transaction(async (t) => {
      await t.$executeRawUnsafe(`SET LOCAL session_replication_role = replica`)
      await t.$executeRawUnsafe(
        `DELETE FROM ops.notification_preference WHERE "userId" = $1::uuid`,
        userId
      )
      await t.$executeRawUnsafe(`DELETE FROM ops.user_preference WHERE "userId" = $1::uuid`, userId)
      await t.$executeRawUnsafe(`DELETE FROM ops."user" WHERE id = $1::uuid`, userId)
    })
    await su.$disconnect()
    await opsDb.$disconnect()
  })

  const base = {
    quietHoursStart: '22:00',
    quietHoursEnd: '07:00',
    weekendMode: 'urgent_only' as const,
    travelModeUntil: null,
    briefEnabled: false,
    briefTime: '07:30',
    eveningSummary: false,
  }

  it('shows the drawn defaults, with the safety alerts locked on', async () => {
    const page = await prefs.preferencesPage(userId)
    expect(page.rows.find((r) => r.event === 'supplier_late')?.channels).toEqual(['brief_only'])
    expect(page.rows.find((r) => r.event === 'bank_detail_change')).toMatchObject({
      locked: true,
      channels: ['in_app', 'push', 'email', 'brief_only'],
    })
    expect(page.weekendMode).toBe('urgent_only')
  })

  it('saves channels and the schedule', async () => {
    const out = await opsDb.$transaction((tx) =>
      prefs.savePreferences(tx, userId, {
        ...base,
        events: [{ event: 'new_enquiry', channels: ['push', 'in_app'] }],
        travelModeUntil: '2026-12-20',
        briefEnabled: true,
        briefTime: '08:00',
      })
    )
    expect(out.changed).toEqual([
      { event: 'new_enquiry', before: ['in_app', 'brief_only'], after: ['in_app', 'push'] },
    ])
    const row = await opsDb.notificationPreference.findUniqueOrThrow({
      where: { userId_event: { userId, event: 'new_enquiry' } },
    })
    expect(row).toMatchObject({ channels: ['in_app', 'push'], channel: 'push' })
    const page = await prefs.preferencesPage(userId)
    expect(page).toMatchObject({
      travelModeUntil: '2026-12-20',
      briefEnabled: true,
      briefTime: '08:00',
    })
  })

  it('refuses to change a safety alert, in the service and in the database', async () => {
    await expect(
      opsDb.$transaction((tx) =>
        prefs.savePreferences(tx, userId, {
          ...base,
          events: [{ event: 'bank_detail_change', channels: ['off'] }],
        })
      )
    ).rejects.toThrow('This safety alert is always on')
    await opsDb.notificationPreference.upsert({
      where: { userId_event: { userId, event: 'mailbox_disconnected' } },
      create: {
        userId,
        event: 'mailbox_disconnected',
        channel: 'push',
        locked: true,
        channels: ['in_app', 'push', 'email', 'brief_only'],
      },
      update: {},
    })
    await expect(
      opsDb.notificationPreference.update({
        where: { userId_event: { userId, event: 'mailbox_disconnected' } },
        data: { channels: ['off'], channel: 'off' },
      })
    ).rejects.toThrow()
  })
})
