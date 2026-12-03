import 'server-only'
import { compare, pctLabel, type GuardCheck } from '@indus/ops-core'
import { opsDb } from '@indus/ops-db'
import type { Check } from '../assistant/types'
import { bankGateFor } from '../company/bank'
import { enquiryDenyList, scanClientBound } from '../identity/client-bound'
import { peek } from '../numbering/allocate'
import { getSettings } from '../settings/get'
import type { StoredGuard } from '../pricing/guard'
import type { QuotationDoc } from './document'

/**
 * The checks on a client quotation before it is sent (S17-T04/T05/T07; boards 106, 157, 161). Each is a line on the
 * #20 card; the hard blocks also disable Approve with their sentence: a supplier name, cost or margin on the PDF or
 * the email (deterministic hit), a template variable left empty, no company stamp without "Make without stamp", the
 * bank block not confirmed (open item 1), a client on credit hold without the Owner's acknowledgement, the
 * quotation numbers not seeded (S21), sales@ not live. Price guard warnings never block. Lines that name margins are
 * marked sensitive (a Helper without margins never sees them).
 */
export interface QuotationChecks {
  checks: (Check & { sensitive?: boolean; key: string })[]
  blocks: { key: string; text: string }[]
}

export const NUMBERING_UNSEEDED =
  'Numbering is not set up yet: confirm the next INDUS/Q in Settings › Numbering.'
/** S21-T03: the nightly continuity check found INDUS/Q used outside Operations at or above the next number. */
export const NUMBERING_OUT_OF_STEP =
  'INDUS/Q is out of step: a number at or above the next one was used outside Operations. Resolve it in Settings › Numbering first.'
export const WAITING_FOR_SALES =
  'Waiting for sales@: connect the mailbox before a client quotation can go.'

/** Every text the PDF prints: the document data's strings, in order. */
export function documentText(doc: Pick<QuotationDoc, 'data'>): string {
  const out: string[] = []
  const walk = (v: unknown) => {
    if (typeof v === 'string') out.push(v)
    else if (Array.isArray(v)) v.forEach(walk)
    else if (v && typeof v === 'object') Object.values(v).forEach(walk)
  }
  walk(doc.data)
  return out.join('\n')
}

export async function runQuotationChecks(
  quotationId: string,
  i: {
    doc: QuotationDoc
    email: {
      subject: string
      body: string
      missing: string[]
      inThread: boolean
      to: string | null
    }
    fileName: string
  }
): Promise<QuotationChecks> {
  const q = await opsDb.quotation.findUniqueOrThrow({
    where: { id: quotationId },
    select: {
      number: true,
      currency: true,
      enquiryId: true,
      vatTreatment: true,
      incoterm: true,
      incotermPlace: true,
      stampMode: true,
      approvedWithWarnings: true,
      priceGuard: true,
      creditHoldAckAt: true,
      validityRiskAckAt: true,
      validityMode: true,
      client: {
        select: {
          clientProfile: {
            select: { creditHold: true, creditHoldReason: true, creditHoldSince: true },
          },
        },
      },
      lines: {
        orderBy: { position: 'asc' },
        select: {
          lineNo: true,
          status: true,
          marginPct: true,
          floorException: true,
          floorApprovedById: true,
        },
      },
    },
  })
  const [[defaults], deny, bank, seeded, sales, approvers, sequence] = [
    await getSettings(['pricing.defaults'] as const),
    await enquiryDenyList(q.enquiryId),
    await bankGateFor('quotation', q.currency),
    q.number ? true : (await peek(opsDb, 'quotation')) !== null,
    await opsDb.mailbox.findFirst({
      where: { role: 'client' },
      orderBy: { createdAt: 'asc' },
      select: { status: true, address: true },
    }),
    await opsDb.user.findMany({ where: { role: 'owner' }, select: { id: true, initials: true } }),
    await opsDb.numberSequence.findUnique({
      where: { key: 'quotation' },
      select: { continuityStatus: true },
    }),
  ]
  const checks: QuotationChecks['checks'] = []
  const blocks: QuotationChecks['blocks'] = []
  const add = (
    key: string,
    label: string,
    status: Check['status'],
    detail?: string,
    sensitive = false
  ) =>
    checks.push({
      key,
      label,
      status,
      ...(detail ? { detail } : {}),
      ...(sensitive ? { sensitive } : {}),
    })
  const block = (key: string, text: string) => blocks.push({ key, text })

  // From sales@ in the client's thread.
  const live = sales?.status === 'live'
  if (!live) block('sales', WAITING_FOR_SALES)
  add(
    'thread',
    i.email.inThread
      ? 'From sales@ with the Owner’s signature, in the client’s thread'
      : `New thread to ${i.email.to ?? 'the client'} from sales@ (the enquiry’s thread is not in sales@)`,
    live ? (i.email.inThread ? 'pass' : 'warn') : 'fail',
    live ? undefined : 'Not live'
  )

  // No supplier names, costs or margins on the PDF, the email or the file name (ADR-13; a deterministic hit blocks).
  const text = `${documentText(i.doc)}\n${i.email.subject}\n${i.email.body}\n${i.fileName}`
  const scan = scanClientBound(text, deny)
  const margins = scan.money.filter((m) => m.kind === 'margin')
  if (scan.identity.length || margins.length) {
    const terms = [...new Set([...scan.identity, ...margins].map((h) => `“${h.term}”`))].slice(0, 3)
    const t = `A supplier name, cost or margin is on the quotation or email: ${terms.join(', ')}`
    add('identity', 'No supplier names, costs or margins on the PDF or email', 'fail', 'Found')
    block('identity', t)
  } else add('identity', 'No supplier names, costs or margins on the PDF or email', 'pass')

  // Margin per line (internal).
  const priced = q.lines.filter((l) => l.status === 'priced' && l.marginPct)
  if (priced.length) {
    const groups = new Map<string, number[]>()
    for (const l of priced) {
      const k = `${pctLabel(l.marginPct!.toString())}%`
      groups.set(k, [...(groups.get(k) ?? []), l.lineNo])
    }
    const floor = String(defaults.floorPct)
    const below = priced.filter((l) => compare(l.marginPct!.toString(), floor) < 0)
    const unapproved = below.filter((l) => !l.floorException)
    const who = (id: string | null) => approvers.find((a) => a.id === id)?.initials ?? 'the Owner'
    add(
      'margin',
      `Margin per line: ${[...groups.entries()].map(([k, n]) => (n.length > 2 ? `${n.length} at ${k}` : `line${n.length === 1 ? '' : 's'} ${n.join(', ')} at ${k}`)).join(', ')}${
        below.length
          ? ` (below floor approved ${
              below
                .filter((l) => l.floorException)
                .map((l) => who(l.floorApprovedById))
                .filter((v, j, a) => a.indexOf(v) === j)
                .join(', ') || '—'
            })`
          : ''
      }`,
      unapproved.length ? 'warn' : 'pass',
      unapproved.length
        ? `Line${unapproved.length === 1 ? '' : 's'} ${unapproved.map((l) => l.lineNo).join(', ')} below the ${floor}% floor without your decision`
        : undefined,
      true
    )
  }

  // The price guard's warnings (internal): shown, never blocking.
  const guard = q.priceGuard as unknown as StoredGuard | null
  for (const c of (guard?.checks ?? []).filter(
    (x: GuardCheck) => x.mark === 'warn' && x.key !== 'other_clients' && x.key !== 'history_jump'
  ))
    add(
      `guard:${c.key}:${c.lineNo ?? ''}`,
      c.text,
      c.key === 'supplier_validity' && (q.validityRiskAckAt || q.validityMode === 'per_line')
        ? 'pass'
        : 'warn',
      c.key === 'supplier_validity' && q.validityRiskAckAt
        ? 'Risk noted'
        : c.key === 'supplier_validity' && q.validityMode === 'per_line'
          ? 'Validity per line'
          : undefined,
      true
    )
  if (guard?.warnings && !q.approvedWithWarnings)
    add(
      'guard',
      `Price guard: ${guard.warnings} warning${guard.warnings === 1 ? '' : 's'} not yet approved`,
      'warn',
      undefined,
      true
    )

  // VAT treatment.
  const place = [q.incoterm, q.incotermPlace].filter(Boolean).join(' ')
  add(
    'vat',
    q.vatTreatment === 'local_standard'
      ? `VAT 5% local supply${place ? ` ${place}` : ''}`
      : q.vatTreatment === 'mixed'
        ? 'VAT mixed: goods 0%, local services 5%'
        : 'Zero-rated export',
    'pass'
  )

  // Payment terms against the client's RFQ.
  for (const d of i.doc.terms.differs) add(`terms:${d}`, d, 'warn')

  // Lines without a price.
  const toFollow = q.lines.filter((l) => l.status === 'price_to_follow').map((l) => l.lineNo)
  const notQuoted = q.lines.filter((l) => l.status === 'not_quoted').map((l) => l.lineNo)
  if (toFollow.length)
    add(
      'to_follow',
      `Line${toFollow.length === 1 ? '' : 's'} ${toFollow.join(', ')} shown as “Price to follow”`,
      'pass'
    )
  if (notQuoted.length)
    add(
      'not_quoted',
      `Line${notQuoted.length === 1 ? '' : 's'} ${notQuoted.join(', ')} shown as “Not quoted” with the reason`,
      'pass'
    )

  // Template variables.
  if (i.email.missing.length) {
    const t = `The cover email is missing ${i.email.missing.join(', ')}.`
    add('template', 'Cover email complete', 'fail', 'Missing a value')
    block('template', t)
  } else add('template', 'Cover email complete', 'pass')

  // Stamp.
  if (!i.doc.stampOnFile && q.stampMode !== 'no_stamp') {
    const t =
      'No company stamp on file. Upload it in Settings › Company, or make this quotation without a stamp.'
    add('stamp', 'Company stamp', 'fail', 'Not on file')
    block('stamp', t)
  } else
    add(
      'stamp',
      q.stampMode === 'no_stamp' ? 'Made without stamp (your choice)' : 'Signature and stamp',
      'pass'
    )

  // Bank block (open item 1).
  if (!bank.allowed) {
    add('bank', 'Bank details on the quotation', 'fail', 'Not confirmed')
    block('bank', bank.reason)
  } else add('bank', 'Bank details confirmed', 'pass')

  // Credit hold.
  const p = q.client?.clientProfile
  if (p?.creditHold) {
    if (q.creditHoldAckAt) add('credit', 'Client on credit hold: you chose to send anyway', 'warn')
    else {
      const t = `Client is on credit hold${p.creditHoldSince ? ` since ${p.creditHoldSince.toISOString().slice(0, 10)}` : ''}${p.creditHoldReason ? `: ${p.creditHoldReason}` : ''}.`
      add('credit', 'Credit hold', 'fail', 'On hold')
      block('credit', t)
    }
  }

  // Numbering (S21 seeds the quotation sequence).
  if (!seeded) {
    add('numbering', 'Quotation number', 'fail', 'Not seeded yet')
    block('numbering', NUMBERING_UNSEEDED)
  } else if (!q.number && sequence?.continuityStatus === 'out_of_step') {
    add('numbering', 'Quotation number', 'fail', 'Out of step')
    block('numbering', NUMBERING_OUT_OF_STEP)
  } else
    add(
      'numbering',
      q.number ? `Numbered ${q.number}` : 'Number allocated when you approve',
      'pass'
    )

  return { checks, blocks }
}
