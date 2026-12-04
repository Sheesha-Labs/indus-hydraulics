import 'server-only'
import { buildBriefModel, localDateKey, wallTime, type BriefModel } from '@indus/ops-core'
import { opsDb } from '@indus/ops-db'
import { getTodayModel } from '../../data/today'
import { opsUrl, sendSystemEmail } from '../mail/system-email'
import { renderBrief } from './brief-render'

/**
 * The morning brief and the evening summary (S30-T04, board 179). `buildBrief` reads the person's Today (the same
 * model the page draws: no queries of its own) and keeps refs, fixed kind labels and counts only. `sendBrief`
 * renders it from the email_template row and sends it once a day through the system sender, to the person's own
 * address (`brief:<userId>:<date>` / `evening:<userId>:<date>`).
 */
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']

export async function buildBrief(userId: string, at = new Date()): Promise<BriefModel | null> {
  const user = await opsDb.user.findUnique({
    where: { id: userId },
    select: { id: true, name: true, role: true, canSeeMargins: true, status: true },
  })
  if (!user || user.status !== 'active') return null
  const today = await getTodayModel(user, at)
  return buildBriefModel({
    needsTotal: today.needs.total,
    cards: [
      ...today.needs.cards.map((c) => ({ id: c.id, ref: c.ref, family: c.familyLabel })),
      ...today.needs.items.map((i) => ({ id: i.id, ref: i.ref, family: 'Mail to sort' })),
    ],
    cameIn: today.cameIn,
    done: today.done,
    late: today.late,
  })
}

export type BriefKind = 'morning' | 'evening'

export async function sendBrief(
  userId: string,
  kind: BriefKind,
  at = new Date()
): Promise<{ status: string }> {
  const [user, pref, template] = await Promise.all([
    opsDb.user.findUnique({ where: { id: userId }, select: { email: true, status: true } }),
    opsDb.userPreference.findUnique({ where: { userId } }),
    opsDb.emailTemplate.findUnique({
      where: { key: kind === 'morning' ? 'morning_brief' : 'evening_summary' },
      select: { subjectTemplate: true, bodyTemplate: true, archivedAt: true },
    }),
  ])
  if (!user || user.status !== 'active') return { status: 'inactive' }
  if (kind === 'morning' ? !pref?.briefEnabled : !pref?.eveningSummary) return { status: 'off' }
  if (!template || template.archivedAt) return { status: 'no_template' }
  const model = await buildBrief(userId, at)
  if (!model) return { status: 'inactive' }
  const tz = pref?.timezone ?? 'Asia/Dubai'
  const w = wallTime(at, tz)
  const weekday = WEEKDAYS[new Date(Date.UTC(w.year, w.month - 1, w.day)).getUTCDay()]!
  const mail = renderBrief({
    model,
    template,
    weekday,
    briefTime: pref?.briefTime ?? '07:30',
    link: (path) => opsUrl(path),
  })
  const out = await sendSystemEmail({
    kind: kind === 'morning' ? 'morning_brief' : 'evening_summary',
    to: user.email,
    subject: mail.subject,
    html: mail.html,
    text: mail.text,
    idempotencyKey: `${kind === 'morning' ? 'brief' : 'evening'}:${userId}:${localDateKey(at, tz)}`,
  })
  return { status: out.status }
}

/** Who gets which brief today, and at what local time ("07:30"; a time before 07:30 is sent at 07:30). */
export async function briefRecipients(
  kind: BriefKind
): Promise<Array<{ userId: string; time: string }>> {
  const rows = await opsDb.userPreference.findMany({
    where: {
      user: { status: 'active' },
      ...(kind === 'morning' ? { briefEnabled: true } : { eveningSummary: true }),
    },
    select: { userId: true, briefTime: true },
  })
  return rows.map((r) => ({
    userId: r.userId,
    time: kind === 'evening' ? '18:30' : r.briefTime < '07:30' ? '07:30' : r.briefTime,
  }))
}
