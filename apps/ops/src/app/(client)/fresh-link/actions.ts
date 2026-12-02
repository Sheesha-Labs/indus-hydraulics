'use server'

import { z } from 'zod'
import { defineClientAction } from '../../../lib/define-client-action'
import { docLinkToken } from '../../../lib/route-params'
import { requestFreshLink } from '../../../server/client-portal/fresh-link'

/** Board 231: ask Indus for a fresh link from an expired (or regenerated) link. Public; the token is re-verified. */
export const requestFreshLinkAction = defineClientAction({
  name: 'requestFreshLink',
  schema: z.object({ token: docLinkToken, email: z.string().trim().email().max(200).optional() }),
  prefix: ['/q', '/d', '/s'],
  states: ['expired', 'regenerated', 'replaced'],
  limit: 'fresh',
  handler: (input, ctx) => requestFreshLink({ email: input.email }, ctx),
})
