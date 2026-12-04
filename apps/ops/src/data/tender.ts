import 'server-only'
import { opsDb } from '@indus/ops-db'
import { cache } from 'react'
import { loadPlan, type LoadedPlan } from '../server/tenders/plan'

/**
 * The tender sections' read (S32, boards 172–176): the enquiry's tender row and its working-back plan computed
 * live (statuses from now; the stored rows are the hourly job's). React cache() so the header and the section
 * read it once per request.
 */
export interface TenderCockpit {
  enquiry: { id: string; ref: string; title: string; clientId: string | null; ownerId: string | null }
  tender: {
    id: string
    tenderRef: string
    version: number
    status: string
    buyerCompanyId: string | null
    buyerName: string | null
    submissionMethod: 'portal' | 'email' | 'hand_delivery'
    portalUrl: string | null
    issuedAt: Date | null
    tqDeadline: Date | null
    siteVisitAt: Date | null
    clarificationsCloseAt: Date | null
    closingAt: Date
    buyerTimezone: string
    bidValidityDays: number | null
    bidBondRequired: boolean
    bidBondPct: string | null
    bidBondAmount: string | null
    bidBondCurrency: string | null
    awardExpectedAt: Date | null
    portalRegistrationRequired: boolean
    submittedAt: Date | null
  }
  plan: LoadedPlan
}

async function load(ref: string): Promise<TenderCockpit | null> {
  const e = await opsDb.enquiry.findUnique({
    where: { ref },
    select: {
      id: true,
      ref: true,
      title: true,
      clientId: true,
      ownerId: true,
      tender: {
        select: {
          id: true,
          tenderRef: true,
          version: true,
          status: true,
          buyerCompanyId: true,
          buyerName: true,
          submissionMethod: true,
          portalUrl: true,
          issuedAt: true,
          tqDeadline: true,
          siteVisitAt: true,
          clarificationsCloseAt: true,
          closingAt: true,
          buyerTimezone: true,
          bidValidityDays: true,
          bidBondRequired: true,
          bidBondPct: true,
          bidBondAmount: true,
          bidBondCurrency: true,
          awardExpectedAt: true,
          portalRegistrationRequired: true,
          submittedAt: true,
        },
      },
    },
  })
  if (!e?.tender) return null
  const plan = await loadPlan(opsDb, e.tender.id, new Date())
  if (!plan) return null
  const t = e.tender
  return {
    enquiry: { id: e.id, ref: e.ref, title: e.title, clientId: e.clientId, ownerId: e.ownerId },
    tender: {
      ...t,
      bidBondPct: t.bidBondPct?.toString() ?? null,
      bidBondAmount: t.bidBondAmount?.toString() ?? null,
    },
    plan,
  }
}

export const getTenderCockpit = cache((ref: string) => load(ref))
