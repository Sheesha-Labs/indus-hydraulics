import 'server-only'
import { INTAKE_EVENT_NAME } from '@indus/intake'
import { opsDb } from '@indus/ops-db'
import { emitEvent } from '../../inngest/emit'
import { SafeError } from '../../lib/safe-message'
import { TX_OPTIONS } from '../../lib/tx-options'
import { writeTracked } from '../assistant/write-tracked'
import { settingSubjectId } from '../settings/subject-id'
import { sendTestEvent } from './inbox'

/**
 * Settings › Intake (S19-T05, boards 235, 236). Intake values are settings rows (the settings service edits them);
 * this module holds what is not a settings row: the three visitor email templates and the test submission.
 *
 * Templates: content in the database, edited by the Owner with a version check; every placeholder must be one of
 * the template's own merge fields (a phone, an address or a company name is a merge field from Settings ›
 * Company, never typed into the copy); an edit leaves the template "awaiting" until the Owner signs it off.
 */
export const VISITOR_TEMPLATES = [
  { key: 'visitor_rfq_received', tab: 'RFQ received', kind: 'visitor_acknowledgement' },
  {
    key: 'visitor_callback_confirmed',
    tab: 'Call-back confirmed',
    kind: 'visitor_callback_confirmation',
  },
  { key: 'visitor_callback_missed', tab: 'We tried to call you', kind: 'visitor_callback_missed' },
] as const
export type VisitorTemplateKey = (typeof VISITOR_TEMPLATES)[number]['key']

/** Placeholders in the text that are not among `allowed`. */
export function unknownFields(text: string, allowed: readonly string[]): string[] {
  const found = [...text.matchAll(/\{([a-z_]+)\}/g)].map((m) => m[1]!)
  return [...new Set(found.filter((f) => !allowed.includes(f)))]
}

/** A phone number typed into the copy (seven or more digits with spacing): it belongs in a merge field. */
export function hasLiteralPhone(text: string): boolean {
  // A leading + or 0, not inside a reference such as ENQ-2026-0451.
  return /(?<![\w-])(?:\+|0)\d[\d\s().-]{5,}\d/.test(text)
}

export async function updateVisitorTemplate(
  i: { key: VisitorTemplateKey; subject: string; body: string; expectedVersion: number },
  by: { id: string }
): Promise<{ version: number }> {
  const subject = i.subject.trim()
  const body = i.body.replace(/\r\n/g, '\n').trim()
  if (!subject) throw new SafeError('Write a subject.')
  if (!body) throw new SafeError('Write the email.')
  if (subject.length > 200 || body.length > 4_000)
    throw new SafeError('That is too long for a visitor email.')
  return opsDb.$transaction(async (tx) => {
    const t = await tx.emailTemplate.findUnique({
      where: { key: i.key },
      select: {
        id: true,
        version: true,
        variables: true,
        subjectTemplate: true,
        bodyTemplate: true,
      },
    })
    if (!t) throw new SafeError('That template does not exist.')
    if (t.version !== i.expectedVersion)
      throw new SafeError('Someone changed this email a moment ago. The page shows the latest.')
    const bad = unknownFields(`${subject}\n${body}`, t.variables)
    if (bad.length)
      throw new SafeError(
        `Unknown merge field${bad.length === 1 ? '' : 's'}: ${bad.map((b) => `{${b}}`).join(', ')}`
      )
    if (hasLiteralPhone(`${subject}\n${body}`))
      throw new SafeError(
        'Use {company_phone} for the phone number; it comes from Settings › Company.'
      )
    await writeTracked(
      tx,
      {
        actor: { kind: 'user', id: by.id },
        subjectType: 'settings',
        subjectId: settingSubjectId(`email_template.${i.key}`),
        changes: [
          {
            field: `${i.key}.subject`,
            before: t.subjectTemplate,
            after: subject,
            kind: 'settings',
          },
          { field: `${i.key}.body`, before: t.bodyTemplate, after: body, kind: 'settings' },
        ],
        note: 'Visitor email edited · awaiting sign-off',
      },
      (x) =>
        x.emailTemplate.update({
          where: { id: t.id },
          data: {
            subjectTemplate: subject,
            bodyTemplate: body,
            version: { increment: 1 },
            updatedById: by.id,
            signoffStatus: 'awaiting',
            signedOffById: null,
            signedOffAt: null,
          },
        })
    )
    return { version: t.version + 1 }
  }, TX_OPTIONS)
}

/**
 * "Send a test submission" (board 235): one flagged row through the website's own outbox (ops.intake_test_event),
 * then the same event the storefront sends. The page watches intake_monitor.lastTestOkAt.
 */
export async function sendTestSubmission(
  now = new Date()
): Promise<{ id: string; sentAt: string }> {
  const id = await sendTestEvent()
  await opsDb.intakeMonitor.updateMany({
    where: { id: 1 },
    data: { lastTestAt: now, updatedAt: now },
  })
  await emitEvent({ name: INTAKE_EVENT_NAME, id: `intake:${id}`, data: { id } })
  return { id, sentAt: now.toISOString() }
}

export async function testStatus(since: string): Promise<{ received: string | null }> {
  const m = await opsDb.intakeMonitor.findUnique({
    where: { id: 1 },
    select: { lastTestOkAt: true },
  })
  const ok = m?.lastTestOkAt
  return {
    received: ok && ok.getTime() >= new Date(since).getTime() - 1_000 ? ok.toISOString() : null,
  }
}
