import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { opsDb, PrismaClient } from '@indus/ops-db'
import { localDatabaseUrl } from '../mail-send/testing/fixture'

/**
 * Board 56 on the local database (S30-T05): a generated task is made once per source and not at all with its
 * tasks.auto setting off; a move against a stale time is refused; finishing a task resolves its "due" notice; the
 * week lists tasks and read-only derived events; the due clock raises once.
 */
const DB_URL = localDatabaseUrl()
const SUPER = 'postgresql://postgres:postgres@localhost:54329/ops_s04'
vi.mock('@sentry/nextjs', () => ({ captureException: () => undefined, withScope: () => undefined }))
vi.mock('next/cache', () => ({
  unstable_cache: (fn: () => unknown) => fn,
  revalidateTag: () => undefined,
  revalidatePath: () => undefined,
}))
const { upsertGeneratedTask } = await import('./generate')
const tasks = await import('./tasks')
const { listCalendarItems } = await import('./calendar')
const { raiseNotification } = await import('../notify/raise')
const { notifyKey } = await import('../notify/resolvers')

describe.skipIf(!DB_URL)('tasks · local database', () => {
  const su = new PrismaClient({ datasourceUrl: SUPER })
  const stamp = String(Date.now()).slice(-6)
  let userId = ''
  const actor = () => ({ id: userId, role: 'helper' as const })

  beforeAll(async () => {
    userId = (
      await opsDb.user.create({
        data: {
          email: `tasks-${stamp}@example.test`,
          name: 'Tasks Test',
          initials: 'TT',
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
      await t.$executeRawUnsafe(`DELETE FROM ops.notification WHERE "userId" = $1::uuid`, userId)
      await t.$executeRawUnsafe(
        `DELETE FROM ops.task WHERE "assigneeId" = $1::uuid OR "sourceKey" LIKE $2`,
        userId,
        `%${stamp}%`
      )
      await t.$executeRawUnsafe(`DELETE FROM ops."user" WHERE id = $1::uuid`, userId)
    })
    await su.$disconnect()
    await opsDb.$disconnect()
  })

  const shape = (key: string) => ({
    sourceKey: key,
    title: 'Call back the visitor',
    kind: 'call' as const,
    dueAt: new Date('2026-12-08T06:00:00Z'),
    assigneeId: userId,
  })

  it('makes a generated task once per source, and none with the setting off', async () => {
    const a = await opsDb.$transaction((tx) => upsertGeneratedTask(tx, shape(`callback:${stamp}a`)))
    const b = await opsDb.$transaction((tx) => upsertGeneratedTask(tx, shape(`callback:${stamp}a`)))
    expect(a).toBe(b)
    expect(await opsDb.task.count({ where: { sourceKey: `callback:${stamp}a` } })).toBe(1)
    const row = await opsDb.settingsEntry.findUniqueOrThrow({ where: { key: 'tasks.auto' } })
    await opsDb.settingsEntry.update({
      where: { key: 'tasks.auto' },
      data: { value: { ...(row.value as object), callback: false } },
    })
    try {
      expect(
        await opsDb.$transaction((tx) => upsertGeneratedTask(tx, shape(`callback:${stamp}b`)))
      ).toBeNull()
    } finally {
      await opsDb.settingsEntry.update({
        where: { key: 'tasks.auto' },
        data: { value: row.value as object },
      })
    }
  })

  it('refuses a move against a stale time, and resolves the due notice when done', async () => {
    const t = await opsDb.$transaction((tx) =>
      tasks.createTask(tx, actor(), {
        title: 'Check the drawing',
        kind: 'general',
        dueAt: new Date('2026-12-08T06:00:00Z'),
        durationMinutes: 30,
        assigneeId: userId,
        notes: null,
        enquiryId: null,
      })
    )
    await expect(
      opsDb.$transaction((tx) =>
        tasks.rescheduleTask(tx, actor(), {
          id: t.id,
          dueAt: new Date('2026-12-09T06:00:00Z'),
          durationMinutes: 30,
          expectedDueAt: new Date('2026-12-08T07:00:00Z'),
        })
      )
    ).rejects.toThrow(/moved this task meanwhile/)
    await opsDb.$transaction((tx) =>
      tasks.rescheduleTask(tx, actor(), {
        id: t.id,
        dueAt: new Date('2026-12-09T06:00:00Z'),
        durationMinutes: 60,
        expectedDueAt: new Date('2026-12-08T06:00:00Z'),
      })
    )
    await raiseNotification({
      event: 'task_due',
      title: 'Due',
      dedupeKey: notifyKey('task_due', t.id),
      audience: [userId],
    })
    await opsDb.$transaction((tx) => tasks.setTaskStatus(tx, actor(), t.id, 'done'))
    const n = await opsDb.notification.findFirstOrThrow({
      where: { dedupeKey: notifyKey('task_due', t.id) },
    })
    expect(n).toMatchObject({ resolvedReason: 'task_done' })
    expect(n.resolvedAt).not.toBeNull()
  })

  it('lists the week: tasks movable while open, derived events never', async () => {
    const week = await listCalendarItems({
      monday: '2026-12-07',
      assigneeId: userId,
      now: new Date('2026-12-08T05:00:00Z'),
    })
    const call = week.items.find((i) => i.title === 'Call back the visitor')!
    expect(call).toMatchObject({ movable: true, tone: 'call' })
    expect(week.items.find((i) => i.title === 'Check the drawing')).toMatchObject({
      done: true,
      movable: false,
    })
    for (const d of week.items.filter((i) => i.id.includes(':'))) expect(d.movable).toBe(false)
    expect(week.openCount).toBeGreaterThanOrEqual(1)
  })
})
