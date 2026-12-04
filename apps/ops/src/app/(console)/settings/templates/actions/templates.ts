'use server'

import { checkTemplate, templateError } from '@indus/ops-core'
import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { can, type OpsUser } from '../../../../../lib/access-core'
import { writeAudit } from '../../../../../lib/audit'
import { defineAction, SafeError } from '../../../../../lib/define-action'
import { settingSubjectId } from '../../../../../server/settings/subject-id'

/**
 * Board 216 actions (S34-T03). A template may use only its declared variables (refused at save with "Unknown
 * variable {x}"); the version must be the one the person opened. Client and visitor templates are the Owner's; a
 * Helper who may send supplier mail edits supplier templates. An Owner save confirms an awaiting template.
 */
const PATH = '/settings/templates'

function mayEdit(user: OpsUser, role: string | null): boolean {
  if (user.role === 'owner') return true
  return role === 'supplier' && can(user, 'canSendSupplierMail')
}

export const saveEmailTemplateAction = defineAction({
  name: 'settings.templates.save',
  schema: z.object({
    key: z.string().min(1).max(80),
    subject: z.string().trim().min(1, 'Write a subject.').max(300),
    body: z.string().trim().min(1, 'Write the email.').max(8000),
    toneNotes: z.string().trim().max(1000),
    version: z.number().int().min(0),
  }),
  roles: ['owner', 'helper'],
  handler: async (input, ctx) =>
    ctx.withTx(async (tx) => {
      const t = await tx.emailTemplate.findUnique({
        where: { key: input.key },
        select: {
          id: true,
          mailboxRole: true,
          variables: true,
          version: true,
          signoffStatus: true,
          subjectTemplate: true,
          bodyTemplate: true,
          toneNotes: true,
        },
      })
      if (!t) throw new SafeError('That template is no longer here.')
      if (!mayEdit(ctx.user, t.mailboxRole))
        throw new SafeError('Only the Owner edits this template.')
      const problem = templateError(
        checkTemplate({ subject: input.subject, body: input.body }, t.variables)
      )
      if (problem) throw new SafeError(problem)
      const confirm = ctx.user.role === 'owner' && t.signoffStatus === 'awaiting'
      const { count } = await tx.emailTemplate.updateMany({
        where: { key: input.key, version: input.version },
        data: {
          subjectTemplate: input.subject,
          bodyTemplate: input.body,
          toneNotes: input.toneNotes || null,
          version: { increment: 1 },
          updatedById: ctx.user.id,
          ...(confirm
            ? {
                signoffStatus: 'signed_off' as const,
                signedOffById: ctx.user.id,
                signedOffAt: new Date(),
              }
            : {}),
        },
      })
      if (count === 0)
        throw new SafeError(
          'Someone changed this template since you opened it. Reload to see their change.'
        )
      const changed = [
        t.subjectTemplate !== input.subject ? 'subject' : null,
        t.bodyTemplate !== input.body ? 'body' : null,
        (t.toneNotes ?? '') !== input.toneNotes ? 'tone notes' : null,
      ].filter(Boolean)
      await writeAudit(tx, ctx.user.id, {
        subjectType: 'settings',
        subjectId: settingSubjectId(`email_template:${input.key}`),
        kind: 'settings',
        field: 'email_template',
        before: { subject: t.subjectTemplate, version: t.version },
        after: { subject: input.subject, version: input.version + 1 },
        note: changed.length ? `Changed ${changed.join(', ')}` : 'Saved without changes',
      })
      revalidatePath(PATH)
      return { version: input.version + 1, confirmed: confirm }
    }),
})

export const toggleLearnFromSentAction = defineAction({
  name: 'settings.templates.learn',
  schema: z.object({ key: z.string().min(1).max(80), on: z.boolean() }),
  roles: ['owner', 'helper'],
  handler: async (input, ctx) =>
    ctx.withTx(async (tx) => {
      const t = await tx.emailTemplate.findUnique({
        where: { key: input.key },
        select: { mailboxRole: true },
      })
      if (!t) throw new SafeError('That template is no longer here.')
      if (!mayEdit(ctx.user, t.mailboxRole))
        throw new SafeError('Only the Owner changes this template.')
      await tx.emailTemplate.update({
        where: { key: input.key },
        data: { learnFromSent: input.on },
      })
      await writeAudit(tx, ctx.user.id, {
        subjectType: 'settings',
        subjectId: settingSubjectId(`email_template:${input.key}`),
        kind: 'settings',
        field: 'learnFromSent',
        after: input.on,
        note: input.on ? 'Learn from sent mail on' : 'Learn from sent mail off',
      })
      revalidatePath(PATH)
      return { on: input.on }
    }),
})
