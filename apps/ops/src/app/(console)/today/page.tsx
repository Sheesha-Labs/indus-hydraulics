import { Card } from '@indus/ops-ui/card'
import { TodayHeader } from '@indus/ops-ui/shell'
import ListEmpty from '../../../components/states/ListEmpty'
import { T8Today } from '@indus/ops-ui/templates'
import { redirect } from 'next/navigation'
import FinishSetupBanner from '../../../components/setup/FinishSetupBanner'
import {
  AssistantWillDo,
  ImportProgressCard,
  TryItNow,
  WalkthroughCard,
} from '../../../components/today/FirstHour'
import NeedsYou from '../../../components/today/NeedsYou'
import {
  CalmState,
  CameIn,
  DoneForYou,
  LateOrAtRisk,
  TodayRail,
} from '../../../components/today/TodaySections'
import { getFirstRunState } from '../../../data/setup'
import { getTodayModel } from '../../../data/today'
import { requireOpsUser } from '../../../lib/access'
import { resolveLanding } from '../../../lib/landing'
import { signInFor } from '../../../lib/page-access'
import { getFirstHourView } from '../../../server/onboarding/first-hour'
import { requestTime } from '../../../lib/request-time'
import { JobProgressCard } from '@indus/ops-ui/card'
import { listActiveJobs } from '../../../data/jobs'

/**
 * Board 178 · Today (S07-T06, T8; Owner or Helper variant from the session role) and its board 182 states:
 * calm, on fire, setup unfinished (above Needs you until setup is complete). The paused and disconnected
 * banners come from the shell strip (board 220), as on every page.
 *
 * First run (S03-T05, P01): the Owner who has not seen the welcome is sent to /welcome.
 */
export default async function TodayPage() {
  const user = await requireOpsUser().catch(signInFor('/today'))
  const helper = user.role === 'helper'
  const firstRun = helper ? null : await getFirstRunState(user.id)
  if (
    firstRun &&
    resolveLanding({
      role: 'owner',
      welcomeSeen: firstRun.welcomeSeen,
      setupDone: firstRun.progress.complete,
    }) === '/welcome'
  ) {
    redirect('/welcome')
  }
  // S35 (board 224): a fresh console's Owner gets the first-hour guide until it is done or closed.
  const firstHour = helper ? null : await getFirstHourView(requestTime())
  if (firstHour?.state.show) {
    const day = new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Dubai',
      weekday: 'long',
      day: 'numeric',
      month: 'short',
    }).format(requestTime())
    return (
      <T8Today
        variant="owner"
        header={
          <TodayHeader
            greeting={`Welcome, ${user.name.trim().split(/\s+/)[0]}`}
            subtitle={`${day} · first day`}
            assistant="running"
            notificationCount={0}
          />
        }
        needsYou={
          <div data-built="today-first-hour" className="flex flex-col gap-4">
            <TryItNow v={firstHour} />
            {firstHour.walkthrough ? <WalkthroughCard w={firstHour.walkthrough} /> : null}
          </div>
        }
        cameIn={null}
        late={null}
        rail={
          <div className="flex flex-col gap-4">
            <ImportProgressCard v={firstHour} />
            <AssistantWillDo />
          </div>
        }
      />
    )
  }
  const [model, jobs] = await Promise.all([
    getTodayModel(user, requestTime()),
    listActiveJobs(user.id),
  ])
  const next = firstRun?.progress.next ?? null
  return (
    <T8Today
      variant={helper ? 'helper' : 'owner'}
      header={
        <TodayHeader
          greeting={model.greeting}
          assistant={model.paused ? 'paused' : 'running'}
          notificationCount={model.notifications}
        />
      }
      {...(firstRun && next
        ? {
            banner: (
              <div className="px-7 pt-4">
                <FinishSetupBanner
                  done={firstRun.progress.done}
                  total={firstRun.progress.total}
                  next={next}
                />
              </div>
            ),
          }
        : {})}
      needsYou={
        <div data-built="today" className="flex flex-col gap-3.5">
          {model.firstMorning ? (
            <section aria-label="First morning after import" className="flex flex-col gap-3">
              <h2 className="io-display m-0 text-[26px] leading-[1.2] font-normal">
                Here is what we learned from your last {model.firstMorning.months} months.
              </h2>
              <Card
                pairs={[
                  { label: 'Clients', value: model.firstMorning.clients.toLocaleString('en-US') },
                  {
                    label: 'Suppliers',
                    value: model.firstMorning.suppliers.toLocaleString('en-US'),
                  },
                  {
                    label: 'Part numbers',
                    value: model.firstMorning.parts.toLocaleString('en-US'),
                  },
                ]}
              />
            </section>
          ) : null}
          {model.state === 'calm' &&
          !model.cameIn.length &&
          !model.late.length &&
          !model.doneTotal ? (
            // S35-T02 (board 225): nothing has come in at all yet, so say what fills Today.
            <ListEmpty k="today" />
          ) : model.state === 'calm' ? (
            <CalmState model={model} />
          ) : (
            <NeedsYou needs={model.needs} />
          )}
        </div>
      }
      cameIn={
        <>
          <CameIn rows={model.cameIn} />
          <LateOrAtRisk rows={model.late} />
        </>
      }
      late={<DoneForYou rows={model.done} total={model.doneTotal} />}
      rail={
        jobs.length ? (
          <div className="flex flex-col gap-4">
            {/* S36-T04 (board 223): long jobs, until they finish and for ten minutes after. */}
            <section
              aria-label="Running jobs"
              data-part="running-jobs"
              className="flex flex-col gap-2"
            >
              {jobs.map((j) => (
                <JobProgressCard key={j.id} label={j.label} percent={j.percent} line={j.line} />
              ))}
              <p className="text-io-ink-3 m-0 text-[12px]">
                You can leave this page. Today shows these cards until they finish, and you get a
                note when they do.
              </p>
            </section>
            <TodayRail model={model} />
          </div>
        ) : (
          <TodayRail model={model} />
        )
      }
    />
  )
}
