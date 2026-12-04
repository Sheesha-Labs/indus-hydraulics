import { fmtClock, fmtDayMonth, fmtWeekdayDay, zoneLabel, type PlanStep } from '@indus/ops-core'
import { Card } from '@indus/ops-ui/card'
import { Chip } from '@indus/ops-ui/status'
import { DataTable, type Column } from '@indus/ops-ui/table'
import Link from 'next/link'
import type { TenderCockpit } from '../../data/tender'
import CallSuppliersButton from './CallSuppliersButton'
import PlanStepButton from './PlanStepButton'
import TenderStateControls from './TenderStateControls'

/**
 * Board 172 · Tender flag and timeline (S32-T01): the working-back plan (Step · Plan · Actual · Status, late rows
 * tinted bad), the footnote from the lead-days setting, and the rail: the Delay card when suppliers are past
 * reply-by (its "Call …" is the page's one primary) and the Tender card. Without a delay the page has no primary.
 */
const DUBAI = 'Asia/Dubai'
const WORDS = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten']
const n = (k: number) => WORDS[k] ?? String(k)
const plural = (k: number, w: string) => `${n(k)} ${w}${k === 1 ? '' : 's'}`

function when(s: Pick<PlanStep, 'dateOnly' | 'key'>, d: Date): string {
  if (s.dateOnly) return fmtWeekdayDay(d, DUBAI)
  const base = `${fmtWeekdayDay(d, DUBAI)} ${fmtClock(d, DUBAI)}`
  return s.key === 'bid_closing' ? `${base} ${zoneLabel(d, DUBAI).split(' ')[0]}` : base
}

function statusChip(s: PlanStep) {
  switch (s.status) {
    case 'done':
      return <Chip tone="ok" label="Done" />
    case 'late':
      return (
        <Chip
          tone="bad"
          label={s.key === 'supplier_reply_by' && s.lateCount > 0 ? `${s.lateCount} late` : 'Late'}
        />
      )
    case 'at_risk':
      return <Chip tone="warn" label="At risk" />
    case 'hard_deadline':
      return <Chip tone="bad" label="Hard deadline" />
    default:
      return <Chip tone="n" label="Planned" />
  }
}

const METHOD: Record<TenderCockpit['tender']['submissionMethod'], string> = {
  portal: 'Portal · posted by hand',
  email: 'Email · sent after the Owner approves',
  hand_delivery: 'Hand delivery',
}

function bidBond(t: TenderCockpit['tender']): string {
  if (!t.bidBondRequired) return 'Not required'
  const parts = [
    t.bidBondPct ? `${Number(t.bidBondPct)}%` : null,
    t.bidBondAmount && t.bidBondCurrency
      ? `${t.bidBondCurrency} ${Number(t.bidBondAmount).toLocaleString('en-US')}`
      : null,
  ].filter(Boolean)
  return parts.length ? `Required · ${parts.join(' · ')}` : 'Required'
}

function names(list: readonly string[]): string {
  if (list.length <= 1) return list[0] ?? ''
  if (list.length === 2) return `${list[0]} and ${list[1]}`
  return `${list.slice(0, -1).join(', ')} and ${list.at(-1)}`
}

export default function TimelineSection({ c }: { c: TenderCockpit }) {
  const { plan, tender: t, enquiry } = c
  const ref = enquiry.ref
  const editable = ['compare_and_price', 'internal_review'] as const
  const columns: Column<PlanStep>[] = [
    { key: 'step', label: 'Step', type: 'text', value: (s) => s.label },
    { key: 'plan', label: 'Plan', type: 'muted', value: (s) => when(s, s.plannedAt) },
    {
      key: 'actual',
      label: 'Actual',
      type: 'muted',
      value: (s) =>
        (editable as readonly string[]).includes(s.key) && t.status === 'preparing' ? (
          <span className="flex items-center gap-2">
            {s.actualAt ? when(s, s.actualAt) : '—'}
            <PlanStepButton
              enquiryRef={ref}
              stepKey={s.key as (typeof editable)[number]}
              done={!!s.actualAt}
              label={s.label}
            />
          </span>
        ) : s.actualAt && s.key !== 'bid_closing' ? (
          when({ ...s, dateOnly: s.key === 'supplier_rfqs_out' ? true : s.dateOnly }, s.actualAt)
        ) : (
          '—'
        ),
    },
    { key: 'status', label: 'Status', type: 'text', value: (s) => statusChip(s) },
  ]
  const late = plan.delay.lateRecipients
  const suppliers = [...new Set(late.map((r) => r.supplierName))]
  const groups = [...new Set(late.map((r) => r.groupLabel).filter((g): g is string => !!g))]
  const callLabel =
    suppliers.length === 1
      ? `Call ${suppliers[0]}`
      : suppliers.length === 2
        ? 'Call both suppliers'
        : `Call all ${suppliers.length} suppliers`
  const lead = plan.settings.submissionLeadWorkingDays
  const slack = plan.delay.slackToSubmission
  return (
    <div className="grid grid-cols-[minmax(0,1fr)_400px] gap-5">
      <div className="flex min-w-0 flex-col gap-3">
        <section
          aria-labelledby="plan-eyebrow"
          className="rounded-io-card border-io-line bg-io-card overflow-hidden border"
        >
          <div className="flex items-center justify-between gap-3 px-[14px] py-3">
            <h2 id="plan-eyebrow" className="io-eyebrow">
              Working-back plan
            </h2>
            <span className="text-io-ink-3 text-[12px]">
              Computed by the Assistant from closing time
            </span>
          </div>
          <DataTable
            caption="Working-back plan"
            bare
            hover={false}
            gridClass="grid-cols-[minmax(0,1.5fr)_130px_150px_120px]"
            columns={columns}
            rows={plan.steps}
            rowKey={(s) => s.key}
            rowTone={(s) => (s.status === 'late' ? 'bad' : undefined)}
          />
        </section>
        <p className="text-io-ink-3 text-[12px]">
          Submission is planned {plural(lead, 'working day')} before closing. Late steps are red
          against the plan.
        </p>
      </div>
      <div className="flex min-w-0 flex-col gap-3">
        {late.length > 0 ? (
          <Card eyebrow="Delay" className="border-io-bad-hover-line">
            <div className="border-io-line flex items-start justify-between gap-3 border-t pt-3">
              <div className="flex min-w-0 gap-2.5">
                <span
                  aria-hidden="true"
                  className="bg-io-bad-tint text-io-bad rounded-io-pill mt-0.5 flex size-4 flex-none items-center justify-center text-[10px]"
                >
                  ×
                </span>
                <div className="flex min-w-0 flex-col gap-1">
                  <p className="text-io-ink text-[13px]">
                    {names(suppliers)} past reply-by ({fmtDayMonth(plan.delay.replyBy!, DUBAI)})
                  </p>
                  <p className="text-io-ink-3 text-[12px]">
                    {groups.length ? `${groups.join(' and ')}; ` : ''}
                    {plan.delay.slips
                      ? `compare slips to ${fmtWeekdayDay(plan.delay.projectedCompare!, DUBAI)}`
                      : `compare still planned for ${fmtWeekdayDay(plan.delay.projectedCompare!, DUBAI)}`}
                  </p>
                </div>
              </div>
              <Link
                href={`/enquiries/${ref}/rfqs`}
                className="text-io-accent io-focus rounded-io-tag text-[12.5px] font-medium hover:underline"
              >
                Tracker
              </Link>
            </div>
            <p className="text-io-ink-2 text-[13px]">
              {slack !== null && slack >= 1
                ? `Compare can still finish by ${fmtDayMonth(plan.delay.projectedCompare!, DUBAI)}, leaving ${plural(slack, 'working day')} for review and submission.`
                : `Compare slips past the plan: no working day is left for review before submission.`}
            </p>
            <div>
              <CallSuppliersButton enquiryRef={ref} label={callLabel} />
            </div>
          </Card>
        ) : null}
        <Card
          eyebrow="Tender"
          {...(t.status === 'preparing'
            ? {
                link: {
                  label: 'Edit tender dates',
                  href: `/enquiries/${ref}/tender/timeline?tender=edit`,
                },
              }
            : {})}
          pairs={[
            { label: 'Buyer', value: t.buyerName ?? 'Not set' },
            { label: 'Submission', value: METHOD[t.submissionMethod] },
            { label: 'Bid bond', value: bidBond(t) },
            {
              label: 'Follow-up',
              value: plan.settings.noChasingBeforeAward
                ? 'No chasing before the award date'
                : 'Follow-ups as usual',
            },
            ...(t.awardExpectedAt
              ? [{ label: 'Award expected', value: fmtDayMonth(t.awardExpectedAt, DUBAI) }]
              : []),
          ]}
          kvLabelWidth={110}
        >
          {t.status === 'preparing' ? (
            <TenderStateControls
              enquiryRef={ref}
              bidBondRequired={t.bidBondRequired}
              portalRegistrationRequired={t.portalRegistrationRequired}
            />
          ) : null}
        </Card>
      </div>
    </div>
  )
}
