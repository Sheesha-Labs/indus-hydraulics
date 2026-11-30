'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { defineAction } from '../../../../../../lib/define-action'
import { requestAction } from '../../../../../../server/assistant/request'
import {
  createTradeGroup,
  mergeTradeGroups,
  moveLineToGroup,
  reserveMissingRefs,
  splitTradeGroup,
} from '../../../../../../server/sourcing/groups'
import '../../../../../../server/assistant/actions'

/**
 * Board 134 · the person's group edits (S12-T02). Owner and Helper. Each opens its own transaction in
 * server/sourcing/groups.ts and records what moved there (writeTracked), so there is no separate audit row.
 */
const refresh = (ref: string) => {
  revalidatePath(`/enquiries/${ref}/suppliers`)
  revalidatePath(`/enquiries/${ref}`, 'layout')
}
const ids = { enquiryId: z.uuid(), enquiryRef: z.string().min(1).max(40) }

export const moveLineAction = defineAction({
  name: 'sourcing.group.move',
  schema: z.object({ ...ids, lineId: z.uuid(), fromGroupId: z.uuid(), toGroupId: z.uuid() }),
  roles: ['owner', 'helper'],
  handler: async (input, ctx) => {
    const out = await moveLineToGroup({ ...input, user: ctx.user })
    refresh(input.enquiryRef)
    return out
  },
})

export const splitGroupAction = defineAction({
  name: 'sourcing.group.split',
  schema: z.object({
    ...ids,
    groupId: z.uuid(),
    lineIds: z.array(z.uuid()).min(1).max(500),
    name: z.string().trim().max(80).nullish(),
  }),
  roles: ['owner', 'helper'],
  handler: async (input, ctx) => {
    const out = await splitTradeGroup({ ...input, name: input.name ?? null, user: ctx.user })
    refresh(input.enquiryRef)
    return out
  },
})

export const mergeGroupsAction = defineAction({
  name: 'sourcing.group.merge',
  schema: z.object({ ...ids, groupIds: z.tuple([z.uuid(), z.uuid()]) }),
  roles: ['owner', 'helper'],
  handler: async (input, ctx) => {
    const out = await mergeTradeGroups({ ...input, user: ctx.user })
    refresh(input.enquiryRef)
    return out
  },
})

export const createGroupAction = defineAction({
  name: 'sourcing.group.create',
  schema: z.object({
    ...ids,
    name: z.string().trim().min(1, 'Name the group.').max(80),
    lineIds: z.array(z.uuid()).min(1, 'Choose at least one line.').max(500),
  }),
  roles: ['owner', 'helper'],
  handler: async (input, ctx) => {
    const out = await createTradeGroup({ ...input, user: ctx.user })
    refresh(input.enquiryRef)
    return out
  },
})

export const reserveRefsAction = defineAction({
  name: 'sourcing.refs.reserve',
  schema: z.object(ids),
  roles: ['owner', 'helper'],
  handler: async (input, ctx) => {
    const refs = await reserveMissingRefs(input.enquiryId, ctx.user)
    refresh(input.enquiryRef)
    return { refs }
  },
})

/** "Group lines": asks action #9 (its proposal comes to Review at its level). */
export const groupLinesAction = defineAction({
  name: 'sourcing.group.request',
  schema: z.object(ids),
  roles: ['owner', 'helper'],
  handler: async (input, ctx) => {
    const id = await requestAction({
      actionKey: 'group_lines',
      subjectType: 'enquiry',
      subjectId: input.enquiryId,
      enquiryId: input.enquiryId,
      trigger: 'person',
      origin: 'live',
      sourceVersion: `person:${Date.now()}`,
      requestedById: ctx.user.id,
    })
    refresh(input.enquiryRef)
    return { requested: id }
  },
})
