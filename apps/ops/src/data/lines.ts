import 'server-only'
import { detectNoSource, formatDecimal, LINE_STATUS_WORD } from '@indus/ops-core'
import { opsDb } from '@indus/ops-db'

/**
 * The Lines tab (S16-T05, boards 164 and 169): each line with its group and a status chip (Quoted · n, No source
 * found, Regretted · reason, Not quoted …), the summary "n of m have a source or a decision · k needs you", and for
 * the selected no-source line the panel: who was asked and what came of it, what research found, and the ways out.
 * One statement for the enquiry, one for the research sweeps.
 */
export interface LineRowView {
  id: string
  no: number
  description: string
  qty: string
  group: string
  chip: { label: string; tone: 'ok' | 'warn' | 'bad' | 'n' | 'acc' }
  noSource: boolean
  /** S29 (164): the part behind the line, for the Quick look. */
  part: { id: string; partNo: string } | null
}

export interface NoSourcePanelView {
  lineId: string
  no: number
  title: string
  asked: number
  quoted: number
  outcomes: { supplier: string; text: string; tone: 'n' | 'warn' }[]
  research: { text: string; href: string } | null
  suggestAskClient: boolean
  researchHref: string | null
}

export interface LinesView {
  rows: LineRowView[]
  summary: string
  panel: NoSourcePanelView | null
}

const MAX_CHASERS = 3
const DAY = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' })
const REGRET: Record<string, string> = {
  not_our_range: 'not our range',
  no_source_found: 'no source found',
  obsolete: 'obsolete',
  client_dropped: 'client dropped it',
  deadline_too_short: 'deadline too short',
  client_unresponsive: 'client unresponsive',
  other: 'other',
}

export async function getLines(ref: string, selectedNo: number | null): Promise<LinesView | null> {
  const e = await opsDb.enquiry.findUnique({
    where: { ref },
    select: {
      id: true,
      lines: {
        where: { status: { not: 'cancelled' } },
        orderBy: { no: 'asc' },
        select: {
          id: true,
          no: true,
          description: true,
          qty: true,
          status: true,
          regretReason: true,
          part: { select: { id: true, partNo: true } },
          requestedMake: true,
          clientPartNo: true,
          tradeGroupId: true,
          tradeGroup: { select: { name: true } },
          selections: { where: { isCurrent: true }, select: { id: true } },
          quoteLines: {
            where: { quote: { status: 'confirmed' } },
            select: { quote: { select: { supplierId: true } } },
          },
          rfqLines: {
            where: { droppedAt: null, rfq: { status: { not: 'withdrawn' } } },
            select: {
              rfq: {
                select: {
                  ref: true,
                  recipients: {
                    where: { status: { notIn: ['draft', 'awaiting_approval'] } },
                    select: {
                      status: true,
                      chasersSent: true,
                      repliedAt: true,
                      lastChasedAt: true,
                      supplier: { select: { name: true } },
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
  if (!e) return null
  const groups = [...new Set(e.lines.map((l) => l.tradeGroupId).filter((g): g is string => !!g))]
  const sweeps = groups.length
    ? await opsDb.researchSweep.findMany({
        where: { enquiryId: e.id, tradeGroupId: { in: groups } },
        select: { tradeGroupId: true, status: true, candidatesFound: true, region: true },
      })
    : []
  const researchOf = (g: string | null) => {
    const s = sweeps.filter((x) => x.tradeGroupId === g)
    if (!s.length) return null
    return {
      finished: s.every((x) => ['done', 'failed', 'stopped', 'budget_reached', 'skipped_cached'].includes(x.status)),
      candidates: s.reduce((n, x) => n + x.candidatesFound, 0),
      regions: s.length,
    }
  }
  const rows = e.lines.map((l) => {
    const quoted = new Set(l.quoteLines.map((q) => q.quote.supplierId)).size
    const asked = l.rfqLines.flatMap((r) => r.rfq.recipients)
    const research = researchOf(l.tradeGroupId)
    const verdict = detectNoSource({ quotes: quoted, asked, research, maxChasers: MAX_CHASERS })
    const noSource = l.status === 'no_source' || (l.status === 'sourcing' && verdict.noSource)
    const chip: LineRowView['chip'] =
      l.status === 'regretted'
        ? { label: `Regretted${l.regretReason ? ` · ${REGRET[l.regretReason]}` : ''}`, tone: 'n' }
        : l.status === 'not_quoted'
          ? { label: 'Not quoted', tone: 'n' }
          : noSource
            ? { label: 'No source found', tone: 'bad' }
            : quoted
              ? { label: `Quoted · ${quoted}`, tone: 'ok' }
              : l.status === 'held'
                ? { label: 'Held', tone: 'warn' }
                : { label: LINE_STATUS_WORD[l.status], tone: 'n' }
    return { l, quoted, asked, research, noSource, row: {
      id: l.id,
      no: l.no,
      description: l.description,
      qty: formatDecimal(l.qty.toString(), 0).digits,
      group: l.tradeGroup?.name ?? '—',
      chip,
      noSource,
      part: l.part,
    } }
  })
  const decided = rows.filter(
    (r) => r.quoted > 0 || r.l.selections.length > 0 || ['regretted', 'not_quoted', 'to_follow'].includes(r.l.status)
  ).length
  const needs = rows.filter((r) => r.noSource).length
  const pick =
    rows.find((r) => r.l.no === selectedNo && r.noSource) ?? (selectedNo === null ? rows.find((r) => r.noSource) : undefined)
  const panel: NoSourcePanelView | null = pick
    ? {
        lineId: pick.l.id,
        no: pick.l.no,
        title: `${pick.l.description} · ${formatDecimal(pick.l.qty.toString(), 0).digits}`,
        asked: pick.asked.length,
        quoted: pick.quoted,
        outcomes: pick.asked.map((a) => ({
          supplier: a.supplier.name,
          text:
            a.status === 'regretted'
              ? `Regretted${a.repliedAt ? ` ${DAY.format(a.repliedAt)}` : ''}`
              : `No reply${a.chasersSent ? ` · chased ${a.chasersSent} time${a.chasersSent === 1 ? '' : 's'}` : ''}`,
          tone: a.status === 'regretted' ? 'n' : 'warn',
        })),
        research: pick.research
          ? {
              text: `Searched ${pick.research.regions} region${pick.research.regions === 1 ? '' : 's'}; ${pick.research.candidates ? `${pick.research.candidates} candidates` : 'no supplier found'}`,
              href: `/enquiries/${ref}/suppliers/research/${pick.l.tradeGroupId}`,
            }
          : null,
        suggestAskClient: !pick.l.requestedMake && !pick.l.clientPartNo,
        researchHref: pick.l.tradeGroupId ? `/enquiries/${ref}/suppliers/research/${pick.l.tradeGroupId}` : null,
      }
    : null
  return {
    rows: rows.map((r) => r.row),
    summary: `${decided} of ${rows.length} have a source or a decision${needs ? ` · ${needs} need${needs === 1 ? 's' : ''} you` : ''}`,
    panel,
  }
}

/** The "Change lines" form on the Lines tab (S14-T03 wiring): the live lines and the trade groups to add into. */
export interface ChangeLinesForm {
  enquiryId: string
  lines: Array<{
    id: string
    no: number
    description: string
    qty: string
    uom: string
    specNotes: string | null
  }>
  groups: Array<{ id: string; name: string }>
}

export async function getChangeLinesForm(ref: string): Promise<ChangeLinesForm | null> {
  const e = await opsDb.enquiry.findUnique({
    where: { ref },
    select: {
      id: true,
      lines: {
        where: { cancelledAt: null, status: { notIn: ['cancelled', 'regretted'] } },
        orderBy: { no: 'asc' },
        select: { id: true, no: true, description: true, qty: true, uom: true, specNotes: true },
      },
      tradeGroups: { orderBy: { name: 'asc' }, select: { id: true, name: true } },
    },
  })
  if (!e) return null
  return {
    enquiryId: e.id,
    lines: e.lines.map((l) => ({ ...l, qty: l.qty.toString() })),
    groups: e.tradeGroups,
  }
}
