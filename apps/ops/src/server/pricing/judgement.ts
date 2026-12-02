import 'server-only'
import {
  alternativeOptions,
  belowFloorOptions,
  clientPayDays,
  creditOptions,
  discountOptions,
  formatDecimal,
  mul,
  targetOptions,
  toDecimalString,
  type Fixed,
  type JudgementEffect,
  type JudgementKind,
  type JudgementOption,
  type RoundingRule,
} from '@indus/ops-core'
import { opsDb, type $Enums, type Prisma } from '@indus/ops-db'
import { SafeError } from '../../lib/safe-message'
import { actionRequestEvent, requestActionQuietly } from '../assistant/request'
import type { ActionRequest, Check, EffectEvent } from '../assistant/types'
import { writeTracked } from '../assistant/write-tracked'
import { clientThread } from '../enquiry/client-thread'
import { replySubject } from '../mail/reply'
import { pricingSettings } from './inputs'
import { repriceLineIn } from './reprice-line'

/**
 * Judgement calls (S17-T06, board 107) as #19's `judge` cards. A person asks for one from Pricing (or, from S22,
 * the client-reply classifier does); the card shows the options with their computed consequences, a client email as
 * evidence when there is one, the checks, and a confidence computed from where the decisive figure came from (a
 * client email is Likely; our own documents are Sure). Deciding applies the option's effect in one transaction:
 * reprice a line or lines, draft a reply to the client (a Draft-and-ask card in the client's thread, never sent on its
 * own), ask the supplier for a better price (#S16 negotiate card), change the client's payment terms, or print an
 * alternative as a deviation. Every decision is also a preference signal (margin habit) for the learner.
 */
export interface JudgementHint {
  value?: string
  note?: string
  evidenceMessageId?: string
  asked?: string
  offered?: string
}

export interface ReplyTarget {
  threadId: string
  mailboxId: string
  mailboxAddress: string
  to: string
  subject: string
  salutation: string
}

export interface JudgementIn {
  mode: 'judge'
  quotationId: string
  version: number
  enquiryRef: string
  number: string | null
  currency: string
  kind: JudgementKind
  lineNo: number | null
  headline: string
  reasons: string[]
  checks: Check[]
  confidence: $Enums.Confidence
  unsure: string | null
  options: JudgementOption[]
  evidence: { from: string; at: string; excerpt: string; href: string } | null
  reply: ReplyTarget | null
  clientId: string | null
  tradeId: string | null
}

export async function requestJudgement(i: {
  quotationId: string
  enquiryId: string
  kind: JudgementKind
  enquiryLineId: string | null
  hint: JudgementHint
  by: { id: string }
}): Promise<void> {
  const ok = await requestActionQuietly({
    actionKey: 'price_quotation',
    subjectType: 'quotation',
    subjectId: i.quotationId,
    enquiryId: i.enquiryId,
    trigger: 'pricing.judgement',
    origin: 'manual',
    sourceVersion: `judge:${i.kind}:${i.enquiryLineId ?? '_'}@${Date.now()}`,
    hint: JSON.stringify(i.hint).slice(0, 1_000),
    requestedById: i.by.id,
  })
  if (!ok) throw new SafeError('The decision card could not be prepared; try again in a moment.')
}

const d4 = (v: Prisma.Decimal | null | undefined) => (v ? v.toDecimalPlaces(4).toString() : null)
const DAY = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric',
  month: 'short',
  timeZone: 'Asia/Dubai',
})

export async function judgementInput(request: ActionRequest): Promise<JudgementIn> {
  const [, kindRaw, lineRaw] = String(request.sourceVersion).split('@')[0]!.split(':')
  const kind = kindRaw as JudgementKind
  const hint = (() => {
    try {
      return JSON.parse(request.hint ?? '{}') as JudgementHint
    } catch {
      return {} as JudgementHint
    }
  })()
  const s = await pricingSettings()
  const q = await opsDb.quotation.findUniqueOrThrow({
    where: { id: request.subjectId },
    select: {
      id: true,
      version: true,
      number: true,
      currency: true,
      roundingRule: true,
      sellTotalAed: true,
      landedTotalAed: true,
      fxRateToAed: true,
      clientId: true,
      enquiry: { select: { id: true, ref: true } },
      client: {
        select: {
          name: true,
          clientProfile: { select: { paymentTermsText: true, usualPaymentDelayDays: true } },
        },
      },
      lines: {
        orderBy: { position: 'asc' },
        select: {
          lineNo: true,
          enquiryLineId: true,
          status: true,
          qty: true,
          rate: true,
          costUnitQuote: true,
          marginPct: true,
          enquiryLine: {
            select: { requestedMake: true, tradeGroup: { select: { tradeId: true } } },
          },
          sourceQuoteLine: {
            select: {
              id: true,
              offeredMake: true,
              quote: { select: { supplier: { select: { name: true } } } },
            },
          },
        },
      },
    },
  })
  const rule = (q.roundingRule ?? null) as RoundingRule | null
  const priced = q.lines.filter((l) => l.status === 'priced' && l.rate && l.costUnitQuote)
  const line =
    lineRaw && lineRaw !== '_' ? (q.lines.find((l) => l.enquiryLineId === lineRaw) ?? null) : null
  const totals = (skip: string | null) => {
    let sell: Fixed = 0n
    let landed: Fixed = 0n
    for (const l of priced) {
      if (l.enquiryLineId === skip) continue
      sell += mul(d4(l.rate)!, d4(l.qty)!)
      landed += mul(d4(l.costUnitQuote)!, d4(l.qty)!)
    }
    return { sell: toDecimalString(sell), landed: toDecimalString(landed) }
  }
  const thread = await clientThread(q.enquiry.id)
  const reply: ReplyTarget | null =
    thread.source?.inSales && thread.mailbox && thread.source.to
      ? {
          threadId: thread.source.threadId,
          mailboxId: thread.mailbox.id,
          mailboxAddress: thread.mailbox.address,
          to: thread.source.to,
          subject: replySubject(thread.source.subject),
          salutation: thread.salutation,
        }
      : null
  const evidenceRow = hint.evidenceMessageId
    ? await opsDb.mailMessage.findUnique({
        where: { id: hint.evidenceMessageId },
        select: { fromName: true, fromAddress: true, sentAt: true, bodyText: true, threadId: true },
      })
    : null
  const evidence = evidenceRow
    ? {
        from: evidenceRow.fromName ?? evidenceRow.fromAddress,
        at: DAY.format(evidenceRow.sentAt),
        excerpt: (evidenceRow.bodyText ?? '').replace(/\s+/g, ' ').trim().slice(0, 600),
        href: `/mail/all/${evidenceRow.threadId}`,
      }
    : null
  const fromEmail = !!evidence || !!hint.note
  const base = {
    mode: 'judge' as const,
    quotationId: q.id,
    version: q.version,
    enquiryRef: q.enquiry.ref,
    number: q.number,
    currency: q.currency,
    kind,
    lineNo: line?.lineNo ?? null,
    evidence,
    reply,
    clientId: q.clientId,
    tradeId: line?.enquiryLine?.tradeGroup?.tradeId ?? null,
    unsure: fromEmail
      ? 'The decisive figure is from the client’s email, not a document we have seen'
      : null,
    confidence: (fromEmail ? 'likely' : 'sure') as $Enums.Confidence,
  }
  const note = hint.note ? [`Client said: ${hint.note}`] : []

  if (kind === 'below_floor_line') {
    if (!line?.costUnitQuote || !line.enquiryLineId)
      throw new Error('That line has no price to decide')
    const proposed = hint.value ?? d4(line.marginPct) ?? String(s.defaults.floorPct)
    const options = belowFloorOptions({
      lineNo: line.lineNo,
      enquiryLineId: line.enquiryLineId,
      currency: q.currency,
      landedUnit: d4(line.costUnitQuote)!,
      qty: d4(line.qty)!,
      proposedPct: proposed,
      floorPct: s.defaults.floorPct,
      hardMinPct: s.defaults.hardMinPct,
      rule,
      others: totals(line.enquiryLineId),
      supplier: line.sourceQuoteLine
        ? {
            name: line.sourceQuoteLine.quote.supplier.name,
            supplierQuoteLineId: line.sourceQuoteLine.id,
          }
        : null,
    })
    const lowest = Math.min(
      Number(proposed),
      ...priced
        .filter((l) => l.enquiryLineId !== line.enquiryLineId)
        .map((l) => Number(l.marginPct ?? 100))
    )
    return {
      ...base,
      headline: `Quote line ${line.lineNo} at ${proposed}% (floor ${s.defaults.floorPct}%)`,
      reasons: [
        ...note,
        `Line ${line.lineNo} is ${q.currency} ${formatDecimal(toDecimalString(mul(d4(line.rate)!, d4(line.qty)!)), 0).digits} of the quotation; the other lines keep their margins.`,
      ],
      checks: [
        {
          label: `Margin ${proposed}% below floor ${s.defaults.floorPct}% (guardrail)`,
          status: 'warn',
          sensitive: true,
        } as Check,
        {
          label: `Lowest line on the quotation would be ${lowest}% (floor for prompts ${s.defaults.hardMinPct}%)`,
          status: lowest >= s.defaults.hardMinPct ? 'pass' : 'fail',
          sensitive: true,
        } as Check,
      ],
      options,
    }
  }

  if (kind === 'price_ambiguity') {
    const pct = hint.value ?? '3'
    const sell = totals(null).sell
    const landed = totals(null).landed
    return {
      ...base,
      headline: `Extra ${pct}% discount asked on ${q.number ?? 'the quotation'}`,
      reasons: note,
      checks: [],
      options: discountOptions({
        discountPct: pct,
        currency: q.currency,
        sell,
        landed,
        lines: priced.map((l) => ({ enquiryLineId: l.enquiryLineId!, rate: d4(l.rate)! })),
        clientName: q.client?.name ?? 'the client',
        hardMinPct: s.defaults.hardMinPct,
      }),
    }
  }

  if (kind === 'client_target_price') {
    const target = hint.value
    if (!line?.rate || !line.costUnitQuote || !target)
      throw new Error('A target needs a priced line and a price')
    const r = targetOptions({
      currency: q.currency,
      hardMinPct: s.defaults.hardMinPct,
      rule,
      lines: [
        {
          lineNo: line.lineNo,
          enquiryLineId: line.enquiryLineId!,
          ours: d4(line.rate)!,
          target,
          landedUnit: d4(line.costUnitQuote)!,
        },
      ],
    })
    return {
      ...base,
      headline: `Client target ${q.currency} ${formatDecimal(target, 2).digits} on line ${line.lineNo} (ours ${formatDecimal(d4(line.rate)!, 2).digits})`,
      reasons: [
        ...note,
        ...(r.refused.length
          ? [`Meeting it is not offered: it would sit below the ${s.defaults.hardMinPct}% minimum.`]
          : []),
      ],
      checks: [],
      options: r.options,
    }
  }

  if (kind === 'credit_terms') {
    const asked = Number(hint.value ?? '60')
    const current = clientPayDays(q.client?.clientProfile?.paymentTermsText ?? null)
    // Invoices and payments arrive with the Zoho link (S20, S27): until then nothing is known to be overdue.
    const overdue = null
    return {
      ...base,
      headline: `${asked} days credit requested`,
      reasons: [
        ...note,
        ...(q.client?.clientProfile?.usualPaymentDelayDays
          ? [
              `Average days to pay ${q.client.clientProfile.usualPaymentDelayDays} (from the client record).`,
            ]
          : ['Payment history arrives with the Zoho link (S20).']),
      ],
      checks: [],
      options: creditOptions({
        currentDays: current,
        askedDays: asked,
        overdue,
        avgDaysToPay: q.client?.clientProfile?.usualPaymentDelayDays ?? null,
        exposureAed: d4(q.sellTotalAed),
      }),
    }
  }

  // alternative_make
  if (!line?.enquiryLineId) throw new Error('An alternative needs a line')
  return {
    ...base,
    headline: `Alternative make offered on line ${line.lineNo}`,
    reasons: note,
    checks: [],
    options: alternativeOptions({
      lineNo: line.lineNo,
      enquiryLineId: line.enquiryLineId,
      asked: hint.asked ?? line.enquiryLine?.requestedMake ?? 'the make asked',
      offered: hint.offered ?? line.sourceQuoteLine?.offeredMake ?? 'an alternative',
    }),
  }
}

/** A Draft-and-ask reply card in the client's thread (manual_reply), drafted by code from the decision. */
async function draftClientReply(
  tx: Prisma.TransactionClient,
  reply: ReplyTarget,
  text: string,
  by: string,
  enquiryId: string,
  now: Date
): Promise<string> {
  const [num] = await tx.$queryRaw<Array<{ formatted: string }>>`
    SELECT formatted FROM ops.allocate_number('assistant_action', ${now.toISOString().slice(2, 10)})`
  if (!num) throw new Error('allocate_number returned no row')
  const body = `${reply.salutation}\n\n${text}\n\nKind regards,`
  await tx.assistantAction.create({
    data: {
      ref: num.formatted,
      actionKey: 'manual_reply',
      levelAtTime: 'draft_and_ask',
      guardrails: [],
      enquiryId,
      subjectType: 'mail_thread',
      subjectId: reply.threadId,
      headline: `Reply to the client: ${reply.subject}`,
      reasons: [
        { text: 'Drafted from your judgement call; edit before sending' },
      ] as unknown as Prisma.InputJsonValue,
      preview: {
        mailbox: reply.mailboxAddress,
        to: [reply.to],
        cc: [],
        subject: reply.subject,
        text: body,
      } as Prisma.InputJsonValue,
      checks: [] as unknown as Prisma.InputJsonValue,
      confidence: 'likely',
      onApproveText: `Sends the reply from ${reply.mailboxAddress} in the client’s thread`,
      inputs: {
        threadId: reply.threadId,
        writtenById: by,
        request: {
          actionKey: 'manual_reply',
          subjectType: 'mail_thread',
          subjectId: reply.threadId,
          trigger: 'judgement',
          origin: 'manual',
          sourceVersion: `judgement:${now.getTime()}`,
        },
      } as Prisma.InputJsonValue,
      state: 'proposed',
      origin: 'manual',
      surface: 'review',
      levelReasons: [
        'A reply to a client always asks the Owner',
      ] as unknown as Prisma.InputJsonValue,
    },
  })
  return num.formatted
}

export async function applyJudgement(
  tx: Prisma.TransactionClient,
  i: {
    out: {
      options: JudgementOption[]
      reply: ReplyTarget | null
      kind: JudgementKind
      lineNo: number | null
      clientId: string | null
      tradeId: string | null
    }
    chosen: string
    actionId: string
    quotationId: string
    enquiryId: string
    by: string
    now?: Date
  }
): Promise<{ note: string; emit: EffectEvent[] }> {
  const now = i.now ?? new Date()
  const option = i.out.options.find((o) => o.key === i.chosen)
  if (!option) throw new Error('Choose one of the options')
  const actor = { kind: 'user' as const, id: i.by }
  const effect: JudgementEffect = option.effect
  const emit: EffectEvent[] = []
  let note = option.label
  switch (effect.type) {
    case 'reprice_line':
      await repriceLineIn(tx, {
        quotationId: i.quotationId,
        enquiryLineId: effect.enquiryLineId,
        ...(effect.rate ? { rate: effect.rate } : { marginPct: effect.marginPct! }),
        floor: effect.floorException
          ? { exception: true, reason: `Judgement call: ${option.label}`, byId: i.by }
          : { exception: false },
        actor,
        actionId: i.actionId,
        note: `Judgement call: ${option.label}`,
      })
      break
    case 'reprice_lines':
      for (const l of effect.lines)
        await repriceLineIn(tx, {
          quotationId: i.quotationId,
          enquiryLineId: l.enquiryLineId,
          rate: l.rate,
          actor,
          actionId: i.actionId,
          note: `Judgement call: ${option.label}`,
        })
      break
    case 'ask_supplier': {
      const ql = await tx.supplierQuoteLine.findUniqueOrThrow({
        where: { id: effect.supplierQuoteLineId },
        select: { quoteId: true },
      })
      const ev = actionRequestEvent({
        actionKey: 'negotiate_supplier_price',
        subjectType: 'supplier_quote',
        subjectId: ql.quoteId,
        enquiryId: i.enquiryId,
        trigger: 'judgement',
        origin: 'manual',
        sourceVersion: `ask:${effect.supplierQuoteLineId}@${now.getTime()}`,
        requestedById: i.by,
      })
      emit.push({ name: ev.name, id: ev.id, data: { ...ev.data } as EffectEvent['data'] })
      note = 'Asked the supplier for a better price first'
      break
    }
    case 'client_reply':
      if (i.out.reply) {
        const ref = await draftClientReply(tx, i.out.reply, effect.text, i.by, i.enquiryId, now)
        note = `${option.label}: reply drafted (${ref})`
      } else note = `${option.label}: no client thread in sales@; write the reply from Mail`
      break
    case 'payment_terms':
      if (i.out.clientId) {
        const p = await tx.clientProfile.findUnique({
          where: { companyId: i.out.clientId },
          select: { paymentTermsText: true },
        })
        await writeTracked(
          tx,
          {
            actor,
            actionId: i.actionId,
            enquiryId: i.enquiryId,
            subjectType: 'company',
            subjectId: i.out.clientId,
            changes: [
              {
                field: 'paymentTermsText',
                before: p?.paymentTermsText ?? null,
                after: effect.text,
                kind: 'terms',
              },
            ],
            note: `Judgement call: ${option.label}`,
          },
          (t) =>
            t.clientProfile.upsert({
              where: { companyId: i.out.clientId! },
              create: { companyId: i.out.clientId!, paymentTermsText: effect.text },
              update: { paymentTermsText: effect.text },
            })
        )
      }
      break
    case 'deviation': {
      const l = await tx.enquiryLine.findUniqueOrThrow({
        where: { id: effect.enquiryLineId },
        select: {
          requestedMake: true,
          selectedQuoteLineId: true,
          selectedQuoteLine: { select: { offeredMake: true } },
        },
      })
      await writeTracked(
        tx,
        {
          actor,
          actionId: i.actionId,
          enquiryId: i.enquiryId,
          subjectType: 'enquiry',
          subjectId: i.enquiryId,
          changes: [
            {
              field: 'deviation',
              before: null,
              after: { line: i.out.lineNo, field: 'make' },
              kind: 'decision',
            },
          ],
          note: `Judgement call: ${option.label}`,
        },
        (t) =>
          t.deviation.create({
            data: {
              enquiryLineId: effect.enquiryLineId,
              supplierQuoteLineId: l.selectedQuoteLineId,
              field: 'make',
              asked: l.requestedMake,
              offered: l.selectedQuoteLine?.offeredMake ?? null,
              status: 'accepted',
              decidedById: i.by,
              decidedAt: now,
            },
          })
      )
      break
    }
    case 'none':
      break
  }
  // Every decision is evidence of a margin habit for this client and trade (S07 learner).
  await tx.preferenceSignal.create({
    data: {
      kind: 'override',
      actionId: i.actionId,
      actionKey: 'price_quotation',
      companyId: i.out.clientId,
      payload: {
        preferenceKind: 'margin_habit',
        judgement: i.out.kind,
        option: option.key,
        label: option.label,
        lineNo: i.out.lineNo,
        tradeId: i.out.tradeId,
      } as Prisma.InputJsonValue,
      createdById: i.by,
    },
  })
  return { note, emit }
}
