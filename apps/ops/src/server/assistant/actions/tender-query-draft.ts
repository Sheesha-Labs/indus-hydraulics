import 'server-only'
import { buyerFormatSkeleton, replyReferences, scanText, type DenyTerm } from '@indus/ops-core'
import { opsDb, type Prisma } from '@indus/ops-db'
import { clientThread, paragraphsHtml, type ClientThread } from '../../enquiry/client-thread'
import { enquiryDenyList } from '../../identity/client-bound'
import {
  MODEL_UNAVAILABLE,
  runIdentifierCheck,
  storedCheck,
  type IdentifierCheckResult,
} from '../../identity/check'
import {
  normaliseBuyerText,
  PROMPT_VERSION,
  SYSTEM_PARTS,
  tenderQueryDraftSchema,
  tenderQueryDraftUser,
  type TenderQueryDraftOut,
} from '../prompts/tender-query-draft.v1'
import { registerAction } from '../registry'
import type { ActionDefinition, Check, OutboundDraft, ProposalDraft } from '../types'
import { writeTracked } from '../write-tracked'

/**
 * `tender_query_draft` (S32-T03, board 174; Draft and ask at most). One TQ in the buyer's frame
 * ("Ref <tender>, item <n>: …"), drafted by Sonnet from the question and the line as the buyer issued it; the
 * model never sees a supplier's name. Verify, in order: (a) the deterministic buyer-bound scan of the text against
 * every supplier this enquiry touched (names, aliases, domains, addresses, supplier refs) plus prices and margin
 * words: a hit hard-blocks; (b) the identifier check run (deterministic + model), stored on the TQ and on the card.
 * Approve: on a portal or hand tender the text is saved and the TQ waits for "Mark posted"; on an email tender
 * the email goes from sales@ in the buyer's thread through the send queue with the 5-minute undo, and the TQ is
 * posted when it has left.
 */
export interface TqDraftInput {
  tqId: string
  ref: string
  enquiryId: string
  tenderRef: string
  buyerCompanyId: string | null
  channel: string
  question: string
  itemNo: number | null
  itemDescription: string | null
  frame: string
  deny: DenyTerm[]
  thread: ClientThread | null
}

export interface TqDraftVerified {
  buyerText: string
  blocked: string | null
  check: ReturnType<typeof storedCheck> & { findings: string[] }
}

function scanReason(text: string, deny: readonly DenyTerm[]): string | null {
  const hits = scanText(text, deny)
  if (hits.length) {
    const terms = [...new Set(hits.map((h) => `“${h.term}” (${h.kind})`))].slice(0, 3)
    return `The text names a supplier: ${terms.join(', ')}. Remove it before approving.`
  }
  if (/\b(price|cost|margin|discount|lead time|quot(e|ation))\b/i.test(text))
    return 'The text mentions a price, a quote or a lead time; a TQ only asks about the specification.'
  return null
}

const definition: ActionDefinition<TqDraftInput, TenderQueryDraftOut> = {
  key: 'tender_query_draft',
  group: 'enquiries',
  aiPurpose: 'draft',
  external: true,
  concurrencyGroup: 'tenders',
  surface: 'review',

  estimate: (i) => ({ chars: i.question.length + 2_000, maxTokens: 600 }),

  async gather({ request }) {
    const q = await opsDb.tenderQuery.findUniqueOrThrow({
      where: { id: request.subjectId },
      select: {
        id: true,
        ref: true,
        version: true,
        question: true,
        channel: true,
        line: { select: { no: true, description: true, clientItemCode: true } },
        tender: { select: { enquiryId: true, tenderRef: true, buyerCompanyId: true } },
      },
    })
    const itemNo = q.line?.no ?? null
    const input: TqDraftInput = {
      tqId: q.id,
      ref: q.ref,
      enquiryId: q.tender.enquiryId,
      tenderRef: q.tender.tenderRef,
      buyerCompanyId: q.tender.buyerCompanyId,
      channel: q.channel,
      question: q.question,
      itemNo,
      itemDescription: q.line?.description ?? null,
      frame: buyerFormatSkeleton({ tenderRef: q.tender.tenderRef, itemNo, question: '' }).replace(
        /\s+$/,
        ''
      ),
      deny: await enquiryDenyList(q.tender.enquiryId),
      thread: q.channel === 'email' ? await clientThread(q.tender.enquiryId) : null,
    }
    return { input, versions: { tq: `${q.id}:${q.version}` } }
  },

  async propose(input, ai) {
    const r = await ai.call({
      route: 'draft',
      effort: 'low',
      system: SYSTEM_PARTS,
      user: tenderQueryDraftUser({
        frame: `${input.frame} `,
        itemDescription: input.itemDescription,
        question: input.question,
      }),
      zod: tenderQueryDraftSchema,
      maxTokens: 600,
      promptVersion: PROMPT_VERSION,
    })
    if (!r.ok)
      return {
        ok: false,
        reason: r.reason,
        detail: r.detail,
        costUsd: r.costUsd,
        callIds: r.callIds,
      }
    const buyerText = normaliseBuyerText(r.value.buyerText, input.frame)
    return {
      ok: true,
      out: { buyerText },
      costUsd: r.costUsd,
      model: r.model,
      promptVersion: PROMPT_VERSION,
      callIds: r.callIds,
    }
  },

  async verify(out, input) {
    const blocked = scanReason(out.buyerText, input.deny)
    let run: IdentifierCheckResult | null = null
    try {
      run = await runIdentifierCheck({
        direction: 'to_client',
        enquiryId: input.enquiryId,
        subjectType: 'tender',
        subjectId: input.tqId,
        content: {
          subject: `${input.tenderRef} ${input.ref}`,
          bodyText: out.buyerText,
          bodyHtml: null,
          to: [],
          cc: [],
          attachments: [],
        },
        exemptCompanyId: input.buyerCompanyId,
      })
    } catch {
      run = null
    }
    const findings = [
      ...(run?.deterministic.map((f) => `${(f as { term?: string }).term ?? 'term'}`) ?? []),
      ...(run?.model.findings.map((f) => f.quote) ?? []),
    ]
    const reason =
      blocked ?? (run && !run.passed ? (run.reason ?? 'The identifier check did not pass') : null)
    const check = {
      ...(run
        ? storedCheck(run)
        : { runId: null, inputSha256: '', passed: false, at: new Date().toISOString() }),
      findings,
    }
    const verified: TqDraftVerified = { buyerText: out.buyerText, blocked: reason, check }
    const checks: Check[] = [
      { label: 'In the buyer’s frame', status: 'pass', detail: input.frame },
      reason
        ? { label: 'No supplier name, reference or price', status: 'fail', detail: reason }
        : run
          ? {
              label: 'No supplier name, reference or price',
              status: 'pass',
              detail: 'Checked against every supplier on this tender',
            }
          : { label: 'Identifier check', status: 'warn', detail: MODEL_UNAVAILABLE },
    ]
    return {
      out: verified as never,
      checks,
      confidence: reason || !run ? 'unsure' : 'sure',
      ...(reason ? { unsure: [{ field: 'buyerText', why: reason }] } : {}),
    }
  },

  toProposal(v, input): ProposalDraft {
    const o = v.out as unknown as TqDraftVerified
    const email = input.channel === 'email' && input.thread?.mailbox && input.thread.source?.to
    return {
      headline: `${input.ref} for ${input.tenderRef}: post this to the buyer`,
      reasons: [{ text: `Asked: “${input.question.slice(0, 240)}”` }],
      preview: email
        ? ({
            mailbox: input.thread!.mailbox!.address,
            to: [input.thread!.source!.to],
            subject: `${input.tenderRef} · Technical query ${input.ref}`,
            text: o.buyerText,
          } as never)
        : ({
            kind: 'tender_query',
            ref: input.ref,
            channel: input.channel,
            text: o.buyerText,
          } as never),
      checks: v.checks,
      confidence: v.confidence,
      unsureAbout: o.blocked,
      onApproveText:
        input.channel === 'email'
          ? 'The TQ goes to the buyer from sales@ with a 5-minute undo'
          : 'The text is saved on the TQ; post it on the portal and mark it posted',
    }
  },

  async approvalGate(verified) {
    return (verified.out as unknown as TqDraftVerified).blocked
  },

  async approvalCheck(email, request) {
    if (!request.enquiryId) return null
    return scanReason(`${email.subject}\n${email.body}`, await enquiryDenyList(request.enquiryId))
  },

  outbound(v, input): OutboundDraft | null {
    const o = v.out as unknown as TqDraftVerified
    const t = input.thread
    if (input.channel !== 'email' || o.blocked || !t?.mailbox || !t.source?.to) return null
    return {
      kind: 'tender_query',
      mailboxId: t.mailbox.id,
      to: [t.source.to],
      subject: `${input.tenderRef} · Technical query ${input.ref}`,
      bodyHtml: paragraphsHtml(o.buyerText),
      bodyText: o.buyerText,
      threadId: t.source.inSales ? t.source.threadId : null,
      ...(t.source.inSales && t.source.rfcMessageId
        ? {
            inReplyToRfcId: t.source.rfcMessageId,
            referencesRfcIds: replyReferences(t.source.referencesRfcIds, t.source.rfcMessageId),
          }
        : {}),
      enquiryId: input.enquiryId,
      ...(t.contact ? { contactId: t.contact.id } : {}),
      subjectType: 'tender',
      subjectId: input.tqId,
    }
  },

  async onProposed(tx, verified, ctx) {
    return save(
      tx,
      verified.out as unknown as TqDraftVerified,
      ctx.request.subjectId,
      ctx.actionId,
      false
    )
  },

  async effect(tx, verified, ctx) {
    return save(
      tx,
      verified.out as unknown as TqDraftVerified,
      ctx.request.subjectId,
      ctx.actionId,
      true
    )
  },

  async onSent(tx: Prisma.TransactionClient, action) {
    const out = await tx.outboundEmail.findFirst({
      where: { actionId: action.id, status: 'sent' },
      orderBy: { createdAt: 'desc' },
      select: { id: true, sentAt: true },
    })
    const q = await tx.tenderQuery.findUniqueOrThrow({
      where: { id: action.request.subjectId },
      select: { status: true, tender: { select: { enquiryId: true } } },
    })
    await writeTracked(
      tx,
      {
        actor: { kind: 'assistant' },
        actionId: action.id,
        subjectType: 'enquiry',
        subjectId: q.tender.enquiryId,
        changes: [
          { field: 'tender.query.status', before: q.status, after: 'posted', kind: 'status' },
        ],
        note: 'TQ sent to the buyer',
      },
      (t) =>
        t.tenderQuery.update({
          where: { id: action.request.subjectId },
          data: {
            status: 'posted',
            postedAt: out?.sentAt ?? new Date(),
            postedById: action.decidedById ?? null,
            outboundEmailId: out?.id ?? null,
            version: { increment: 1 },
          },
        })
    )
    return undefined
  },
}

/** The drafted text and its check on the TQ (shown on board 174 while it waits; kept on approval). */
async function save(
  tx: Prisma.TransactionClient,
  o: TqDraftVerified,
  tqId: string,
  actionId: string,
  approved: boolean
): Promise<{ note: string }> {
  const q = await tx.tenderQuery.findUniqueOrThrow({
    where: { id: tqId },
    select: { status: true, buyerFormatText: true, tender: { select: { enquiryId: true } } },
  })
  if (q.status !== 'draft') return { note: 'The TQ was posted already' }
  // A blocked draft never reaches the TQ (Copy text copies only a checked text); its findings do.
  if (o.blocked) {
    await writeTracked(
      tx,
      {
        actor: { kind: 'assistant' },
        actionId,
        subjectType: 'enquiry',
        subjectId: q.tender.enquiryId,
        changes: [{ field: 'tender.query.check', before: null, after: 'blocked', kind: 'other' }],
        note: 'Draft blocked by the identifier check',
      },
      (t) =>
        t.tenderQuery.update({
          where: { id: tqId },
          data: {
            identifierCheck: { ...o.check, blocked: o.blocked } as unknown as Prisma.InputJsonValue,
          },
        })
    )
    return { note: 'Draft blocked by the identifier check' }
  }
  await writeTracked(
    tx,
    {
      actor: { kind: 'assistant' },
      actionId,
      subjectType: 'enquiry',
      subjectId: q.tender.enquiryId,
      changes: [
        {
          field: 'tender.query.text',
          before: q.buyerFormatText,
          after: o.buyerText,
          kind: 'other',
        },
      ],
      note: approved ? 'Buyer text approved' : 'Buyer text drafted',
    },
    (t) =>
      t.tenderQuery.update({
        where: { id: tqId },
        data: {
          buyerFormatText: o.buyerText,
          identifierCheck: o.check as unknown as Prisma.InputJsonValue,
          version: { increment: 1 },
        },
      })
  )
  return { note: approved ? 'Buyer text approved' : 'Buyer text drafted' }
}

registerAction(definition)

export { definition as tenderQueryDraftDefinition, scanReason as tqScanReason }
