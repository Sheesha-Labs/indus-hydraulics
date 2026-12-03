'use client'

import { Button, RadioGroup, Select } from '@indus/ops-ui/controls'
import { useRouter } from 'next/navigation'
import { useState, useTransition } from 'react'
import {
  addItpItemAction,
  bookInspectionAction,
  certificateAction,
  checkNotApplicableAction,
  decisionAction,
  itpResultAction,
} from '../../../app/(console)/orders/[ref]/inspection/actions/inspection'

/** Board 42 · the inspection tab's controls (S25-T02). Every value goes to a server action; the checks run there. */
type R = Promise<{ success: boolean; error?: string; data?: unknown }>
const field =
  'border-io-stroke rounded-io-ctl bg-io-card io-focus-field h-8 border px-2 text-[12.5px]'

function useRun() {
  const router = useRouter()
  const [pending, start] = useTransition()
  const [message, setMessage] = useState<string | null>(null)
  const run = (p: () => R, done: (d: unknown) => string | null = () => null) =>
    start(async () => {
      setMessage(null)
      const r = await p()
      if (!r.success) return setMessage(r.error ?? 'That did not work.')
      setMessage(done(r.data))
      router.refresh()
    })
  return { pending, message, run }
}

export function BookForm({ orderRef, poId }: { orderRef: string; poId: string }) {
  const { pending, message, run } = useRun()
  const [location, setLocation] = useState('')
  const [date, setDate] = useState('')
  const [kind, setKind] = useState<'client_tpi' | 'third_party' | 'indus' | 'supplier_self'>(
    'client_tpi'
  )
  const [name, setName] = useState('')
  return (
    <div className="flex flex-col gap-2 text-[12.5px]">
      <label className="flex flex-col gap-1">
        Location
        <input
          value={location}
          onChange={(e) => setLocation(e.currentTarget.value)}
          className={field}
        />
      </label>
      <label className="flex flex-col gap-1">
        Date
        <input
          type="date"
          value={date}
          onChange={(e) => setDate(e.currentTarget.value)}
          className={`${field} tabular-nums`}
        />
      </label>
      <Select
        inlineLabel="Inspector"
        value={kind}
        onChange={(e) => setKind(e.currentTarget.value as typeof kind)}
        options={[
          { value: 'client_tpi', label: 'Client-nominated TPI' },
          { value: 'third_party', label: 'Third party' },
          { value: 'indus', label: 'Indus' },
          { value: 'supplier_self', label: 'Supplier’s own' },
        ]}
      />
      <label className="flex flex-col gap-1">
        Inspector’s name or company
        <input value={name} onChange={(e) => setName(e.currentTarget.value)} className={field} />
      </label>
      <Button
        size="sm"
        variant="secondary"
        disabled={pending || location.trim().length < 2 || !date}
        onClick={() =>
          run(() =>
            bookInspectionAction({
              orderRef,
              supplierPoId: poId,
              location,
              scheduledAt: date,
              inspectorKind: kind,
              inspectorName: name.trim() || null,
            })
          )
        }
      >
        Book inspection
      </Button>
      {message ? <output className="text-io-ink-2 text-[12px]">{message}</output> : null}
    </div>
  )
}

export function ItpResult({
  orderRef,
  itemId,
  value,
  label,
}: {
  orderRef: string
  itemId: string
  value: string
  label: string
}) {
  const { pending, message, run } = useRun()
  return (
    <span className="inline-flex items-center gap-2">
      <select
        aria-label={`Result: ${label}`}
        value={value}
        disabled={pending}
        onChange={(e) => {
          const result = e.currentTarget.value as 'open' | 'pass' | 'fail' | 'not_applicable'
          run(() => itpResultAction({ orderRef, itemId, result, note: null }))
        }}
        className={field}
      >
        <option value="open">Open</option>
        <option value="pass">Pass</option>
        <option value="fail">Fail</option>
        <option value="not_applicable">Not applicable</option>
      </select>
      {message ? <output className="text-io-bad text-[11.5px]">{message}</output> : null}
    </span>
  )
}

export function NotApplicable({
  orderRef,
  checkId,
  on,
}: {
  orderRef: string
  checkId: string
  on: boolean
}) {
  const { pending, run } = useRun()
  return (
    <Button
      size="sm"
      variant="ghost"
      disabled={pending}
      onClick={() => run(() => checkNotApplicableAction({ orderRef, checkId, notApplicable: !on }))}
    >
      {on ? 'Require' : 'Not applicable'}
    </Button>
  )
}

export function CertificateForm({
  orderRef,
  inspectionId,
  lines,
}: {
  orderRef: string
  inspectionId: string
  lines: number[]
}) {
  const { pending, message, run } = useRun()
  const [kind, setKind] = useState<
    'mill_test_certificate' | 'certificate_of_conformity' | 'certificate_of_origin' | 'test_report'
  >('mill_test_certificate')
  const [line, setLine] = useState(lines[0] ? String(lines[0]) : '')
  const [number, setNumber] = useState('')
  const [heats, setHeats] = useState('')
  const [sets, setSets] = useState('')
  const [grade, setGrade] = useState('')
  const [point, setPoint] = useState('')
  const [pointType, setPointType] = useState<'review' | 'witness' | 'hold_point'>('hold_point')
  return (
    <div className="flex flex-col gap-2 text-[12.5px]">
      <Select
        inlineLabel="Certificate"
        value={kind}
        onChange={(e) => setKind(e.currentTarget.value as typeof kind)}
        options={[
          { value: 'mill_test_certificate', label: 'Mill test certificate' },
          { value: 'certificate_of_conformity', label: 'Certificate of conformity' },
          { value: 'certificate_of_origin', label: 'Certificate of origin' },
          { value: 'test_report', label: 'Test report' },
        ]}
      />
      <Select
        inlineLabel="Covers"
        value={line}
        onChange={(e) => setLine(e.currentTarget.value)}
        options={[
          { value: '', label: 'The whole PO' },
          ...lines.map((l) => ({ value: String(l), label: `Line ${l}` })),
        ]}
      />
      <div className="grid grid-cols-2 gap-2">
        <label className="flex flex-col gap-1">
          Number
          <input
            value={number}
            onChange={(e) => setNumber(e.currentTarget.value)}
            className={field}
          />
        </label>
        <label className="flex flex-col gap-1">
          Sets covered
          <input
            inputMode="numeric"
            value={sets}
            onChange={(e) => setSets(e.currentTarget.value.replace(/\D/g, ''))}
            className={`${field} tabular-nums`}
          />
        </label>
        <label className="flex flex-col gap-1">
          Heat numbers
          <input
            value={heats}
            onChange={(e) => setHeats(e.currentTarget.value)}
            placeholder="Comma separated"
            className={field}
          />
        </label>
        <label className="flex flex-col gap-1">
          Grade
          <input
            value={grade}
            onChange={(e) => setGrade(e.currentTarget.value)}
            className={field}
          />
        </label>
      </div>
      <Button
        size="sm"
        variant="secondary"
        disabled={pending}
        onClick={() =>
          run(
            () =>
              certificateAction({
                orderRef,
                inspectionId,
                kind,
                number: number.trim() || null,
                standard: null,
                heats: heats.split(/[,;\s]+/).filter(Boolean),
                linePosition: line ? Number(line) : null,
                setsCovered: sets ? Number(sets) : null,
                grade: grade.trim() || null,
              }),
            (d) => {
              const o = d as { sentence: string; lifted: boolean }
              return o.lifted ? `${o.sentence} The hold is lifted.` : o.sentence
            }
          )
        }
      >
        Check certificate
      </Button>
      <div className="border-io-line mt-1 flex flex-col gap-2 border-t pt-2">
        <label className="flex flex-col gap-1">
          ITP point
          <input
            value={point}
            onChange={(e) => setPoint(e.currentTarget.value)}
            className={field}
          />
        </label>
        <Select
          inlineLabel="Point type"
          value={pointType}
          onChange={(e) => setPointType(e.currentTarget.value as typeof pointType)}
          options={[
            { value: 'hold_point', label: 'Hold point' },
            { value: 'witness', label: 'Witness' },
            { value: 'review', label: 'Review' },
          ]}
        />
        <Button
          size="sm"
          variant="ghost"
          disabled={pending || point.trim().length < 2}
          onClick={() =>
            run(
              () => addItpItemAction({ orderRef, inspectionId, name: point, pointType }),
              () => 'Point added.'
            )
          }
        >
          Add ITP point
        </Button>
      </div>
      {message ? <output className="text-io-ink-2 text-[12px]">{message}</output> : null}
    </div>
  )
}

export function DecisionForm({
  orderRef,
  inspectionId,
  status,
  isOwner,
}: {
  orderRef: string
  inspectionId: string
  status: string
  isOwner: boolean
}) {
  const { pending, message, run } = useRun()
  const [decision, setDecision] = useState<'release' | 'release_with_exception' | 'hold'>(
    status === 'hold' ? 'release_with_exception' : 'release'
  )
  const [reason, setReason] = useState('')
  const open = ['booked', 'in_progress', 'hold', 'passed'].includes(status)
  const needsReason = decision !== 'release'
  return (
    <div className="flex flex-col gap-2.5 text-[12.5px]">
      <RadioGroup
        name="inspection-decision"
        legend="Decision"
        hideLegend
        value={decision}
        onValueChange={setDecision}
        options={[
          { value: 'release', label: 'Release for dispatch', disabled: !open || status === 'hold' },
          {
            value: 'release_with_exception',
            label: 'Release with exception',
            sub: 'Krishan approves',
            disabled: !open || !isOwner,
          },
          {
            value: 'hold',
            label: 'Hold',
            disabled: !open || status === 'hold' || status === 'passed',
          },
        ]}
      />
      {needsReason ? (
        <label className="flex flex-col gap-1">
          {decision === 'hold' ? 'What is wrong' : 'Why it can go'}
          <textarea
            rows={2}
            value={reason}
            onChange={(e) => setReason(e.currentTarget.value)}
            className="border-io-stroke rounded-io-ctl bg-io-card io-focus-field border px-3 py-2 text-[12.5px]"
          />
        </label>
      ) : null}
      <Button
        variant="primary"
        disabled={!open || pending || (needsReason && reason.trim().length < 3)}
        onClick={() =>
          run(
            () =>
              decisionAction({ orderRef, inspectionId, decision, reason: reason.trim() || null }),
            () =>
              decision === 'hold'
                ? 'On hold: freight booking paused; the two drafts are in Review.'
                : 'Released for dispatch.'
          )
        }
      >
        Record decision
      </Button>
      {message ? <output className="text-io-ink-2 text-[12px]">{message}</output> : null}
    </div>
  )
}
