import { Card } from '@indus/ops-ui/card'
import { PageHeader } from '@indus/ops-ui/shell'
import { Chip } from '@indus/ops-ui/status'
import { X1Exception } from '@indus/ops-ui/templates'
import { Timeline, type TimelineItem, type TimelineMark } from '@indus/ops-ui/timeline'
import Link from 'next/link'
import type { InspectionFailureView, LoopStep } from '../../../server/orders/exceptions/inspection'
import ExceptionEmailCard from './ExceptionEmailCard'
import {
  ApplyClientDate,
  CostOptions,
  DraftButton,
  OpenFailure,
  ReinspectionForm,
  ReworkForm,
} from './InspectionFailureControls'

/**
 * Board 196 · Failed inspection loop (S28-T02, X1). The loop (failed → supplier told → rework plan → re-inspection
 * → client date → outcome), who pays the re-inspection, and the two drafts: the client update (no supplier named)
 * and the rework confirmation to the supplier (no client named). States: passed (released), failed again
 * (re-source, board 197), client date not affected.
 */
const MARK: Record<LoopStep['state'], TimelineMark> = {
  done: 'done',
  next: 'current',
  future: 'todo',
  bad: 'bad',
}
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const short = (key: string) => `${Number(key.slice(8, 10))} ${MONTHS[Number(key.slice(5, 7)) - 1]}`

export default function InspectionFailureException({ v }: { v: InspectionFailureView }) {
  const open = v.status === 'open' || v.status === 'decided'
  const chip =
    v.outcome === 'passed' || v.status === 'resolved'
      ? { tone: 'ok' as const, label: 'Released' }
      : v.outcome === 'failed_again'
        ? { tone: 'bad' as const, label: 'Failed again' }
        : v.status === 'cancelled'
          ? { tone: 'n' as const, label: 'Cancelled' }
          : v.inspection
            ? { tone: 'bad' as const, label: 'Hold' }
            : null
  const items: TimelineItem[] = v.loop.map((s) => ({
    key: s.key,
    mark: MARK[s.state],
    date: s.key === 'client_date' ? 'Client date' : s.at ? short(s.at) : '',
    dateTime: s.at ?? '',
    title: s.label,
    sub: s.detail,
  }))
  const email = (purpose: string) => v.emails.find((e) => e.purpose === purpose) ?? null
  const client = email('client_update')
  const supplier = email('supplier_rework')
  const dateMoves = !!v.clientDate && v.clientDate.slipWorkingDays > 0
  const supplierShort = v.supplierPo?.supplierName.split(/\s+/)[0] ?? 'The supplier'
  const pct = v.supplierPo?.advancePct ? 100 - Number(v.supplierPo.advancePct) : null
  const crumb = `Orders / ${v.orderRef}${v.supplierPo?.number ? ` · ${v.supplierPo.number}` : ''}`
  return (
    <X1Exception
      header={<PageHeader crumb={crumb} title={v.title} {...(chip ? { chip } : {})} />}
      main={
        <div data-built="exception-failed-inspection" className="flex flex-col gap-4">
          {!v.exceptionId ? (
            v.unopened.length ? (
              v.unopened.map((u) => (
                <Card key={u.inspectionId} eyebrow="Not open" text={u.label}>
                  <OpenFailure orderRef={v.orderRef} inspectionId={u.inspectionId} />
                </Card>
              ))
            ) : (
              <Card
                eyebrow="Nothing on hold"
                text="No inspection on this order is on hold. A hold on the Inspection tab opens this loop."
              />
            )
          ) : null}
          {v.inspection ? (
            <Card eyebrow="Loop">
              <Timeline items={items} aria-label="Failed inspection loop" />
              {v.outcome === 'failed_again' ? (
                <p className="text-io-bad m-0 mt-2 text-[12.5px]">
                  The re-inspection failed too.{' '}
                  <Link
                    href={`/orders/${v.orderRef}/exceptions/cannot-deliver`}
                    className="text-io-accent io-focus underline"
                  >
                    Re-source (197)
                  </Link>
                </p>
              ) : null}
              {v.outcome === 'passed' ? (
                <p className="text-io-ink-2 m-0 mt-2 text-[12.5px]">
                  Released at re-inspection.{' '}
                  <Link
                    href={`/orders/${v.orderRef}/freight`}
                    className="text-io-accent io-focus underline"
                  >
                    Freight
                  </Link>
                </p>
              ) : null}
            </Card>
          ) : null}
          {v.inspection && v.exceptionId && open && v.outcome === 'open' ? (
            <Card eyebrow="Next step">
              <div className="flex flex-col gap-3">
                <ReworkForm
                  orderRef={v.orderRef}
                  exceptionId={v.exceptionId}
                  current={v.inspection.reworkReadyBy}
                />
                {v.inspection.reworkReadyBy && !v.reinspection ? (
                  <ReinspectionForm
                    orderRef={v.orderRef}
                    exceptionId={v.exceptionId}
                    suggested={v.suggestedReinspectionOn}
                  />
                ) : null}
                {dateMoves && v.clientDate ? (
                  <div className="flex flex-wrap items-center gap-2 text-[12.5px]">
                    <span className="text-io-ink-2">
                      {v.clientDate.place ? `${v.clientDate.place} ` : ''}
                      {short(v.clientDate.before)} → {short(v.clientDate.after)} ·{' '}
                      {v.clientDate.slipWorkingDays} working day
                      {v.clientDate.slipWorkingDays === 1 ? '' : 's'} late, lines{' '}
                      {v.affectedLines.map((l) => l.lineNo).join(', ')}
                    </span>
                    <ApplyClientDate
                      orderRef={v.orderRef}
                      exceptionId={v.exceptionId}
                      orderLineIds={v.affectedLines.map((l) => l.id)}
                      newDate={v.clientDate.after}
                    />
                  </div>
                ) : null}
              </div>
            </Card>
          ) : null}
          {v.inspection && v.exceptionId ? (
            <Card
              eyebrow={`Re-inspection cost${v.inspection.cost ? ` · ${v.inspection.costCurrency} ${v.inspection.cost}` : ''}`}
            >
              <CostOptions
                orderRef={v.orderRef}
                exceptionId={v.exceptionId}
                suggested={v.costDefault}
                supplierSub={`${supplierShort}’s defect; deducted from the ${pct != null ? `${pct}% ` : ''}balance`}
                currency={v.supplierPo?.currency ?? 'AED'}
                decided={v.status === 'open' ? null : (v.decision?.optionKey ?? null)}
              />
              {v.deduction ? (
                <p className="text-io-ink-3 m-0 mt-2 text-[12px]">
                  Deduction {v.deduction.currency} {v.deduction.amount} ·{' '}
                  {v.deduction.status === 'proposed'
                    ? 'proposed until the supplier email has left'
                    : v.deduction.status}
                </p>
              ) : null}
            </Card>
          ) : null}
        </div>
      }
      side={
        v.inspection && v.exceptionId ? (
          <div className="flex flex-col gap-3">
            <ExceptionEmailCard
              eyebrow="Client update · no supplier named"
              to={v.client.contactName ?? v.client.contactEmail}
              mailbox="sales"
              body={client?.body ?? null}
              state={client?.state ?? null}
              empty={
                v.clientDate && !dateMoves
                  ? 'Client date not affected: no update is needed.'
                  : 'Drafted once the re-inspection date is known.'
              }
            >
              {open && dateMoves ? (
                <DraftButton
                  orderRef={v.orderRef}
                  exceptionId={v.exceptionId}
                  purpose="client_update"
                  primary
                  redraft={!!client}
                />
              ) : null}
            </ExceptionEmailCard>
            <ExceptionEmailCard
              eyebrow={`To ${supplierShort} · rework`}
              to={v.supplierPo?.contactName ?? v.supplierPo?.contactEmail ?? null}
              mailbox="purchase"
              body={supplier?.body ?? null}
              state={supplier?.state ?? null}
              empty="Drafted once the supplier’s rework date is in."
            >
              {open && v.inspection.reworkReadyBy ? (
                <DraftButton
                  orderRef={v.orderRef}
                  exceptionId={v.exceptionId}
                  purpose="supplier_rework"
                  primary={!dateMoves}
                  redraft={!!supplier}
                />
              ) : null}
            </ExceptionEmailCard>
            <Chip tone="n" label="Each drafted email waits in Review for a person" />
          </div>
        ) : null
      }
    />
  )
}
