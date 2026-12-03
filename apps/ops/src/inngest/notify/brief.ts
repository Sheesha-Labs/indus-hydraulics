import { briefRecipients, sendBrief, type BriefKind } from '../../server/notify/brief'
import { dubaiDate, isBriefDay, todayAt } from '../../server/notify/brief-day'
import { defineOpsFunction, type OpsHandlerContext } from '../define'

/** One day's run, apart from its registration so the timeline can be tested with a fake step. */
export async function runBrief(kind: BriefKind, { step }: Pick<OpsHandlerContext, 'step'>) {
  if (!(await step.run('working-day', () => isBriefDay()))) return { skipped: 'not a working day' }
  const date = await step.run('date', () => dubaiDate())
  const people = await step.run('recipients', () => briefRecipients(kind))
  const times = [...new Set(people.map((p) => p.time))].sort()
  const sent: Record<string, string> = {}
  for (const time of times) {
    const at = await step.run(`at-${time}`, () => todayAt(time))
    if (new Date(at).getTime() > Date.now()) await step.sleepUntil(`until-${time}`, at)
    for (const p of people.filter((x) => x.time === time))
      sent[p.userId] = (
        await step.run(`send-${p.userId}-${date}`, () => sendBrief(p.userId, kind))
      ).status
  }
  return { date, sent }
}

/**
 * ops.brief.morning (S30-T04, board 179): working days at 07:30 Dubai, each person with the brief on gets it at
 * their brief time (none before 07:30); a UAE holiday sends nothing. One email a person a day (key
 * brief:<userId>:<date>), through the system sender. House lane, one run at a time; skipped while paused.
 */
export const briefMorning = defineOpsFunction(
  {
    id: 'ops.brief.morning',
    lane: 'house',
    retries: 2,
    pause: 'skip',
    perKey: { key: '"brief-morning"', limit: 1 },
  },
  { cron: 'TZ=Asia/Dubai 30 7 * * 1-5' },
  ({ step }) => runBrief('morning', { step })
)

/** ops.brief.evening: 18:30 working days, only for people who turned the evening summary on (off by default). */
export const briefEvening = defineOpsFunction(
  {
    id: 'ops.brief.evening',
    lane: 'house',
    retries: 2,
    pause: 'skip',
    perKey: { key: '"brief-evening"', limit: 1 },
  },
  { cron: 'TZ=Asia/Dubai 30 18 * * 1-5' },
  ({ step }) => runBrief('evening', { step })
)
