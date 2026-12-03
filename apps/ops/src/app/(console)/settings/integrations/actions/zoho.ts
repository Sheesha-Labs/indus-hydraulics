'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { defineAction } from '../../../../../lib/define-action'
import { SafeError } from '../../../../../lib/safe-message'
import { startZohoConnect } from '../../../../../server/zoho/oauth'
import { runZohoPush } from '../../../../../server/zoho/push'
import {
  disconnectZoho,
  findPushTarget,
  pinZohoOrganisation,
  setZohoPushMode,
} from '../../../../../server/zoho/admin'
import { settingSubjectId } from '../../../../../server/settings/subject-id'

/**
 * Settings › Integrations · Zoho Books (S20-T01). Owner only: connect read-only, pin the organisation, disconnect
 * (typed confirmation) and a dry-run push of one quotation or company. A dry run builds and checks the payload and
 * logs it; nothing is written to Zoho (zoho.pushMode stays dry_run until S21).
 */
const PATH = '/settings/integrations'

export const connectZohoReadOnlyAction = defineAction({
  name: 'zoho.connect',
  schema: z.object({}),
  roles: ['owner'],
  handler: async (_i, ctx) => {
    const r = await startZohoConnect({ user: ctx.user, mode: 'read_only' })
    if (!r.ok)
      throw new SafeError(
        r.reason === 'not_configured'
          ? 'Zoho Books is not configured on this server yet (client id and secret).'
          : 'Only the Owner can connect Zoho Books.'
      )
    return { url: r.url }
  },
})

export const pinZohoOrganisationAction = defineAction({
  name: 'zoho.pin_organisation',
  schema: z.object({
    organizationId: z
      .string()
      .trim()
      .regex(/^\d{4,20}$/, 'Pick an organisation.'),
  }),
  roles: ['owner'],
  handler: async (i, ctx) => {
    const org = await ctx.withTx((tx) => pinZohoOrganisation(tx, i.organizationId))
    revalidatePath(PATH)
    return { orgName: org.name }
  },
  audit: (_i, out) => ({
    kind: 'settings' as const,
    subjectType: 'settings' as const,
    subjectId: settingSubjectId('zoho'),
    field: 'zoho.organisation',
    after: out.orgName,
    note: `Zoho Books organisation pinned: ${out.orgName}`,
  }),
})

export const disconnectZohoAction = defineAction({
  name: 'zoho.disconnect',
  schema: z.object({
    confirm: z.literal('DISCONNECT', { message: 'Type DISCONNECT to confirm.' }),
  }),
  roles: ['owner'],
  handler: async () => {
    await disconnectZoho()
    revalidatePath(PATH)
    return { disconnected: true }
  },
})

export const dryRunZohoPushAction = defineAction({
  name: 'zoho.dry_run_push',
  schema: z.object({
    type: z.enum(['estimate', 'contact']),
    ref: z.string().trim().min(2, 'Give a quotation number or a company name.').max(200),
  }),
  roles: ['owner'],
  handler: async (i) => {
    const id = await findPushTarget(i.type, i.ref)
    const out = await runZohoPush({ type: i.type, id }, { mode: 'dry_run' })
    revalidatePath(PATH)
    return { status: out.status, summary: out.summary }
  },
})

/** S21-T03: incremental consent for writing estimates and contacts; on success the connection is read and write. */
export const connectZohoWriteAction = defineAction({
  name: 'zoho.connect_write',
  schema: z.object({}),
  roles: ['owner'],
  handler: async (_i, ctx) => {
    const r = await startZohoConnect({ user: ctx.user, mode: 'write' })
    if (!r.ok)
      throw new SafeError(
        r.reason === 'not_configured'
          ? 'Zoho Books is not configured on this server yet (client id and secret).'
          : 'Only the Owner can allow Operations to write to Zoho.'
      )
    return { url: r.url }
  },
})

/** S21-T03: dry run ↔ live (a settings row; live needs write access and manual estimate numbering in Zoho). */
export const setZohoPushModeAction = defineAction({
  name: 'zoho.push_mode',
  schema: z.object({
    mode: z.enum(['dry_run', 'live']),
    manualNumbering: z.boolean(),
    version: z.number().int().min(0),
  }),
  roles: ['owner'],
  handler: async (i, ctx) => {
    const out = await setZohoPushMode(ctx.user, i)
    revalidatePath(PATH)
    return out
  },
})
