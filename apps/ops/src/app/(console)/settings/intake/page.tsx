import type { Route } from 'next'
import Link from 'next/link'
import { Check, Chip, SignoffTag } from '@indus/ops-ui/status'
import IntakeMonitorCard from '../../../../components/settings/intake/IntakeMonitorCard'
import IntakeSettingsForm from '../../../../components/settings/intake/IntakeSettingsForm'
import TestSubmissionButton from '../../../../components/settings/intake/TestSubmissionButton'
import { getIntakeMonitorCard } from '../../../../data/intake-monitor'
import { getIntakeSettingsPage } from '../../../../data/intake-settings'
import { requireOpsUser } from '../../../../lib/access'
import { signInFor } from '../../../../lib/page-access'

/**
 * Board 235 · Settings › Intake (S19-T05; T7 body, the layout draws the header and sub-nav). Whether website
 * forms reach Operations, with a test submission through the website's own outbox; the route (read-only until the
 * cutover); what a website RFQ and a call-back do; the duplicates rule; and, for the Owner, the values themselves.
 * Every value is a settings row awaiting sign-off until the Owner confirms it.
 */
const SPAM = { off: 'Off', standard: 'Standard', strict: 'Strict' } as const
const ROUTE = {
  admin: 'admin · website only',
  both: 'both · dark run',
  ops: 'ops · Operations acknowledges',
} as const

function Row({
  label,
  value,
  awaiting,
}: {
  label: string
  value: React.ReactNode
  awaiting?: boolean
}) {
  return (
    <div className="flex items-center justify-between gap-4 py-1 text-[12.5px]">
      <dt>{label}</dt>
      <dd className="m-0 flex items-center gap-2 text-right">
        {value}
        {awaiting ? <SignoffTag /> : null}
      </dd>
    </div>
  )
}

export default async function SettingsIntakePage() {
  const user = await requireOpsUser().catch(signInFor(`/settings/intake`))
  const [p, monitor] = await Promise.all([getIntakeSettingsPage(user), getIntakeMonitorCard()])
  const live = p.health.state === 'live'
  return (
    <div data-built="intake-settings" className="flex flex-col gap-5">
      <section
        aria-label="Intake health"
        className="border-io-line flex items-center justify-between gap-4 border-b pb-4"
      >
        <p className="m-0 flex items-start gap-2.5 text-[13px]">
          <Check
            mark={live ? 'ok' : 'bad'}
            label={live ? 'Live' : 'Not reaching'}
            className="mt-0.5"
          />
          <span className={live ? '' : 'text-io-bad'}>{p.health.line}</span>
        </p>
        <TestSubmissionButton />
      </section>
      {live ? null : (
        <details className="bg-io-bad-tint rounded-io-card px-5 py-3">
          <summary className="io-focus text-io-bad cursor-pointer text-[13px] font-medium">
            How to roll back
          </summary>
          <p className="text-io-ink m-0 mt-2 text-[12.5px] leading-[1.55]">
            Nothing is lost while forms are not reaching Operations: the website still records and
            emails every form, and Operations replays every waiting row when it recovers. If it does
            not recover, the website route goes back to admin (website only): from Settings › Data ›
            Cutover once that ships (S21); until then by the intake route runbook in the Operations
            engineering notes, run by the developer with the database owner role.
          </p>
        </details>
      )}
      <p className="text-io-ink-2 m-0 flex items-center gap-2 text-[12.5px]">
        Route <Chip tone={p.route === 'admin' ? 'n' : 'acc'} label={ROUTE[p.route]} /> Switched at
        the cutover (Settings › Data › Cutover).
      </p>
      <div className="grid grid-cols-2 items-start gap-5">
        <div className="flex flex-col gap-5">
          <section
            aria-label="Website RFQ form"
            className="bg-io-card border-io-line rounded-io-card flex flex-col gap-3 border p-5"
          >
            <h2 className="io-eyebrow m-0">Website RFQ form</h2>
            <dl className="border-io-line rounded-io-ctl m-0 border px-3.5 py-2.5">
              <Row label="Creates" value="Enquiry" />
              <Row
                label="Acknowledgement"
                value={
                  <Link
                    href={'/settings/intake/visitor-emails' as Route}
                    className="text-io-accent io-focus rounded-io-tag underline underline-offset-2"
                  >
                    RFQ received · board 236
                  </Link>
                }
              />
              <Row
                label="Internal alert"
                value={`In-app to ${p.alerts.who} · email ${p.alerts.email ? 'on' : 'off'}`}
                awaiting={p.alerts.awaiting}
              />
              <Row label="Spam filter" value={SPAM[p.spam.filter]} awaiting={p.spam.awaiting} />
              <Row
                label="Attachment limit"
                value={`${p.intake.maxUploadMb} MB`}
                awaiting={p.intake.awaiting}
              />
            </dl>
          </section>
          <section
            aria-label="Duplicates"
            className="bg-io-card border-io-line rounded-io-card flex flex-col gap-2 border p-5"
          >
            <h2 className="io-eyebrow m-0">Duplicates</h2>
            <p className="text-io-ink-2 m-0 text-[12.5px] leading-[1.55]">
              Same email or phone within {p.intake.duplicateWindowDays} days joins the open lead or
              enquiry, with the new message added. An RFQ and a call-back within{' '}
              {p.callback.mergeMinutes} minutes are one enquiry.
            </p>
          </section>
        </div>
        <section
          aria-label="Call-back popup"
          className="bg-io-card border-io-line rounded-io-card flex flex-col gap-3 border p-5"
        >
          <h2 className="io-eyebrow m-0">Call-back popup</h2>
          <div className="border-io-line rounded-io-ctl flex flex-col gap-1.5 border px-3.5 py-3">
            <p className="io-eyebrow text-io-ink-2 m-0 flex items-center gap-2">
              Promise wording {p.callback.awaiting ? <SignoffTag /> : null}
            </p>
            <p className="m-0 text-[13px]">{p.callback.promiseWording}</p>
          </div>
          <dl className="border-io-line rounded-io-ctl m-0 border px-3.5 py-2.5">
            <Row
              label="Hours"
              value={
                <Link
                  href={'/settings/sending' as Route}
                  className="io-focus rounded-io-tag hover:underline"
                >
                  {p.hours}
                </Link>
              }
            />
            <Row
              label="Alert"
              value={`At ${p.intake.callbackAlertMinutes} minutes, then at the promise`}
              awaiting={p.intake.awaiting}
            />
            <Row label="Who" value={p.alerts.who} />
          </dl>
        </section>
      </div>
      <IntakeMonitorCard card={monitor} />
      {p.canEdit ? <IntakeSettingsForm page={p} /> : null}
    </div>
  )
}
