'use server'

import { opsDb } from '@indus/ops-db'
import { z } from 'zod'
import { can, type OpsUser } from '../lib/access-core'
import { defineAction, SafeError } from '../lib/define-action'
import { retryOutbound } from '../server/mail-send/retry'
import { moveOutbound } from '../server/mail-send/status'

/**
 * Board 222's buttons (S36-T03). Every retry is a new outbound row with a new key and a fresh undo window; the
 * gate runs again. Client mail is the Owner's; supplier mail the Owner's or a Helper's who may send supplier
 * mail. "Mark as sent" and "Resend" on a send nobody can be sure of each need the person's own check in Gmail.
 */
async function mayAct(user: OpsUser, outboundId: string) {
  const o = await opsDb.outboundEmail.findUnique({
    where: { id: outboundId },
    select: { status: true, mailbox: { select: { role: true } } },
  })
  if (!o) throw new SafeError('That email is no longer here.')
  if (user.role === 'owner') return o
  if (o.mailbox?.role === 'supplier' && can(user, 'canSendSupplierMail')) return o
  throw new SafeError('Only the Owner decides on this email.')
}

const id = z.object({ outboundId: z.uuid() })

export const retrySendAction = defineAction({
  name: 'send.retry',
  schema: id,
  roles: ['owner', 'helper'],
  handler: async ({ outboundId }, ctx) => {
    const o = await mayAct(ctx.user, outboundId)
    if (o.status !== 'failed') throw new SafeError('Only a failed email can be retried.')
    const r = await retryOutbound(outboundId, ctx.user)
    return { outboundId: r.outboundId, undoRemainingMs: r.undoRemainingMs }
  },
})

export const markSentAction = defineAction({
  name: 'send.mark_sent',
  schema: id.extend({
    checkedInGmail: z.literal(true),
    note: z.string().trim().max(300).optional(),
  }),
  roles: ['owner', 'helper'],
  handler: async ({ outboundId, note }, ctx) => {
    const o = await mayAct(ctx.user, outboundId)
    if (o.status !== 'unknown')
      throw new SafeError('Only an email we could not confirm can be marked as sent.')
    const moved = await moveOutbound(outboundId, ['unknown'], 'sent', {
      decision: 'marked_sent',
      decisionById: ctx.user.id,
      decisionAt: new Date(),
      ...(note ? { failureReason: `marked sent: ${note}` } : {}),
    })
    if (!moved) throw new SafeError('Someone already decided on this email.')
    return { marked: true }
  },
})

export const resendAmbiguousAction = defineAction({
  name: 'send.resend_ambiguous',
  schema: id.extend({ checkedNotInGmail: z.literal(true) }),
  roles: ['owner', 'helper'],
  handler: async ({ outboundId }, ctx) => {
    const o = await mayAct(ctx.user, outboundId)
    if (o.status !== 'unknown')
      throw new SafeError('Only an email we could not confirm can be resent from here.')
    const moved = await moveOutbound(outboundId, ['unknown'], 'failed', {
      failureReason: 'checked: not in Gmail Sent',
    })
    if (!moved) throw new SafeError('Someone already decided on this email.')
    const r = await retryOutbound(outboundId, ctx.user)
    return { outboundId: r.outboundId, undoRemainingMs: r.undoRemainingMs }
  },
})
