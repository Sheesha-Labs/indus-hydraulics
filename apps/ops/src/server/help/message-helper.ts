import 'server-only'
import { opsDb } from '@indus/ops-db'
import { writeAudit } from '../../lib/audit'
import { opsUrl, sendSystemEmail } from '../mail/system-email'
import { raiseNotification } from '../notify/raise'
import { createTask } from '../tasks/tasks'

/**
 * "Something wrong? Message <Helper>" (S35-T04, board 227; S06 GAP resolved): the Owner's note becomes a
 * help_request task for the Helper, an in-app notification to the Helper, and one system email to the
 * Helper's own sign-in address (users table) — never a business mailbox. The page and record go with it.
 */
export interface HelpMessage {
  text: string
  pageUrl: string
  recordRef?: string | null
}

const esc = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

/** The person who answers console questions: the active Helper (first by creation), or null. */
export async function helpContact(): Promise<{
  id: string
  name: string
  firstName: string
  email: string
} | null> {
  const u = await opsDb.user.findFirst({
    where: { role: 'helper', status: 'active' },
    orderBy: { createdAt: 'asc' },
    select: { id: true, name: true, email: true },
  })
  return u ? { ...u, firstName: u.name.trim().split(/\s+/)[0] ?? u.name } : null
}

export async function messageHelper(
  m: HelpMessage,
  owner: { id: string; name: string }
): Promise<{ taskId: string; emailed: boolean }> {
  const to = await helpContact()
  if (!to) throw new Error('no_helper')
  const first = owner.name.trim().split(/\s+/)[0] ?? owner.name
  const gist = m.text.trim().replace(/\s+/g, ' ')
  const title = `Help request from ${first}: ${gist.length > 60 ? `${gist.slice(0, 59)}…` : gist}`
  const notes = [
    m.text.trim(),
    '',
    `Page: ${m.pageUrl}`,
    m.recordRef ? `Record: ${m.recordRef}` : null,
  ]
    .filter((x) => x !== null)
    .join('\n')
  const task = await opsDb.$transaction(async (tx) => {
    const t = await createTask(
      tx,
      { id: owner.id, role: 'owner' },
      {
        title,
        kind: 'help_request',
        dueAt: null,
        durationMinutes: 15,
        assigneeId: to.id,
        notes,
        enquiryId: null,
      }
    )
    await writeAudit(tx, owner.id, {
      subjectType: 'task',
      subjectId: t.id,
      kind: 'other',
      note: 'Help request sent',
      after: { page: m.pageUrl, record: m.recordRef ?? null },
    })
    return t
  })
  await raiseNotification({
    event: 'other',
    title,
    body: m.recordRef ? `On ${m.recordRef}` : `On ${m.pageUrl}`,
    dedupeKey: `help_request:${task.id}`,
    actionUrl: `/tasks?task=${task.id}`,
    subjectType: 'task',
    subjectId: task.id,
    audience: [to.id],
  })
  const page = opsUrl(m.pageUrl)
  const r = await sendSystemEmail({
    kind: 'other',
    to: to.email,
    subject: title,
    text: `${m.text.trim()}\n\nPage: ${page}${m.recordRef ? `\nRecord: ${m.recordRef}` : ''}\nTask: ${opsUrl(`/tasks?task=${task.id}`)}`,
    html: `<p>${esc(m.text.trim()).replace(/\n/g, '<br>')}</p><p>Page: <a href="${esc(page)}">${esc(m.pageUrl)}</a>${
      m.recordRef ? `<br>Record: ${esc(m.recordRef)}` : ''
    }</p>`,
    idempotencyKey: `help_request:${task.id}`,
    links: { subjectType: 'task', subjectId: task.id },
  })
  return { taskId: task.id, emailed: r.status === 'sent' || r.status === 'suppressed_preview' }
}
