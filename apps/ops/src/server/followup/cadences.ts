import 'server-only'
import { cadenceStepsSchema, type CadenceSteps } from '@indus/ops-core'
import { opsDb, type Prisma } from '@indus/ops-db'
import { SafeError } from '../../lib/safe-message'
import { TX_OPTIONS } from '../../lib/tx-options'
import { setActor } from '../assistant/write-tracked'

/**
 * Settings › Follow-up cadence (board 67's rules, S22): the cadence rows a sent quotation is kept warm on. The
 * Owner edits the touches (working days after the anchor, a reminder to a person or a drafted email to the client)
 * and what happens after the last one; one cadence is the default for a client with none. Content, so no deploy.
 * Every save writes one activity row (settings). Never a validity chase (no-validity-chase.ts).
 */
export interface CadenceRow {
  id: string
  name: string
  isDefault: boolean
  steps: CadenceSteps
  clients: number
}

export async function listCadences(): Promise<CadenceRow[]> {
  const rows = await opsDb.followUpCadence.findMany({
    orderBy: { name: 'asc' },
    select: {
      id: true,
      name: true,
      isDefault: true,
      steps: true,
      _count: { select: { clients: true } },
    },
  })
  return rows.map((r) => {
    const parsed = cadenceStepsSchema.safeParse(r.steps)
    return {
      id: r.id,
      name: r.name,
      isDefault: r.isDefault,
      steps: parsed.success ? parsed.data : { anchor: 'sent', touches: [], after: null },
      clients: r._count.clients,
    }
  })
}

export async function saveCadence(
  actor: { id: string; role: string },
  i: { id: string; steps: unknown; makeDefault: boolean }
): Promise<void> {
  if (actor.role !== 'owner') throw new SafeError('Only Krishan changes follow-up cadences.')
  const parsed = cadenceStepsSchema.safeParse(i.steps)
  if (!parsed.success)
    throw new SafeError('Check the steps: working days are whole numbers up to 260.')
  const steps = {
    ...parsed.data,
    touches: [...parsed.data.touches].sort((a, b) => a.afterWorkingDays - b.afterWorkingDays),
  }
  await opsDb.$transaction(async (tx) => {
    await setActor(tx, { kind: 'user', id: actor.id })
    const before = await tx.followUpCadence.findUnique({
      where: { id: i.id },
      select: { name: true, steps: true, isDefault: true },
    })
    if (!before) throw new SafeError('That cadence no longer exists.')
    if (i.makeDefault && !before.isDefault)
      await tx.followUpCadence.updateMany({
        where: { isDefault: true },
        data: { isDefault: false },
      })
    await tx.followUpCadence.update({
      where: { id: i.id },
      data: {
        steps: steps as unknown as Prisma.InputJsonValue,
        ...(i.makeDefault ? { isDefault: true } : {}),
      },
    })
    await tx.activityEvent.create({
      data: {
        actorKind: 'user',
        actorId: actor.id,
        subjectType: 'settings',
        subjectId: i.id,
        kind: 'settings',
        field: `follow_up_cadence.${before.name}`,
        before: { steps: before.steps, isDefault: before.isDefault } as Prisma.InputJsonValue,
        after: {
          steps,
          isDefault: i.makeDefault || before.isDefault,
        } as unknown as Prisma.InputJsonValue,
        note: `Follow-up cadence "${before.name}" changed`,
      },
    })
  }, TX_OPTIONS)
}
