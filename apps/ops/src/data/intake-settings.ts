import 'server-only'
import { fillTemplate } from '@indus/ops-core'
import { opsDb } from '@indus/ops-db'
import type { OpsUser } from '../lib/access'
import { attachmentSentence, dueSentence } from '../server/assistant/actions/ack-website'
import { countUnconsumed, readIntakeRoute } from '../server/intake/inbox'
import { VISITOR_TEMPLATES, type VisitorTemplateKey } from '../server/intake/settings'
import { getSettingEntries } from '../server/settings/get'

/**
 * Boards 235 and 236 · Settings › Intake (S19-T05). Reads: the monitor and the newest submission (health), the
 * route, the intake settings with their versions and sign-off, desk hours; for 236 the three templates, the sender
 * and the system mail sent to visitors with its delivery status.
 */
const RELATIVE = (from: Date, now: Date) => {
  const m = Math.max(0, Math.round((now.getTime() - from.getTime()) / 60_000))
  return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : m < 48 * 60 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} days ago`
}
const DAY_TIME = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Dubai',
  day: 'numeric',
  month: 'short',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
})
const dayTime = (d: Date) => DAY_TIME.format(d).replace(',', '').replace('Sept', 'Sep')

type Signed = { version: number; awaiting: boolean }

export interface IntakeSettingsPage {
  health: { state: 'live' | 'not_reaching'; line: string; waiting: number }
  route: 'admin' | 'both' | 'ops'
  canEdit: boolean
  intake: { duplicateWindowDays: number; maxUploadMb: number; callbackAlertMinutes: number } & Signed
  spam: { filter: 'off' | 'standard' | 'strict' } & Signed
  alerts: { email: boolean; silenceMinutes: number; who: string } & Signed
  callback: { promiseWording: string; promiseMinutes: number; mergeMinutes: number } & Signed
  hours: string
  lastTest: { at: string | null; okAt: string | null }
}

const signed = (e: { version: number; signoffStatus: string }): Signed => ({
  version: e.version,
  awaiting: e.signoffStatus === 'awaiting',
})

export async function getIntakeSettingsPage(
  user: Pick<OpsUser, 'role'>,
  now = new Date()
): Promise<IntakeSettingsPage> {
  const [[intake, spam, alerts, callback, timing], monitor, newest, route, waiting, owners] =
    await Promise.all([
      getSettingEntries(['intake', 'intake.spam', 'intake.alerts', 'intake.callback', 'send.timing'] as const),
      opsDb.intakeMonitor.findUnique({ where: { id: 1 } }),
      opsDb.websiteSubmission.findFirst({
        where: { isTest: false },
        orderBy: { receivedAt: 'desc' },
        select: { receivedAt: true },
      }),
      readIntakeRoute(),
      countUnconsumed(),
      opsDb.user.findMany({ where: { status: 'active', role: 'owner' }, select: { name: true } }),
    ])
  const down = monitor?.health === 'not_reaching'
  const ownerName = owners[0]?.name.split(/\s+/)[0] ?? 'the Owner'
  const who = alerts.value.recipients.map((r) => (r === 'owner' ? ownerName : 'the Helper')).join(' and ')
  return {
    health: {
      state: down ? 'not_reaching' : 'live',
      line: down
        ? `Website form → Operations: not reaching${monitor?.since ? ` since ${dayTime(monitor.since)}` : ''} · ${waiting} waiting`
        : `Website form → Operations: live · ${newest ? `last submission ${RELATIVE(newest.receivedAt, now)}` : 'no submission yet'}`,
      waiting,
    },
    route,
    canEdit: user.role === 'owner',
    intake: { ...intake.value, ...signed(intake) },
    spam: { filter: spam.value.filter, ...signed(spam) },
    alerts: { email: alerts.value.email, silenceMinutes: alerts.value.silenceMinutes, who, ...signed(alerts) },
    callback: {
      promiseWording: callback.value.promiseWording,
      promiseMinutes: callback.value.promiseMinutes,
      mergeMinutes: callback.value.mergeMinutes,
      ...signed(callback),
    },
    hours: `From desk hours · Mon–Fri ${timing.value.clientHours.start}–${timing.value.clientHours.end} Dubai`,
    lastTest: {
      at: monitor?.lastTestAt?.toISOString() ?? null,
      okAt: monitor?.lastTestOkAt?.toISOString() ?? null,
    },
  }
}

export interface VisitorTemplateView {
  key: VisitorTemplateKey
  tab: string
  subject: string
  body: string
  variables: string[]
  version: number
  awaiting: boolean
  preview: { from: string; to: string; subject: string; body: string }
}

export interface SentLogRow {
  id: string
  when: string
  template: string
  to: string
  status: { label: string; tone: 'ok' | 'warn' | 'bad' | 'n' }
}

export interface VisitorEmailsPage {
  canEdit: boolean
  templates: VisitorTemplateView[]
  selected: VisitorTemplateView
  sender: { mode: 'no_reply' | 'sales'; from: string; replyTo: string; version: number; awaiting: boolean }
  sent: SentLogRow[]
}

/** The neutral sample the preview is filled with (never a real visitor). */
export const SAMPLE = {
  visitorName: 'Sample',
  visitorEmail: 'buyer@example.test',
  visitorPhone: '+000 0000 0000',
  enquiryRef: 'ENQ-2026-0000',
}

const STATUS: Record<string, SentLogRow['status']> = {
  delivered: { label: 'Delivered', tone: 'ok' },
  sent: { label: 'Sent', tone: 'n' },
  delayed: { label: 'Delayed', tone: 'warn' },
  bounced: { label: 'Bounced', tone: 'bad' },
  complained: { label: 'Marked as spam', tone: 'warn' },
  suppressed_preview: { label: 'Not sent (preview)', tone: 'n' },
  failed: { label: 'Failed', tone: 'bad' },
}

/** The Helper sees "s…@example.test": the visitor's address is personal data. */
export function maskAddress(address: string, helper: boolean): string {
  if (!helper) return address
  const [local, domain] = address.split('@')
  return `${(local ?? '').slice(0, 1)}…@${domain ?? ''}`
}

export async function getVisitorEmailsPage(
  user: Pick<OpsUser, 'role'>,
  tab: VisitorTemplateKey
): Promise<VisitorEmailsPage> {
  const [rows, [sender, visitor, callback, company], sent] = await Promise.all([
    opsDb.emailTemplate.findMany({
      where: { key: { in: VISITOR_TEMPLATES.map((t) => t.key) } },
      select: {
        key: true,
        subjectTemplate: true,
        bodyTemplate: true,
        variables: true,
        version: true,
        signoffStatus: true,
      },
    }),
    getSettingEntries(['visitor.sender', 'intake.visitor', 'intake.callback', 'company.profile'] as const),
    opsDb.outboundEmail.findMany({
      where: {
        channel: 'system',
        kind: { in: ['visitor_acknowledgement', 'visitor_callback_confirmation', 'visitor_callback_missed'] },
      },
      orderBy: { createdAt: 'desc' },
      take: 20,
      select: { id: true, createdAt: true, kind: true, toAddresses: true, status: true, deliveryStatus: true },
    }),
  ])
  const values = {
    visitor_name: SAMPLE.visitorName,
    enquiry_ref: SAMPLE.enquiryRef,
    reply_within_working_days: visitor.value.replyWithinWorkingDays,
    company_phone: company.value.phone || '{company_phone}',
    company_name: company.value.tradingName || company.value.legalName || '{company_name}',
    due_sentence: dueSentence(null, callback.value.promiseWording),
    visitor_phone: SAMPLE.visitorPhone,
    sales_address: sender.value.replyTo,
  }
  const from = sender.value.mode === 'sales' ? sender.value.replyTo : sender.value.from
  const templates = VISITOR_TEMPLATES.map((t): VisitorTemplateView => {
    const r = rows.find((x) => x.key === t.key)
    const subject = r?.subjectTemplate ?? ''
    const body = r?.bodyTemplate ?? ''
    const optional = (x: string) => x.replaceAll('{attachment_sentence}', attachmentSentence([], ''))
    return {
      key: t.key,
      tab: t.tab,
      subject,
      body,
      variables: r?.variables ?? [],
      version: r?.version ?? 0,
      awaiting: r?.signoffStatus === 'awaiting',
      preview: {
        from,
        to: SAMPLE.visitorEmail,
        subject: fillTemplate(optional(subject), values).text,
        body: fillTemplate(optional(body), values).text.replace(/\n{3,}/g, '\n\n').trim(),
      },
    }
  })
  const label = (kind: string) => VISITOR_TEMPLATES.find((t) => t.kind === kind)?.tab ?? kind
  const helper = user.role === 'helper'
  return {
    canEdit: user.role === 'owner',
    templates,
    selected: templates.find((t) => t.key === tab) ?? templates[0]!,
    sender: {
      mode: sender.value.mode,
      from: sender.value.from,
      replyTo: sender.value.replyTo,
      version: sender.version,
      awaiting: sender.signoffStatus === 'awaiting',
    },
    sent: sent.map((s) => ({
      id: s.id,
      when: dayTime(s.createdAt),
      template: label(s.kind),
      to: maskAddress(s.toAddresses[0] ?? '', helper),
      status: STATUS[s.deliveryStatus ?? s.status] ?? { label: s.status, tone: 'n' },
    })),
  }
}
