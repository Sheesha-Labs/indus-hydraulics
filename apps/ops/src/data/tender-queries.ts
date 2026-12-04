import 'server-only'
import {
  tqDeadlineState,
  tqOriginLabel,
  type TqDeadlineState,
  type TqOrigin,
} from '@indus/ops-core'
import { opsDb } from '@indus/ops-db'
import { cache } from 'react'

/** Board 174's read (S32-T03): the TQ log, the lines a TQ can be on and the TQ deadline's state. */
export interface TqRow {
  id: string
  ref: string
  version: number
  lineNo: number | null
  question: string
  origin: TqOrigin
  originLabel: string
  supplierShort: string | null
  raisedAt: Date
  postedAt: Date | null
  answeredAt: Date | null
  answer: string | null
  effectNote: string | null
  status: 'draft' | 'posted' | 'answered' | 'pending'
  channel: string
  buyerText: string | null
  blocked: string | null
}

export interface TenderQueriesView {
  enquiryRef: string
  tenderRef: string
  tenderStatus: string
  tqDeadline: Date | null
  deadline: TqDeadlineState
  rows: TqRow[]
  lines: Array<{ id: string; no: number; description: string }>
}

async function load(ref: string, now: Date): Promise<TenderQueriesView | null> {
  const e = await opsDb.enquiry.findUnique({
    where: { ref },
    select: {
      ref: true,
      lines: {
        where: { cancelledAt: null },
        orderBy: { no: 'asc' },
        select: { id: true, no: true, description: true },
      },
      tender: {
        select: {
          tenderRef: true,
          status: true,
          tqDeadline: true,
          queries: {
            orderBy: { ref: 'asc' },
            select: {
              id: true,
              ref: true,
              version: true,
              origin: true,
              fromSupplierId: true,
              question: true,
              status: true,
              channel: true,
              raisedAt: true,
              postedAt: true,
              answeredAt: true,
              answer: true,
              effectNote: true,
              buyerFormatText: true,
              identifierCheck: true,
              line: { select: { no: true } },
            },
          },
        },
      },
    },
  })
  if (!e?.tender) return null
  const supplierIds = [
    ...new Set(e.tender.queries.map((q) => q.fromSupplierId).filter((x): x is string => !!x)),
  ]
  const suppliers = supplierIds.length
    ? new Map(
        (
          await opsDb.company.findMany({
            where: { id: { in: supplierIds } },
            select: { id: true, name: true },
          })
        ).map((c) => [c.id, c.name])
      )
    : new Map<string, string>()
  return {
    enquiryRef: e.ref,
    tenderRef: e.tender.tenderRef,
    tenderStatus: e.tender.status,
    tqDeadline: e.tender.tqDeadline,
    deadline: tqDeadlineState(e.tender.tqDeadline, now),
    lines: e.lines,
    rows: e.tender.queries.map((q) => {
      const name = q.fromSupplierId ? (suppliers.get(q.fromSupplierId) ?? null) : null
      const check = q.identifierCheck as { blocked?: string } | null
      return {
        id: q.id,
        ref: q.ref,
        version: q.version,
        lineNo: q.line?.no ?? null,
        question: q.question,
        origin: q.origin,
        originLabel: tqOriginLabel(q.origin, name),
        supplierShort: name ? name.split(/\s+/).slice(0, 2).join(' ') : null,
        raisedAt: q.raisedAt,
        postedAt: q.postedAt,
        answeredAt: q.answeredAt,
        answer: q.answer,
        effectNote: q.effectNote,
        status: q.status,
        channel: q.channel,
        buyerText: q.buyerFormatText,
        blocked: check?.blocked ?? null,
      }
    }),
  }
}

export const getTenderQueries = cache((ref: string) => load(ref, new Date()))
