import 'server-only'
import { fmtDayMonth, tenderBanner, type TenderBanner } from '@indus/ops-core'
import { opsDb } from '@indus/ops-db'
import { cache } from 'react'
import { getSetting } from '../server/settings/get'

/** The one banner under the tender header (S32-T06, board 177; C23), from what holds now. */
async function load(ref: string, now: Date): Promise<TenderBanner | null> {
  const t = await opsDb.tender.findFirst({
    where: { enquiry: { ref } },
    select: {
      id: true,
      enquiryId: true,
      status: true,
      closingAt: true,
      bidBondRequired: true,
      bidBondRef: true,
      portalRegistrationRequired: true,
      addenda: { orderBy: { no: 'desc' }, take: 1, select: { receivedAt: true, no: true, summary: true, changes: true } },
      queries: { where: { origin: 'buyer', status: { not: 'answered' } }, orderBy: { raisedAt: 'desc' }, take: 1, select: { raisedAt: true } },
    },
  })
  if (!t) return null
  const hours = await getSetting('tenders')
    .then((s) => s.closingDayAlertHours)
    .catch(() => 24)
  const left = (t.closingAt.getTime() - now.getTime()) / 3_600_000
  const [missing, registration] = await Promise.all([
    t.status === 'preparing' && left > 0 && left <= hours
      ? opsDb.bidPackItem.findMany({
          where: { tenderId: t.id, required: true, status: { in: ['missing', 'in_progress'] } },
          orderBy: { position: 'asc' },
          select: { label: true },
        })
      : Promise.resolve([]),
    t.portalRegistrationRequired
      ? opsDb.task.count({ where: { enquiryId: t.enquiryId, kind: 'register_portal', status: 'open' } })
      : Promise.resolve(0),
  ])
  const add = t.addenda[0]
  const recent = add && now.getTime() - add.receivedAt.getTime() < 48 * 3_600_000
  return tenderBanner({
    closingMissing: missing.map((m) => m.label),
    hoursToClose: left,
    clarification: t.status === 'clarification_requested' ? { replyBy: t.queries[0] ? fmtDayMonth(new Date(t.queries[0].raisedAt.getTime() + 2 * 86_400_000)) : null } : null,
    addendum: recent ? ((add.changes as { sentence?: string } | null)?.sentence ?? `Addendum ${add.no} · ${add.summary}`) : null,
    portalRegistrationRequired: t.status === 'preparing' && registration > 0,
    bidBondOutstanding: t.status === 'preparing' && t.bidBondRequired && !t.bidBondRef,
  })
}

export const getTenderBanner = cache((ref: string) => load(ref, new Date()))
