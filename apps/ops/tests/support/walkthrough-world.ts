import { opsDb as db } from '@indus/ops-db'

/**
 * S35 · a running first-hour walk-through on the local database: the latest client enquiry email in the last 90
 * days is the picked one, with a dry-run enquiry of its own; the first-day guide is not dismissed. Ops_app cannot
 * delete enquiries or walk-throughs, so clearing archives the walk-through and closes its enquiry.
 */
export interface SeededWalkthrough {
  messageId: string
  enquiryId: string
  ref: string
}

const owner = () =>
  db.user.findFirstOrThrow({ where: { role: 'owner', status: 'active' }, select: { id: true } })

export async function seedWalkthrough(): Promise<SeededWalkthrough> {
  await db.settingsEntry.update({
    where: { key: 'onboarding.first_hour_dismissed' },
    data: { value: { dismissed: false } },
  })
  await db.walkthrough.updateMany({ where: { archivedAt: null }, data: { archivedAt: new Date() } })
  const [m] = await db.$queryRaw<Array<{ id: string }>>`
    SELECT m.id FROM ops.mail_message m JOIN ops.mailbox mb ON mb.id = m."mailboxId"
     WHERE mb.role = 'client' AND m.direction = 'inbound' AND m.classification = 'client_enquiry'
       AND m."sentAt" > now() - interval '90 days'
     ORDER BY m."sentAt" DESC LIMIT 1`
  if (!m) throw new Error('No client enquiry email in the local database to walk through.')
  const ref = `ENQ-2099-${String(Date.now()).slice(-6)}`
  const e = await db.enquiry.create({
    data: {
      ref,
      title: 'Walk-through enquiry',
      receivedVia: 'email',
      receivedAt: new Date(),
      isDryRun: true,
    },
    select: { id: true },
  })
  await db.walkthrough.upsert({
    where: { messageId: m.id },
    create: { messageId: m.id, enquiryId: e.id, startedById: (await owner()).id },
    update: { enquiryId: e.id, archivedAt: null, createdAt: new Date() },
  })
  return { messageId: m.id, enquiryId: e.id, ref }
}

export async function clearWalkthrough(seeded: SeededWalkthrough | null): Promise<void> {
  await db.walkthrough.updateMany({ where: { archivedAt: null }, data: { archivedAt: new Date() } })
  if (seeded)
    await db.enquiry.updateMany({
      where: { id: seeded.enquiryId, closedAt: null },
      data: { closedReason: 'other', closeNote: 'test', closedAt: new Date() },
    })
}
