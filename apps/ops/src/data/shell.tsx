import 'server-only'
import { opsDb } from '@indus/ops-db'
import { pillForMailbox } from '@indus/ops-core'
import { worstAssistantStatus } from '@indus/ops-ui/shell'
import { BannerAction, type SystemBanner } from '@indus/ops-ui/status'
import type { AssistantStatus } from '@indus/ops-ui/types'
import { cookies } from 'next/headers'
import { cache } from 'react'
import type { OpsUser } from '../lib/access-core'
import { env } from '../lib/env'
import { firstName } from '../lib/setup-steps'
import { assistantPauseState } from '../server/assistant/pause'
import { getSystemBanners } from './banners'
import { setupProgress } from './setup'
import { getCircuit } from '../server/integrations/provider-circuit'

/** The sidebar's identity line prints the mailbox's local part; anything else prints "—". */
export type ShellMailbox = 'sales@' | 'purchase@' | null

/**
 * The signed-in person's primary mailbox, for "Signed in as … · sales@". One query while nobody has a
 * mailbox (S02–S04), two once they do: the column has no Prisma relation. Wrapped in cache() so the layout
 * and a page asking in the same request share it.
 */
export const getShellMailbox = cache(async (userId: string): Promise<ShellMailbox> => {
  const user = await opsDb.user.findUnique({
    where: { id: userId },
    select: { primaryMailboxId: true },
  })
  if (!user?.primaryMailboxId) return null
  const mailbox = await opsDb.mailbox.findUnique({
    where: { id: user.primaryMailboxId },
    select: { address: true },
  })
  return mailboxLabel(mailbox?.address)
})

/** `sales@indushydraulics.me` → `sales@`; any other address → null. */
export function mailboxLabel(address: string | null | undefined): ShellMailbox {
  const local = address?.split('@')[0]?.toLowerCase()
  return local === 'sales' || local === 'purchase' ? `${local}@` : null
}

/**
 * Outside production, the cookie `ops_fixture_banners=1` turns on three neutral fixture banners (mailbox
 * disconnected, sync delayed, an info note) so the one-banner rule (C23) can be seen and tested: only the
 * mailbox banner shows, with "+2 more". Never read in production.
 */
export const FIXTURE_BANNERS_COOKIE = 'ops_fixture_banners'

export function fixtureBanners(): SystemBanner[] {
  return [
    {
      kind: 'info',
      props: { tone: 'info', children: 'Zoho Books last synced 08:00. Next sync in 4 minutes.' },
    },
    {
      kind: 'sync-delayed',
      props: {
        tone: 'warn',
        title: 'purchase@ sync delayed.',
        children: 'New mail may take a few minutes longer to appear.',
      },
    },
    {
      kind: 'mailbox-disconnected',
      props: {
        tone: 'bad',
        title: 'sales@ disconnected.',
        children: 'Gmail stopped syncing at 09:12. Nothing is sent until it reconnects.',
        actions: <BannerAction href="/settings/mailboxes">Reconnect</BannerAction>,
      },
    },
  ]
}

/**
 * System banners under the page header (C23, S08): mailbox disconnected, Assistant paused, sync delayed,
 * Zoho disconnected. The shell shows the most severe one with "+n more". S04-T08: the board 89 mailbox and
 * pause states (data/banners.tsx); fixtures outside production behind FIXTURE_BANNERS_COOKIE.
 */
export async function getShellBanners(
  user?: Pick<OpsUser, 'role' | 'id' | 'initials'>
): Promise<SystemBanner[]> {
  const banners: SystemBanner[] = user ? await getSystemBanners(user) : []
  if (user?.role === 'helper') {
    const setup = await helperSetupBanner()
    if (setup) banners.push(setup)
  }
  if (env().APP_ENV === 'production') return banners
  const jar = await cookies()
  return jar.get(FIXTURE_BANNERS_COOKIE)?.value === '1'
    ? [...fixtureBanners(), ...banners]
    : banners
}

/**
 * Board 84b "Helper signs in during setup" (S03-T03): while the Owner's setup checklist is incomplete,
 * a Helper sees "Setup in progress by <owner first name> · n of 6." on every console page. Two small
 * reads (the checklist, cached per request; the Owner's name), for Helpers only.
 */
export async function helperSetupBanner(): Promise<SystemBanner | null> {
  const [progress, owner] = await Promise.all([
    setupProgress(),
    opsDb.user.findFirst({
      where: { role: 'owner', status: 'active' },
      select: { name: true },
    }),
  ])
  if (progress.complete) return null
  const who = owner ? firstName(owner.name) : 'the Owner'
  return {
    kind: 'info',
    props: {
      tone: 'info',
      title: `Setup in progress by ${who} · ${progress.done} of ${progress.total}.`,
      children: 'You can look around; enquiries appear once his mailboxes are connected.',
    },
  }
}

/**
 * Every current Assistant and mailbox state, for the pill (it shows the worst, C23). S04-T09: each mailbox's
 * state maps to red (disconnected, token expired, revoked), amber (behind, limit reached) or paused, and the
 * pause row adds 'paused'; the label names the mailbox behind the worst state. One small query.
 */
export async function getShellAssistantStates(
  viewer?: { id: string },
  now = new Date()
): Promise<{ states: AssistantStatus[]; label?: string; summary?: string }> {
  const [rows, pause, activity, circuit] = await Promise.all([
    opsDb.mailbox.findMany({ select: { address: true, status: true }, orderBy: { createdAt: 'asc' } }),
    assistantPauseState(),
    weekActivity(now),
    getCircuit('anthropic'),
  ])
  const summary = `${activity.week} ${activity.week === 1 ? 'action' : 'actions'} this week${
    activity.last ? ` · last ${agoText(activity.last, now)}` : ''
  }`
  const states: AssistantStatus[] = ['running']
  if (pause) states.push('paused')
  // S36-T01 (board 220): the AI service not responding parks the Assistant like a pause.
  const aiDown = circuit.state !== 'closed'
  if (aiDown) states.push('paused')
  const flagged = rows
    .map((r) => ({ address: r.address, pill: pillForMailbox(r.status) }))
    .filter((r): r is { address: string; pill: 'disconnected' | 'behind' | 'paused' } => r.pill !== null)
  states.push(...flagged.map((f) => f.pill))
  const worst = worstAssistantStatus(states)
  const culprit = flagged.find((f) => f.pill === worst)
  if (worst === 'paused' && !pause && aiDown) return { states, label: 'Reading delayed', summary }
  if (worst === 'paused' && pause) {
    // "Paused by you" is the pill's own word; anyone else sees who paused it.
    if (viewer && pause.pausedById && pause.pausedById !== viewer.id) {
      const by = await opsDb.user.findUnique({ where: { id: pause.pausedById }, select: { initials: true } })
      return { states, label: `Paused by ${by?.initials ?? 'the Owner'}`, summary }
    }
    return { states, summary }
  }
  if (!culprit) return { states, summary }
  const local = `${culprit.address.split('@')[0]}@`
  const words = { disconnected: 'disconnected', behind: 'behind', paused: 'paused' }[culprit.pill]
  return { states, label: `${local} ${words}`, summary }
}

/** The pill popover's numbers, cached per process for a minute (the layout runs on every page). */
let activityCache: { at: number; week: number; last: Date | null } | null = null
async function weekActivity(now: Date): Promise<{ week: number; last: Date | null }> {
  if (activityCache && now.getTime() - activityCache.at < 60_000) return activityCache
  const [week, last] = await Promise.all([
    opsDb.assistantAction.count({
      where: { createdAt: { gte: new Date(now.getTime() - 7 * 86_400_000) } },
    }),
    opsDb.assistantAction.findFirst({ orderBy: { createdAt: 'desc' }, select: { createdAt: true } }),
  ])
  activityCache = { at: now.getTime(), week, last: last?.createdAt ?? null }
  return activityCache
}

function agoText(at: Date, now: Date): string {
  const min = Math.max(0, Math.round((now.getTime() - at.getTime()) / 60_000))
  if (min < 1) return 'just now'
  if (min < 60) return `${min} min ago`
  const h = Math.round(min / 60)
  if (h < 24) return `${h} h ago`
  const d = Math.round(h / 24)
  return `${d} ${d === 1 ? 'day' : 'days'} ago`
}
