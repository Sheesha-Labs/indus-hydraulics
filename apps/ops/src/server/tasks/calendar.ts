import 'server-only'
import { localDateKey, weekBounds } from '@indus/ops-core'
import { opsDb, Prisma } from '@indus/ops-db'

/**
 * Board 56's week (S30-T05): the person's tasks in the week, their open and recently finished tasks for "My tasks",
 * and read-only events derived from records (inspections, invoices falling due, collections, Later wake times).
 * One read transaction: three statements, one round trip. Derived events carry refs, never names or amounts.
 */
export type CalendarTone = 'task' | 'call' | 'inspection' | 'invoice' | 'freight' | 'review'

export interface CalendarItem {
  id: string
  title: string
  /** The record ref under the title. */
  sub: string | null
  at: string
  durationMinutes: number
  allDay: boolean
  tone: CalendarTone
  /** Task-backed and open: draggable and movable. */
  movable: boolean
  done: boolean
  late: boolean
  href: string
}

export interface MyTask {
  id: string
  title: string
  sub: string | null
  dueAt: string | null
  done: boolean
}

export interface CalendarWeek {
  monday: string
  items: CalendarItem[]
  mine: MyTask[]
  openCount: number
}

interface DerivedRow {
  id: string
  kind: 'inspection' | 'invoice' | 'freight' | 'review'
  at: Date
  ref: string | null
  href_ref: string | null
}

const toneOfKind = (kind: string): CalendarTone =>
  kind === 'call' || kind === 'chase' || kind === 'payment_follow_up' ? 'call' : 'task'

export async function listCalendarItems(input: {
  monday: string
  assigneeId: string
  now?: Date
}): Promise<CalendarWeek> {
  const now = input.now ?? new Date()
  const { from, to } = weekBounds(input.monday)
  const fromDate = input.monday
  const toDate = localDateKey(new Date(to.getTime() - 1), 'Asia/Dubai')
  const todayStart = new Date(`${localDateKey(now, 'Asia/Dubai')}T00:00:00+04:00`)
  const [week, mine, derived] = await opsDb.$transaction([
    opsDb.task.findMany({
      where: {
        assigneeId: input.assigneeId,
        status: { in: ['open', 'done'] },
        dueAt: { gte: from, lt: to },
      },
      orderBy: { dueAt: 'asc' },
      take: 200,
      select: {
        id: true,
        title: true,
        kind: true,
        status: true,
        dueAt: true,
        durationMinutes: true,
        allDay: true,
        enquiry: { select: { ref: true } },
      },
    }),
    opsDb.task.findMany({
      where: {
        assigneeId: input.assigneeId,
        OR: [{ status: 'open' }, { status: 'done', completedAt: { gte: todayStart } }],
      },
      orderBy: [{ status: 'asc' }, { dueAt: 'asc' }],
      take: 40,
      select: {
        id: true,
        title: true,
        status: true,
        dueAt: true,
        enquiry: { select: { ref: true } },
      },
    }),
    opsDb.$queryRaw<DerivedRow[]>(Prisma.sql`
      SELECT i.id::text AS id, 'inspection' AS kind, i."scheduledAt" AS at, po.number AS ref, o.ref AS href_ref
        FROM ops.inspection i
        JOIN ops.supplier_po po ON po.id = i."supplierPoId"
        JOIN ops."order" o ON o.id = po."orderId"
       WHERE i."scheduledAt" >= ${from} AND i."scheduledAt" < ${to}
         AND i.status NOT IN ('cancelled', 'passed', 'released', 'released_with_exception')
      UNION ALL
      SELECT ci.id::text, 'invoice', (ci."dueAt"::timestamp AT TIME ZONE 'Asia/Dubai') + interval '9 hours',
             ci.number, o.ref
        FROM ops.client_invoice ci
        JOIN ops."order" o ON o.id = ci."orderId"
       WHERE ci."dueAt" >= ${fromDate}::date AND ci."dueAt" <= ${toDate}::date
         AND ci.status IN ('sent', 'part_paid', 'short_paid', 'overdue')
      UNION ALL
      SELECT s.id::text, 'freight', (s."plannedCollectAt"::timestamp AT TIME ZONE 'Asia/Dubai') + interval '9 hours',
             o.ref, o.ref
        FROM ops.shipment s
        JOIN ops."order" o ON o.id = s."orderId"
       WHERE s."plannedCollectAt" >= ${fromDate}::date AND s."plannedCollectAt" <= ${toDate}::date
         AND s.status IN ('planned', 'booked', 'ready_for_collection')
      UNION ALL
      SELECT a.id::text, 'review', a."laterUntil", a.ref, a.ref
        FROM ops.assistant_action a
       WHERE a.state = 'later' AND a."laterUntil" >= ${from} AND a."laterUntil" < ${to}
       ORDER BY 3
       LIMIT 200`),
  ])

  const items: CalendarItem[] = [
    ...week.map((t) => ({
      id: t.id,
      title: t.title,
      sub: t.enquiry?.ref ?? null,
      at: t.dueAt!.toISOString(),
      durationMinutes: t.durationMinutes,
      allDay: t.allDay,
      tone: toneOfKind(t.kind),
      movable: t.status === 'open',
      done: t.status === 'done',
      late: t.status === 'open' && t.dueAt!.getTime() < now.getTime(),
      href: `/tasks?task=${t.id}`,
    })),
    ...derived.map((d) => ({
      id: `${d.kind}:${d.id}`,
      title:
        d.kind === 'inspection'
          ? 'Inspection'
          : d.kind === 'invoice'
            ? 'Invoice due'
            : d.kind === 'freight'
              ? 'Collection planned'
              : 'Back from Later',
      sub: d.ref,
      at: new Date(d.at).toISOString(),
      durationMinutes: 30,
      allDay: false,
      tone: d.kind as CalendarTone,
      movable: false,
      done: false,
      late: false,
      href: d.kind === 'review' ? '/review' : `/orders/${d.href_ref ?? ''}`,
    })),
  ]
  return {
    monday: input.monday,
    items,
    mine: mine.map((t) => ({
      id: t.id,
      title: t.title,
      sub: t.enquiry?.ref ?? null,
      dueAt: t.dueAt?.toISOString() ?? null,
      done: t.status === 'done',
    })),
    openCount: mine.filter((t) => t.status === 'open').length,
  }
}
