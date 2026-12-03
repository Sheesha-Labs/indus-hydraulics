import 'server-only'
import { lineCoverage, suggestedFollowUpKind, type LineCoverage } from '@indus/ops-core'
import { opsDb } from '@indus/ops-db'
import { toFollowLines, type ToFollowLine } from '../server/quotation/partial'

/**
 * Boards 158 and 170 (S23-T03). The partial panel on the Quotation tab: the draft's lines without a price, who is
 * late with them (an internal screen: supplier names allowed, never on the client document) and the client's
 * preference for the rest. The Overview's coverage: "11 of 12 quoted · 1 to follow", each line's clock and what
 * can be done when a price is in or the clock runs out.
 */
export type Preference = 'supplementary' | 'revision' | 'ask_each_time'

export interface PartialPanel {
  enquiryRef: string
  clientId: string | null
  priced: number
  total: number
  toFollow: Array<{ lineNo: number; description: string; late: string[] }>
  deadline: string | null
  daysPastDeadline: number | null
  preference: Preference
}

export async function getPartialPanel(enquiryRef: string, now = new Date()): Promise<PartialPanel | null> {
  const e = await opsDb.enquiry.findUnique({
    where: { ref: enquiryRef },
    select: {
      ref: true,
      deadline: true,
      clientId: true,
      client: { select: { clientProfile: { select: { partialFollowUp: true } } } },
      quotations: {
        where: { status: { in: ['draft', 'awaiting_approval'] }, number: null },
        orderBy: { createdAt: 'desc' },
        take: 1,
        select: {
          lines: {
            orderBy: { position: 'asc' },
            select: {
              lineNo: true,
              description: true,
              status: true,
              enquiryLine: {
                select: {
                  rfqLines: {
                    where: { droppedAt: null, rfq: { status: 'sent' } },
                    select: {
                      rfq: {
                        select: {
                          recipients: {
                            where: { removedAt: null, status: { in: ['sent', 'opened', 'no_reply', 'auto_reply'] } },
                            select: { supplier: { select: { name: true } } },
                          },
                        },
                      },
                    },
                  },
                },
              },
            },
          },
        },
      },
    },
  })
  const q = e?.quotations[0]
  if (!e || !q) return null
  const missing = q.lines.filter((l) => l.status === 'price_to_follow')
  const days = e.deadline ? Math.floor((now.getTime() - e.deadline.getTime()) / 86_400_000) : null
  return {
    enquiryRef: e.ref,
    clientId: e.clientId,
    priced: q.lines.filter((l) => l.status === 'priced').length,
    total: q.lines.filter((l) => l.status !== 'not_quoted').length,
    toFollow: missing.map((l) => ({
      lineNo: l.lineNo,
      description: l.description,
      late: [
        ...new Set(
          (l.enquiryLine?.rfqLines ?? []).flatMap((r) => r.rfq.recipients.map((x) => x.supplier.name))
        ),
      ],
    })),
    deadline: e.deadline?.toISOString().slice(0, 10) ?? null,
    daysPastDeadline: days !== null && days > 0 ? days : null,
    preference: (e.client?.clientProfile?.partialFollowUp ?? 'supplementary') as Preference,
  }
}

export interface CoverageView {
  enquiryRef: string
  coverage: LineCoverage
  quotation: { number: string | null; sentAt: string } | null
  lines: ToFollowLine[]
  preference: Preference
  suggested: 'supplementary' | 'revision' | null
}

export async function getCoverage(enquiryRef: string, now = new Date()): Promise<CoverageView | null> {
  const e = await opsDb.enquiry.findUnique({
    where: { ref: enquiryRef },
    select: {
      id: true,
      ref: true,
      client: { select: { clientProfile: { select: { partialFollowUp: true } } } },
      lines: {
        where: { cancelledAt: null, status: { not: 'cancelled' } },
        select: { no: true, status: true },
      },
      quotations: {
        where: { sentAt: { not: null }, kind: { in: ['standard', 'revision'] }, supersededBy: null },
        orderBy: { sentAt: 'desc' },
        take: 1,
        select: { number: true, sentAt: true },
      },
    },
  })
  const q = e?.quotations[0]
  if (!e || !q?.sentAt) return null
  const statuses = e.lines.map((l) => ({
    lineNo: l.no,
    status:
      l.status === 'to_follow'
        ? ('to_follow' as const)
        : l.status === 'quoted'
          ? ('quoted' as const)
          : ('not_quoted' as const),
  }))
  const lines = await toFollowLines(e.id, now)
  if (!lines.length) return null
  const preference = (e.client?.clientProfile?.partialFollowUp ?? 'supplementary') as Preference
  return {
    enquiryRef: e.ref,
    coverage: lineCoverage(statuses),
    quotation: { number: q.number, sentAt: q.sentAt.toISOString().slice(0, 10) },
    lines,
    preference,
    suggested: suggestedFollowUpKind(preference),
  }
}
