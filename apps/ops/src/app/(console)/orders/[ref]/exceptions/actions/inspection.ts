'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { defineAction } from '../../../../../../lib/define-action'
import {
  allocateInspectionCost,
  draftClientInspectionUpdate,
  draftSupplierRework,
  openInspectionFailure,
  recordReworkPlan,
  scheduleReinspection,
  updateClientDeliveryDate,
} from '../../../../../../server/orders/exceptions/inspection'

/** Board 196 (S28-T02): open, rework plan, re-inspection, cost allocation, client date, the two drafts. */
const ref = z.string().regex(/^SO-\d{4,}(?:-[A-Z])?$/)
const isoDay = z.string().regex(/^\d{4}-\d{2}-\d{2}$/)
const done = (orderRef: string) =>
  revalidatePath(`/orders/${orderRef}/exceptions/failed-inspection`)

export const openInspectionFailureAction = defineAction({
  name: 'exceptions.inspection.open',
  schema: z.object({ orderRef: ref, inspectionId: z.uuid() }),
  roles: ['owner', 'helper'],
  handler: async (i, ctx) => {
    const id = await openInspectionFailure(ctx.user, i.inspectionId)
    done(i.orderRef)
    return { id }
  },
})

export const reworkPlanAction = defineAction({
  name: 'exceptions.inspection.rework',
  schema: z.object({
    orderRef: ref,
    exceptionId: z.uuid(),
    reworkReadyBy: isoDay,
    note: z.string().trim().max(500).nullable(),
  }),
  roles: ['owner', 'helper'],
  handler: async ({ orderRef, ...i }, ctx) => {
    await recordReworkPlan(ctx.user, i)
    done(orderRef)
    return null
  },
})

export const reinspectionAction = defineAction({
  name: 'exceptions.inspection.reinspect',
  schema: z.object({ orderRef: ref, exceptionId: z.uuid(), scheduledAt: isoDay }),
  roles: ['owner', 'helper'],
  handler: async ({ orderRef, ...i }, ctx) => {
    const id = await scheduleReinspection(ctx.user, {
      exceptionId: i.exceptionId,
      scheduledAt: `${i.scheduledAt}T09:00:00+04:00`,
    })
    done(orderRef)
    return { id }
  },
})

export const allocateCostAction = defineAction({
  name: 'exceptions.inspection.cost',
  schema: z.object({
    orderRef: ref,
    exceptionId: z.uuid(),
    optionKey: z.enum(['charge_supplier', 'indus_absorbs']),
    amount: z.string().regex(/^\d+(?:\.\d{1,4})?$/),
    currency: z.string().regex(/^[A-Za-z]{3}$/),
  }),
  roles: ['owner', 'helper'],
  handler: async ({ orderRef, ...i }, ctx) => {
    await allocateInspectionCost(ctx.user, { ...i, defectParty: 'supplier' })
    done(orderRef)
    return null
  },
})

export const clientDateAction = defineAction({
  name: 'exceptions.inspection.client_date',
  schema: z.object({
    orderRef: ref,
    exceptionId: z.uuid(),
    orderLineIds: z.array(z.uuid()).min(1).max(200),
    newDate: isoDay,
  }),
  roles: ['owner', 'helper'],
  handler: async ({ orderRef, ...i }, ctx) => {
    const n = await updateClientDeliveryDate(ctx.user, i)
    done(orderRef)
    return { lines: n }
  },
})

export const draftInspectionEmailAction = defineAction({
  name: 'exceptions.inspection.draft',
  schema: z.object({
    orderRef: ref,
    exceptionId: z.uuid(),
    purpose: z.enum(['client_update', 'supplier_rework']),
  }),
  roles: ['owner', 'helper'],
  handler: async (i, ctx) => {
    if (i.purpose === 'client_update') await draftClientInspectionUpdate(ctx.user, i.exceptionId)
    else await draftSupplierRework(ctx.user, i.exceptionId)
    done(i.orderRef)
    return null
  },
})
