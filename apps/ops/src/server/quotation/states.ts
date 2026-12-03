import 'server-only'
import type { GuardCheck } from '@indus/ops-core'
import { opsDb } from '@indus/ops-db'
import type { StoredGuard } from '../pricing/guard'
import { NUMBERING_UNSEEDED, WAITING_FOR_SALES } from './checks'
import type { QuotationDoc } from './document'

/**
 * The states that stop or change a quotation (S17-T07, board 161 and the outline's additions), each with one banner
 * and one recovery: send failed (never retried after approval), the PDF not made, the bank block unconfirmed (open
 * item 1), numbering unseeded (S21), no stamp, a client on credit hold, the cover template missing, sales@ not live,
 * supplier prices lapsing before ours, FX moved. Ordered most severe first; a page shows one banner and "+n more"
 * (C23). The same conditions are hard blocks in runQuotationChecks where they must stop the send.
 */
export type StateKey =
  | 'send_failed'
  | 'render_failed'
  | 'bank'
  | 'numbering'
  | 'stamp'
  | 'credit'
  | 'template'
  | 'sales'
  | 'validity'
  | 'fx'

export interface QuotationState {
  key: StateKey
  tone: 'bad' | 'warn' | 'info'
  title: string
  text: string
  /** The one recovery: a link or a named action the page binds. */
  action:
    | { kind: 'link'; label: string; href: string }
    | { kind: 'resend'; label: string; outboundId: string }
    | { kind: 'no_stamp'; label: string }
    | { kind: 'ack_credit'; label: string }
    | { kind: 'validity'; label: string; shortenTo: string }
    | null
}

const DAY = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' })

export async function quotationStates(
  quotationId: string,
  doc: Pick<QuotationDoc, 'seeded' | 'bankConfirmed' | 'stampOnFile'>
): Promise<QuotationState[]> {
  const q = await opsDb.quotation.findUniqueOrThrow({
    where: { id: quotationId },
    select: {
      number: true,
      stampMode: true,
      creditHoldAckAt: true,
      validityRiskAckAt: true,
      validityMode: true,
      priceGuard: true,
      enquiry: { select: { ref: true } },
      client: {
        select: {
          clientProfile: {
            select: { creditHold: true, creditHoldReason: true, creditHoldSince: true },
          },
        },
      },
    },
  })
  const [outbound, template, sales, fxCard] = [
    await opsDb.outboundEmail.findFirst({
      where: { kind: 'quotation', subjectType: 'quotation', subjectId: quotationId },
      orderBy: { createdAt: 'desc' },
      select: { id: true, status: true, failureReason: true },
    }),
    await opsDb.emailTemplate.findUnique({
      where: { key: 'quotation_cover' },
      select: { id: true },
    }),
    await opsDb.mailbox.findFirst({
      where: { role: 'client' },
      orderBy: { createdAt: 'asc' },
      select: { status: true },
    }),
    await opsDb.assistantAction.findFirst({
      where: {
        actionKey: 'price_quotation',
        subjectId: quotationId,
        state: { in: ['proposed', 'later'] },
        idempotencyKey: { contains: ':fx:' },
      },
      orderBy: { createdAt: 'desc' },
      select: { ref: true, headline: true },
    }),
  ]
  const out: QuotationState[] = []
  const ref = q.enquiry.ref
  if (outbound?.status === 'failed')
    out.push({
      key: 'send_failed',
      tone: 'bad',
      title: `Not sent · ${q.number ?? 'the quotation'}`,
      text: `Gmail returned “${outbound.failureReason ?? 'an error'}”. Never retried automatically after approval.`,
      action: { kind: 'resend', label: 'Send it again', outboundId: outbound.id },
    })
  if (outbound?.status === 'held' && outbound.failureReason === 'render_failed')
    out.push({
      key: 'render_failed',
      tone: 'bad',
      title: 'The PDF could not be made.',
      text: 'The email is held and will not leave without its PDF. Undo the send card to return the quotation to draft.',
      action: { kind: 'link', label: 'Open the send card', href: `/review/quotation/${ref}` },
    })
  if (!doc.bankConfirmed)
    out.push({
      key: 'bank',
      tone: 'warn',
      title: 'Bank details on client documents are awaiting confirmation.',
      text: 'Confirm the bank block from your own Zoho estimate before a quotation can be approved.',
      action: {
        kind: 'link',
        label: 'Settings › Company documents',
        href: '/settings/bank-accounts',
      },
    })
  if (!doc.seeded && !q.number)
    out.push({
      key: 'numbering',
      tone: 'info',
      title: 'Not numbered yet.',
      text: NUMBERING_UNSEEDED,
      action: { kind: 'link', label: 'Settings › Numbering', href: '/settings/numbering' },
    })
  if (!doc.stampOnFile && q.stampMode !== 'no_stamp')
    out.push({
      key: 'stamp',
      tone: 'warn',
      title: 'No company stamp on file.',
      text: 'Upload it in Settings › Company, or make this quotation without a stamp.',
      action: { kind: 'no_stamp', label: 'Make without stamp' },
    })
  const p = q.client?.clientProfile
  if (p?.creditHold && !q.creditHoldAckAt)
    out.push({
      key: 'credit',
      tone: 'warn',
      title: `Client is on credit hold${p.creditHoldSince ? ` since ${DAY.format(p.creditHoldSince)}` : ''}.`,
      text: p.creditHoldReason ?? 'The client record has a credit hold.',
      action: { kind: 'ack_credit', label: 'Send although the client is on credit hold' },
    })
  if (!template)
    out.push({
      key: 'template',
      tone: 'warn',
      title: 'The cover email template is missing.',
      text: 'Add the quotation cover email in Settings › Templates.',
      action: { kind: 'link', label: 'Settings › Templates', href: '/settings/templates' },
    })
  if (sales?.status !== 'live')
    out.push({
      key: 'sales',
      tone: 'warn',
      title: 'Waiting for sales@.',
      text: WAITING_FOR_SALES,
      action: { kind: 'link', label: 'Settings › Mailboxes', href: '/settings/mailboxes' },
    })
  const guard = q.priceGuard as unknown as StoredGuard | null
  const lapse = guard?.checks.find(
    (c: GuardCheck) => c.key === 'supplier_validity' && c.mark === 'warn'
  )
  // S23-T05: validity per line also answers the lapse (each line prints its supplier's date).
  if (lapse && !q.validityRiskAckAt && q.validityMode !== 'per_line') {
    const lapsing = await opsDb.quotationLine.findMany({
      where: { quotationId, status: 'priced' },
      select: { sourceQuoteLine: { select: { quote: { select: { validUntil: true } } } } },
    })
    const first = lapsing
      .map((l) => l.sourceQuoteLine?.quote.validUntil)
      .filter((d): d is Date => !!d)
      .sort((a, b) => a.getTime() - b.getTime())[0]
    out.push({
      key: 'validity',
      tone: 'warn',
      title: 'Supplier prices lapse before ours.',
      text: `${lapse.text}. Ask the supplier to extend on Validity and FX, shorten our validity, or send as is.`,
      action: first
        ? {
            kind: 'validity',
            label: `Shorten our validity to ${DAY.format(first)}`,
            shortenTo: first.toISOString().slice(0, 10),
          }
        : { kind: 'link', label: 'Validity and FX', href: `/enquiries/${ref}/compare/validity` },
    })
  }
  if (fxCard)
    out.push({
      key: 'fx',
      tone: 'warn',
      title: 'FX moved.',
      text: fxCard.headline,
      action: { kind: 'link', label: 'Reprice or keep', href: `/review?card=${fxCard.ref}` },
    })
  return out
}
