import 'server-only'
import type { ShareKind } from '@indus/ops-core'
import { getSetting } from '../settings/get'

/**
 * Whether a newly issued document of this kind is shared online by default (S18-T04, P26: on for quotations, order
 * acknowledgements and proformas; off for tax invoices, delivery notes and the order status page). S24–S26 call it
 * when they issue documents and create the link with createShareLink when it says so; the person can change it on
 * /documents/<id>/share.
 */
export async function shareDefaultFor(kind: ShareKind): Promise<boolean> {
  return (await getSetting('links.share_defaults'))[kind]
}
