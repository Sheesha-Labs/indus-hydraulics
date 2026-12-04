import 'server-only'
import { gatherFollowUp, type FollowUpInput } from '../../followup/gather'
import { registerAction } from '../registry'
import type { ActionDefinition, ProposalDraft } from '../types'
import { writeTracked } from '../write-tracked'

/**
 * Action #21 follow-up reminders (catalogue key `follow_up_reminders`, S22-T01; Do and tell). On a cadence step of a
 * sent quotation: a task for the enquiry owner "Follow up <ENQ> · call <first name>", due today, on Today, and the
 * quotation's next touch. The cadence's last step after the extra reminders is the "Unresponsive" task. No model.
 * A stale request (the quotation was won, paused or followed up since) finds no touch and writes nothing.
 */
export interface ReminderOut {
  title: string
  unresponsive: boolean
  due: string | null
  why: string | null
  quotationId: string
  enquiryId: string
  enquiryRef: string
  ownerId: string | null
}

function title(i: FollowUpInput): string {
  const who = i.contact.firstName ?? 'the client'
  return i.touch?.kind === 'unresponsive_task'
    ? `${i.enquiryRef} · no answer to ${i.quotationNumber}: call ${who}, close as lost or keep waiting`
    : `Follow up ${i.enquiryRef} · ${i.contact.phone ? 'call' : 'write to'} ${who}`
}

const definition: ActionDefinition<FollowUpInput, ReminderOut> = {
  key: 'follow_up_reminders',
  group: 'after_sending',
  aiPurpose: 'draft',
  external: false,
  concurrencyGroup: 'follow_up',
  surface: 'review',
  requestableOn: ['quotation'],

  estimate: () => ({ chars: 0, maxTokens: 0 }),

  async gather({ request }) {
    const input = await gatherFollowUp(request.subjectId, request.sourceVersion)
    return {
      input,
      versions: {
        quotation: input.status,
        touch: input.touch ? `${input.touch.anchor}:${input.touch.step}` : 'none',
      },
    }
  },

  async currentVersions(request) {
    return (await this.gather({ request })).versions
  },

  async propose(input) {
    return {
      ok: true,
      out: {
        title: title(input),
        unresponsive: input.touch?.kind === 'unresponsive_task',
        due: input.touch?.due ?? null,
        why: input.touch?.why ?? null,
        quotationId: input.quotationId,
        enquiryId: input.enquiryId,
        enquiryRef: input.enquiryRef,
        ownerId: input.ownerId,
      },
      costUsd: '0.000000',
      model: null,
      promptVersion: null,
      callIds: [],
    }
  },

  async verify(out, input) {
    const ok = !!input.touch
    return {
      out,
      checks: [
        ok
          ? { label: 'A cadence step is due', status: 'pass', detail: input.touch!.why }
          : {
              label: 'A cadence step is due',
              status: 'fail',
              detail: 'The quotation was decided, paused or followed up since',
            },
      ],
      confidence: ok ? 'sure' : 'unsure',
      ...(ok
        ? {}
        : { unsure: [{ field: 'touch', why: 'No follow-up is due on this quotation any more' }] }),
    }
  },

  toProposal(v, input): ProposalDraft {
    return {
      headline: v.out.unresponsive
        ? `No answer on ${input.quotationNumber} after the cadence; decide what next.`
        : `Remind ${input.ownerName ?? 'you'} to follow up ${input.enquiryRef} (${input.quotationNumber}).`,
      reasons: input.touch ? [{ text: `${input.touch.why}.` }] : [],
      checks: v.checks,
      confidence: v.confidence,
      onApproveText: 'Adds the task to Today.',
    }
  },

  // The output carries everything the effect writes: no pool read inside its transaction.
  async effect(tx, verified, ctx) {
    const o = verified.out
    if (!o.due) return { note: 'No follow-up due any more' }
    const existing = await tx.task.findFirst({
      where: { createdByActionId: ctx.actionId },
      select: { id: true },
    })
    await writeTracked(
      tx,
      {
        actor: { kind: 'assistant' },
        actionId: ctx.actionId,
        enquiryId: o.enquiryId,
        subjectType: 'quotation',
        subjectId: o.quotationId,
        changes: [{ field: 'nextTouchAt', before: null, after: o.due, kind: 'decision' }],
        note: `reminded you to follow up ${o.enquiryRef}`,
      },
      async (t) => {
        if (!existing)
          await t.task.create({
            data: {
              title: o.title,
              kind: 'follow_up',
              source: 'assistant',
              dueAt: new Date(`${o.due}T05:00:00Z`),
              assigneeId: o.ownerId,
              enquiryId: o.enquiryId,
              subjectType: 'quotation',
              subjectId: o.quotationId,
              notes: o.why,
              createdByActionId: ctx.actionId,
            },
          })
        await t.quotation.update({
          where: { id: o.quotationId },
          data: { nextTouchAt: new Date(`${o.due}T00:00:00Z`) },
        })
      }
    )
    return { note: `reminded you to follow up ${o.enquiryRef}` }
  },
}

registerAction(definition)
export default definition
