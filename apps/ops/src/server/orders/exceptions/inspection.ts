import 'server-only'
import {
  dateEffect,
  reinspectionCostAllocation,
  workingDaysBetween,
  type DateEffect,
  type DefectParty,
  type OrderExceptionStatus,
  type ReinspectionCostOption,
} from '@indus/ops-core'
import { opsDb, Prisma } from '@indus/ops-db'
import { SafeError } from '../../../lib/safe-message'
import { TX_OPTIONS } from '../../../lib/tx-options'
import { setActor, writeTracked } from '../../assistant/write-tracked'
import { clientThread } from '../../enquiry/client-thread'
import { holidaysFor } from '../../mail-send/slot'
import { getSettings } from '../../settings/get'
import { changeOrderStage } from '../stage'
import { agreeSentDeductions } from './adjustments'
import {
  decideInTx,
  draftExceptionEmail,
  openException,
  resolveException,
  type ExceptionEmailDraft,
} from './service'

/**
 * Board 196 · Failed inspection loop (S28-T02). Continues board 42 after Hold: the supplier is told and sends a
 * rework plan, a re-inspection is booked with the same inspector on the failed points only (a new inspection row
 * with `reinspectionOfId`; a failed one is never reopened), the client hears the new date for the affected lines
 * only, and the re-inspection cost is allocated: to the supplier by default when the defect is theirs (a proposed
 * deduction on the PO that becomes agreed once the supplier email has left), or Indus absorbs it. A released
 * re-inspection resolves the exception; a second hold offers re-sourcing (board 197).
 *
 * Dates are computed in ops-core (`dateEffect`, working days, UAE calendar); nothing here types a date for the
 * client. The client email names no supplier, inspector or cost; the supplier email names no client, client PO,
 * site or ENQ ref (both checked again by order_exception_email).
 */
type Tx = Prisma.TransactionClient
type By = { id: string }
type Actor = { kind: 'user'; id: string } | { kind: 'assistant' } | { kind: 'system' }

const day = (d: Date | null | undefined) => (d ? d.toISOString().slice(0, 10) : null)
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const MONTHS_LONG = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
]
/** "14 Nov" */
export const short = (key: string) =>
  `${Number(key.slice(8, 10))} ${MONTHS[Number(key.slice(5, 7)) - 1]}`
/** "14 November" */
const long = (key: string) =>
  `${Number(key.slice(8, 10))} ${MONTHS_LONG[Number(key.slice(5, 7)) - 1]}`
const toCalendar = (key: string) => {
  const [y, m, d] = key.split('-').map(Number) as [number, number, number]
  return { year: y, month: m, day: d }
}
const list = (xs: readonly string[]) =>
  xs.length <= 1 ? (xs[0] ?? '') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`

export interface LoopStep {
  key: 'failed' | 'told' | 'rework' | 'reinspection' | 'client_date' | 'outcome'
  at: string | null
  label: string
  detail: string
  state: 'done' | 'next' | 'future' | 'bad'
}

export interface InspectionFailureView {
  orderRef: string
  exceptionId: string | null
  status: OrderExceptionStatus | null
  title: string
  /** Held inspections on the order that have no exception yet (opened from the page). */
  unopened: Array<{ inspectionId: string; label: string }>
  inspection: {
    id: string
    status: string
    decidedAt: string | null
    decisionNote: string | null
    inspectorName: string | null
    reworkReadyBy: string | null
    cost: string | null
    costCurrency: string | null
    costAllocation: string | null
    failedPoints: Array<{ id: string; name: string; note: string | null }>
  } | null
  supplierPo: {
    id: string
    number: string | null
    supplierName: string
    contactName: string | null
    contactEmail: string | null
    currency: string
    advancePct: string | null
  } | null
  reinspection: {
    id: string
    status: string
    scheduledAt: string | null
    points: string[]
  } | null
  client: { contactName: string | null; contactEmail: string | null; clientPo: string }
  clientDate: {
    place: string | null
    before: string
    after: string
    slipWorkingDays: number
  } | null
  affectedLines: Array<{ id: string; lineNo: number; clientPartNo: string | null }>
  costDefault: ReinspectionCostOption
  /** Rework date plus the re-inspection lead, before one is booked. */
  suggestedReinspectionOn: string | null
  decision: { optionKey: string; inputs: Record<string, unknown> } | null
  deduction: { status: string; amount: string; currency: string } | null
  outcome: 'open' | 'passed' | 'failed_again'
  loop: LoopStep[]
  emails: Array<ExceptionEmailDraft & { state: string | null }>
}

const exceptionSelect = {
  id: true,
  status: true,
  title: true,
  subjectId: true,
  decision: true,
  effects: true,
} as const

async function loadCalendar(from: Date) {
  const [[exceptions, weekends], holidays] = await Promise.all([
    getSettings(['exceptions', 'calendar.country_weekends'] as const),
    holidaysFor(['AE'], from),
  ])
  return { exceptions, calendar: { country: 'AE', holidays, weekends } }
}

/**
 * The client-date effect for a held inspection: the original plan's gap from ready to the client date is the
 * freight lead; the re-inspection (or the rework date plus the lead) is the new ready date.
 */
export async function computeDateEffect(i: {
  originalReady: string | null
  originalClient: string | null
  reworkReadyBy: string | null
  reinspectionOn: string | null
}): Promise<DateEffect | null> {
  if (!i.originalClient || (!i.reworkReadyBy && !i.reinspectionOn)) return null
  const { exceptions, calendar } = await loadCalendar(
    new Date(`${i.originalReady ?? i.originalClient}T00:00:00Z`)
  )
  const freightLeadDays = i.originalReady
    ? workingDaysBetween(
        toCalendar(i.originalReady),
        toCalendar(i.originalClient),
        calendar.country,
        calendar.holidays,
        calendar.weekends
      )
    : 0
  return dateEffect({
    reworkReadyBy: i.reinspectionOn ?? i.reworkReadyBy!,
    reinspectionLeadDays: i.reinspectionOn ? 0 : exceptions.reinspectionLeadWorkingDays,
    freightLeadDays,
    originalClientDate: i.originalClient,
    calendar,
  })
}

/** Called when an inspection goes on hold (board 42) or by ops.exceptions.detect: one exception per inspection. */
export async function openFromInspection(
  tx: Tx,
  inspectionId: string,
  actor: Actor
): Promise<string> {
  const insp = await tx.inspection.findUniqueOrThrow({
    where: { id: inspectionId },
    select: {
      reinspectionOfId: true,
      supplierPo: {
        select: {
          orderId: true,
          number: true,
          supplier: { select: { name: true } },
          inspections: { select: { id: true }, orderBy: { createdAt: 'asc' } },
        },
      },
    },
  })
  // A re-inspection that holds again belongs to the first exception (state "failed again").
  const root = insp.reinspectionOfId ?? inspectionId
  const lot = insp.supplierPo.inspections.findIndex((x) => x.id === root) + 1
  const shortName = insp.supplierPo.supplier.name.split(/\s+/)[0] ?? insp.supplierPo.supplier.name
  return openException(tx, {
    orderId: insp.supplierPo.orderId,
    kind: 'inspection_failure',
    subjectType: 'inspection',
    subjectId: root,
    trigger: 'inspection',
    title: `Inspection hold · ${shortName} lot ${Math.max(lot, 1)}`,
    actor,
  })
}

/** "Open" from the page for a held inspection that has no exception yet. */
export async function openInspectionFailure(by: By, inspectionId: string): Promise<string> {
  const insp = await opsDb.inspection.findUnique({
    where: { id: inspectionId },
    select: { status: true },
  })
  if (!insp) throw new SafeError('That inspection was not found.')
  if (!['hold', 'failed'].includes(insp.status))
    throw new SafeError('Only an inspection on hold or failed opens this.')
  return opsDb.$transaction(async (tx) => {
    await setActor(tx, { kind: 'user', id: by.id })
    return openFromInspection(tx, inspectionId, { kind: 'user', id: by.id })
  }, TX_OPTIONS)
}

async function loadException(exceptionId: string) {
  const e = await opsDb.orderException.findUnique({
    where: { id: exceptionId },
    select: {
      id: true,
      kind: true,
      status: true,
      subjectId: true,
      orderId: true,
      enquiryId: true,
      effects: true,
    },
  })
  if (!e || e.kind !== 'inspection_failure' || !e.subjectId)
    throw new SafeError('That exception was not found.')
  if (['resolved', 'cancelled'].includes(e.status)) throw new SafeError('That exception is closed.')
  return { ...e, inspectionId: e.subjectId }
}

async function patchEffects(tx: Tx, exceptionId: string, patch: Record<string, unknown>) {
  const cur = await tx.orderException.findUniqueOrThrow({
    where: { id: exceptionId },
    select: { effects: true },
  })
  await tx.orderException.update({
    where: { id: exceptionId },
    data: {
      effects: {
        ...((cur.effects ?? {}) as Record<string, unknown>),
        ...patch,
      } as Prisma.InputJsonValue,
    },
  })
}

/** The supplier's rework plan, usually from their reply (linked so Why? can show it). */
export async function recordReworkPlan(
  by: By,
  i: { exceptionId: string; reworkReadyBy: string; note: string | null; sourceMessageId?: string }
): Promise<void> {
  const e = await loadException(i.exceptionId)
  if (!/^\d{4}-\d{2}-\d{2}$/.test(i.reworkReadyBy)) throw new SafeError('Pick the rework date.')
  await opsDb.$transaction(async (tx) => {
    await setActor(tx, { kind: 'user', id: by.id })
    const insp = await tx.inspection.findUniqueOrThrow({
      where: { id: e.inspectionId },
      select: { reworkReadyBy: true },
    })
    await writeTracked(
      tx,
      {
        actor: { kind: 'user', id: by.id },
        enquiryId: e.enquiryId,
        subjectType: 'inspection',
        subjectId: e.inspectionId,
        changes: [
          {
            field: 'reworkReadyBy',
            before: day(insp.reworkReadyBy),
            after: i.reworkReadyBy,
            kind: 'other',
          },
        ],
        note: 'Rework plan from the supplier',
      },
      (t) =>
        t.inspection.update({
          where: { id: e.inspectionId },
          data: { reworkReadyBy: new Date(`${i.reworkReadyBy}T00:00:00Z`) },
        })
    )
    await patchEffects(tx, e.id, {
      rework: {
        note: i.note?.trim() || null,
        sourceMessageId: i.sourceMessageId ?? null,
        recordedAt: new Date().toISOString(),
      },
    })
    if (i.sourceMessageId)
      await tx.orderException.update({
        where: { id: e.id },
        data: { sourceMessageId: i.sourceMessageId },
      })
  }, TX_OPTIONS)
}

/**
 * The re-inspection: a new inspection row (reinspectionOfId set), the same inspector, only the failed points
 * copied. Refused while another re-inspection of the same inspection is open.
 */
export async function scheduleReinspection(
  by: By,
  i: { exceptionId: string; scheduledAt: string }
): Promise<string> {
  const e = await loadException(i.exceptionId)
  const when = new Date(i.scheduledAt)
  if (Number.isNaN(when.getTime())) throw new SafeError('Pick the re-inspection date.')
  const insp = await opsDb.inspection.findUniqueOrThrow({
    where: { id: e.inspectionId },
    select: {
      supplierPoId: true,
      location: true,
      inspectorKind: true,
      inspectorName: true,
      items: {
        where: { result: 'fail' },
        orderBy: { position: 'asc' },
        select: { name: true, pointType: true },
      },
      reinspections: {
        where: { status: { notIn: ['cancelled', 'hold', 'failed'] } },
        select: { id: true },
      },
    },
  })
  if (insp.reinspections.length) throw new SafeError('A re-inspection is already booked.')
  if (!insp.items.length) throw new SafeError('No failed point to re-inspect.')
  return opsDb.$transaction(async (tx) => {
    await setActor(tx, { kind: 'user', id: by.id })
    const row = await tx.inspection.create({
      data: {
        supplierPoId: insp.supplierPoId,
        location: insp.location,
        scheduledAt: when,
        bookedAt: new Date(),
        inspectorKind: insp.inspectorKind,
        inspectorName: insp.inspectorName,
        status: 'booked',
        reinspectionOfId: e.inspectionId,
        items: {
          create: insp.items.map((x, n) => ({
            name: x.name,
            pointType: x.pointType,
            position: n + 1,
          })),
        },
      },
      select: { id: true },
    })
    await writeTracked(
      tx,
      {
        actor: { kind: 'user', id: by.id },
        enquiryId: e.enquiryId,
        subjectType: 'inspection',
        subjectId: row.id,
        changes: [{ field: 'status', before: null, after: 'booked', kind: 'status' }],
        note: `Re-inspection booked for ${day(when)}: ${insp.items.length} failed point${insp.items.length === 1 ? '' : 's'} only`,
      },
      async () => undefined
    )
    return row.id
  }, TX_OPTIONS)
}

/**
 * The decision (board 196's option pair): who pays the re-inspection. charge_supplier writes a proposed deduction
 * on the PO (agreed once the supplier email has left) and an inspection cost on the order; indus_absorbs writes
 * only the cost. The exception is decided and the order goes back to production (ops-core order machine).
 */
export async function allocateInspectionCost(
  by: By,
  i: {
    exceptionId: string
    optionKey: ReinspectionCostOption
    amount: string
    currency: string
    defectParty: DefectParty
  }
): Promise<void> {
  const e = await loadException(i.exceptionId)
  if (e.status !== 'open') throw new SafeError('The cost is already allocated.')
  if (!/^\d+(?:\.\d{1,4})?$/.test(i.amount)) throw new SafeError('Enter the cost as a number.')
  const currency = i.currency.trim().toUpperCase()
  if (!/^[A-Z]{3}$/.test(currency)) throw new SafeError('Give the currency as three letters.')
  const insp = await opsDb.inspection.findUniqueOrThrow({
    where: { id: e.inspectionId },
    select: { supplierPoId: true, supplierPo: { select: { orderId: true, number: true } } },
  })
  await opsDb.$transaction(async (tx) => {
    await setActor(tx, { kind: 'user', id: by.id })
    const amount = new Prisma.Decimal(i.amount)
    await writeTracked(
      tx,
      {
        actor: { kind: 'user', id: by.id },
        enquiryId: e.enquiryId,
        subjectType: 'inspection',
        subjectId: e.inspectionId,
        changes: [
          {
            field: 'costAllocation',
            before: null,
            after: i.optionKey === 'charge_supplier' ? 'supplier' : 'indus',
            kind: 'decision',
          },
        ],
        note: `Re-inspection cost ${currency} ${amount.toFixed(2)}`,
      },
      (t) =>
        t.inspection.update({
          where: { id: e.inspectionId },
          data: {
            cost: amount,
            costCurrency: currency,
            costAllocation: i.optionKey === 'charge_supplier' ? 'supplier' : 'indus',
          },
        })
    )
    await tx.orderCost.create({
      data: {
        orderId: insp.supplierPo.orderId,
        kind: 'inspection',
        label: 'Re-inspection',
        actualAmount: amount,
        actualCurrency: currency,
        note:
          i.optionKey === 'charge_supplier'
            ? 'Deducted from the supplier’s balance once agreed'
            : 'Absorbed by Indus',
      },
    })
    if (i.optionKey === 'charge_supplier')
      await tx.supplierPoAdjustment.create({
        data: {
          supplierPoId: insp.supplierPoId,
          kind: 'deduction',
          status: 'proposed',
          amount,
          currency,
          reason: 'Re-inspection after a failed inspection',
          orderExceptionId: e.id,
          createdById: by.id,
        },
      })
    await decideInTx(tx, by, {
      exceptionId: e.id,
      optionKey: i.optionKey,
      inputs: { amount: amount.toFixed(4), currency, defectParty: i.defectParty },
      effects: null,
    })
    const o = await tx.order.findUniqueOrThrow({
      where: { id: insp.supplierPo.orderId },
      select: { stage: true },
    })
    if (o.stage === 'inspection')
      await changeOrderStage(tx, {
        orderId: insp.supplierPo.orderId,
        to: 'production',
        ctx: {},
        actor: { kind: 'user', id: by.id },
        note: 'Back to the supplier for rework',
      })
  }, TX_OPTIONS)
}

/** The revised date told to the client, on the affected lines only. */
export async function updateClientDeliveryDate(
  by: By,
  i: { exceptionId: string; orderLineIds: string[]; newDate: string }
): Promise<number> {
  const e = await loadException(i.exceptionId)
  if (!/^\d{4}-\d{2}-\d{2}$/.test(i.newDate)) throw new SafeError('Pick the new date.')
  const lines = await opsDb.orderLine.findMany({
    where: { id: { in: i.orderLineIds }, orderId: e.orderId },
    select: { id: true, lineNo: true, promisedDeliveryDate: true },
  })
  if (lines.length !== i.orderLineIds.length) throw new SafeError('A line is not on this order.')
  await opsDb.$transaction(async (tx) => {
    await setActor(tx, { kind: 'user', id: by.id })
    for (const l of lines)
      await writeTracked(
        tx,
        {
          actor: { kind: 'user', id: by.id },
          enquiryId: e.enquiryId,
          subjectType: 'order',
          subjectId: e.orderId,
          changes: [
            {
              field: `line.${l.lineNo}.promisedDeliveryDate`,
              before: day(l.promisedDeliveryDate),
              after: i.newDate,
              kind: 'other',
            },
          ],
          note: 'Revised after a failed inspection',
        },
        (t) =>
          t.orderLine.update({
            where: { id: l.id },
            data: { promisedDeliveryDate: new Date(`${i.newDate}T00:00:00Z`) },
          })
      )
  }, TX_OPTIONS)
  return lines.length
}

/**
 * A released inspection resolves its failed-inspection exception (called from recordInspectionDecision's
 * transaction): a re-inspection resolves the first one's; a hold lifted on the same inspection (a reissued
 * certificate) resolves its own.
 */
export async function resolveOnInspectionReleased(
  tx: Tx,
  inspectionId: string,
  actor: Actor
): Promise<void> {
  const insp = await tx.inspection.findUniqueOrThrow({
    where: { id: inspectionId },
    select: { reinspectionOfId: true },
  })
  const ex = await tx.orderException.findFirst({
    where: {
      kind: 'inspection_failure',
      subjectId: insp.reinspectionOfId ?? inspectionId,
      status: { in: ['open', 'decided'] },
    },
    select: { id: true },
  })
  if (ex) await resolveException(tx, ex.id, actor)
}

/* ------------------------------------------------------------------ view ------------------------------------- */

export async function inspectionFailureView(
  orderRef: string
): Promise<InspectionFailureView | null> {
  const o = await opsDb.order.findUnique({
    where: { ref: orderRef },
    select: {
      id: true,
      ref: true,
      clientPoNumber: true,
      deliveryPoint: true,
      requiredDeliveryDate: true,
      enquiryId: true,
      supplierPos: {
        select: {
          inspections: {
            where: { status: { in: ['hold', 'failed'] }, reinspectionOfId: null },
            select: { id: true, supplierPo: { select: { supplier: { select: { name: true } } } } },
          },
        },
      },
    },
  })
  if (!o) return null
  const all = await opsDb.orderException.findMany({
    where: { orderId: o.id, kind: 'inspection_failure' },
    orderBy: [{ createdAt: 'desc' }],
    select: exceptionSelect,
  })
  const e = all.find((x) => ['open', 'decided'].includes(x.status)) ?? all[0] ?? null
  const opened = new Set(all.map((x) => x.subjectId))
  const unopened = o.supplierPos
    .flatMap((p) => p.inspections)
    .filter((x) => !opened.has(x.id))
    .map((x) => ({
      inspectionId: x.id,
      label: `Inspection on hold · ${x.supplierPo.supplier.name}`,
    }))
  const thread = await clientThread(o.enquiryId)
  const base: InspectionFailureView = {
    orderRef: o.ref,
    exceptionId: e?.id ?? null,
    status: (e?.status as OrderExceptionStatus | undefined) ?? null,
    title: e?.title ?? 'Failed inspection',
    unopened,
    inspection: null,
    supplierPo: null,
    reinspection: null,
    client: {
      contactName: thread.contact?.firstName ?? null,
      contactEmail: thread.contact?.email ?? null,
      clientPo: o.clientPoNumber,
    },
    clientDate: null,
    affectedLines: [],
    costDefault: 'indus_absorbs',
    suggestedReinspectionOn: null,
    decision: (e?.decision ?? null) as InspectionFailureView['decision'],
    deduction: null,
    outcome: 'open',
    loop: [],
    emails: [],
  }
  if (!e?.subjectId) return base

  const insp = await opsDb.inspection.findUnique({
    where: { id: e.subjectId },
    select: {
      id: true,
      status: true,
      decidedAt: true,
      decisionNote: true,
      inspectorName: true,
      scheduledAt: true,
      reworkReadyBy: true,
      cost: true,
      costCurrency: true,
      costAllocation: true,
      items: {
        where: { result: 'fail' },
        orderBy: { position: 'asc' },
        select: { id: true, name: true, note: true },
      },
      reinspections: {
        orderBy: { createdAt: 'desc' },
        take: 1,
        select: {
          id: true,
          status: true,
          scheduledAt: true,
          items: { orderBy: { position: 'asc' }, select: { name: true } },
        },
      },
      supplierPo: {
        select: {
          id: true,
          number: true,
          currency: true,
          advancePct: true,
          readyDatePromised: true,
          readyDateRequested: true,
          supplier: { select: { name: true } },
          contact: { select: { firstName: true, email: true } },
          lines: {
            orderBy: { position: 'asc' },
            select: { orderLine: { select: { id: true, lineNo: true, clientPartNo: true } } },
          },
        },
      },
    },
  })
  if (!insp) return base
  await agreeSentDeductions(opsDb, insp.supplierPo.id)
  const [settings, deduction, actions] = await Promise.all([
    getSettings(['exceptions'] as const),
    opsDb.supplierPoAdjustment.findFirst({
      where: { orderExceptionId: e.id, status: { not: 'cancelled' } },
      orderBy: { createdAt: 'desc' },
      select: { status: true, amount: true, currency: true },
    }),
    opsDb.assistantAction.findMany({
      where: {
        OR: [
          { actionKey: 'order_exception_email', subjectId: e.id },
          { actionKey: 'inspection_certificate_query', subjectId: insp.id },
        ],
      },
      orderBy: { createdAt: 'desc' },
      select: { actionKey: true, state: true, inputs: true, createdAt: true },
    }),
  ])
  const re = insp.reinspections[0] ?? null
  const outcome: InspectionFailureView['outcome'] =
    re && ['released', 'released_with_exception'].includes(re.status)
      ? 'passed'
      : re && ['hold', 'failed'].includes(re.status)
        ? 'failed_again'
        : 'open'
  const po = insp.supplierPo
  const effect = await computeDateEffect({
    originalReady: day(po.readyDatePromised ?? po.readyDateRequested ?? insp.scheduledAt),
    originalClient: day(o.requiredDeliveryDate),
    reworkReadyBy: day(insp.reworkReadyBy),
    reinspectionOn: day(re?.scheduledAt),
  })
  const sent = (purpose: string) =>
    actions.find(
      (a) =>
        a.actionKey === 'order_exception_email' &&
        (a.inputs as { purpose?: string } | null)?.purpose === purpose
    )?.state ?? null
  const told = actions.find((a) => a.actionKey === 'inspection_certificate_query')
  const DONE = ['approved', 'edited_approved', 'queued', 'running', 'done']
  const toldDone =
    (told && DONE.includes(told.state)) || DONE.includes(sent('supplier_rework') ?? '')
  const failedNames = insp.items.map((x) => x.name)
  const emails = ((e.effects ?? {}) as { emails?: ExceptionEmailDraft[] }).emails ?? []
  const place = o.deliveryPoint
  const loop: LoopStep[] = [
    {
      key: 'failed',
      at: day(insp.decidedAt),
      label: 'Inspection failed',
      detail:
        [insp.decisionNote, failedNames.length ? `failed: ${list(failedNames)}` : null]
          .filter(Boolean)
          .join(' · ') || 'Held at inspection',
      state: 'done',
    },
    {
      key: 'told',
      at: told ? day(told.createdAt) : null,
      label: 'Supplier told',
      detail: 'Defect, test report and photos; the fix required',
      state: toldDone ? 'done' : 'next',
    },
    {
      key: 'rework',
      at: null,
      label: `Rework plan from ${po.supplier.name.split(/\s+/)[0] ?? 'the supplier'}`,
      detail: insp.reworkReadyBy
        ? `Ready ${short(day(insp.reworkReadyBy)!)}`
        : 'Waiting for the supplier’s plan',
      state: insp.reworkReadyBy ? 'done' : toldDone ? 'next' : 'future',
    },
    {
      key: 'reinspection',
      at: re?.scheduledAt ? day(re.scheduledAt) : null,
      label: re ? 'Re-inspection scheduled' : 'Re-inspection',
      detail: re
        ? `Same inspector, ${list(re.items.map((x) => x.name))} only`
        : 'Same inspector, the failed points only',
      state: re ? (outcome === 'open' ? 'next' : 'done') : insp.reworkReadyBy ? 'next' : 'future',
    },
    {
      key: 'client_date',
      at: null,
      label: effect
        ? effect.slipWorkingDays
          ? `${place ? `${place} ` : ''}${short(effect.newClientDate === day(o.requiredDeliveryDate) ? effect.newClientDate : day(o.requiredDeliveryDate)!)} → ${short(effect.newClientDate)}`
          : 'Client date not affected'
        : 'Client date',
      detail: effect
        ? effect.slipWorkingDays
          ? `${effect.slipWorkingDays} working day${effect.slipWorkingDays === 1 ? '' : 's'} late`
          : 'The re-inspection fits before the promised date'
        : 'Known once the rework date is in',
      state: effect ? (effect.slipWorkingDays ? 'bad' : 'done') : 'future',
    },
    {
      key: 'outcome',
      at: null,
      label: 'Outcome',
      detail:
        outcome === 'passed'
          ? 'Released'
          : outcome === 'failed_again'
            ? 'Failed again · re-source (197)'
            : 'Released · or rejected → re-source (197)',
      state: outcome === 'passed' ? 'done' : outcome === 'failed_again' ? 'bad' : 'future',
    },
  ]
  return {
    ...base,
    inspection: {
      id: insp.id,
      status: insp.status,
      decidedAt: day(insp.decidedAt),
      decisionNote: insp.decisionNote,
      inspectorName: insp.inspectorName,
      reworkReadyBy: day(insp.reworkReadyBy),
      cost: insp.cost?.toFixed(2) ?? null,
      costCurrency: insp.costCurrency,
      costAllocation: insp.costAllocation,
      failedPoints: insp.items,
    },
    supplierPo: {
      id: po.id,
      number: po.number,
      supplierName: po.supplier.name,
      contactName: po.contact?.firstName ?? null,
      contactEmail: po.contact?.email ?? null,
      currency: po.currency,
      advancePct: po.advancePct?.toFixed(0) ?? null,
    },
    reinspection: re
      ? {
          id: re.id,
          status: re.status,
          scheduledAt: day(re.scheduledAt),
          points: re.items.map((x) => x.name),
        }
      : null,
    clientDate:
      effect && o.requiredDeliveryDate
        ? {
            place,
            before: day(o.requiredDeliveryDate)!,
            after: effect.newClientDate,
            slipWorkingDays: effect.slipWorkingDays,
          }
        : null,
    affectedLines: po.lines.map((l) => l.orderLine),
    costDefault: reinspectionCostAllocation({
      defectParty: 'supplier',
      policy: settings[0].reinspectionCostDefault,
    }),
    deduction: deduction
      ? {
          status: deduction.status,
          amount: deduction.amount.toFixed(2),
          currency: deduction.currency,
        }
      : null,
    suggestedReinspectionOn: !re && effect ? effect.newReadyDate : null,
    outcome,
    loop,
    emails: emails.map((d) => ({ ...d, state: sent(d.purpose) })),
  }
}

/* ------------------------------------------------------------------ drafts ----------------------------------- */

/**
 * The client update (sales@, the client's thread): affected lines by the client's line numbers and part numbers,
 * the old and new date, one short reason. Never drafted when the client date does not move.
 */
export async function draftClientInspectionUpdate(by: By, exceptionId: string): Promise<void> {
  const e = await loadException(exceptionId)
  const o = await opsDb.order.findUniqueOrThrow({
    where: { id: e.orderId },
    select: { ref: true },
  })
  const v = await inspectionFailureView(o.ref)
  if (!v?.clientDate || !v.clientDate.slipWorkingDays)
    throw new SafeError('The client date is not affected: no update is needed.')
  if (!v.client.contactEmail) throw new SafeError('The client has no email on file.')
  const lines = v.affectedLines.map((l) =>
    l.clientPartNo ? `line ${l.lineNo} (${l.clientPartNo})` : `line ${l.lineNo}`
  )
  const reDate = v.reinspection?.scheduledAt
  await draftExceptionEmail(
    exceptionId,
    {
      purpose: 'client_update',
      mailbox: 'sales',
      supplierPoId: null,
      to: [v.client.contactEmail],
      subject: `Revised delivery · your order ${v.client.clientPo}`,
      body: [
        `Dear ${v.client.contactName ?? 'Sir or Madam'},`,
        `During inspection, a quality check found an issue on ${list(lines)} of your order ${v.client.clientPo}. The items are being corrected${reDate ? ` and will be re-inspected on ${long(reDate)}` : ' and re-inspected'}.`,
        `The revised delivery for those lines is ${long(v.clientDate.after)} (previously ${long(v.clientDate.before)}); all other lines are unaffected.`,
        'Kind regards,',
      ].join('\n\n'),
      kind: 'delivery_update',
      statesClientAmount: false,
    },
    by.id
  )
}

/**
 * The supplier rework confirmation (purchase@, the PO thread): the failed points, the rework date, the
 * re-inspection, and when the supplier is charged, the deduction. Nothing that identifies the client.
 */
export async function draftSupplierRework(by: By, exceptionId: string): Promise<void> {
  const e = await loadException(exceptionId)
  const o = await opsDb.order.findUniqueOrThrow({
    where: { id: e.orderId },
    select: { ref: true },
  })
  const v = await inspectionFailureView(o.ref)
  if (!v?.inspection || !v.supplierPo) throw new SafeError('That inspection was not found.')
  if (!v.supplierPo.contactEmail) throw new SafeError('The supplier PO has no contact email.')
  if (!v.inspection.reworkReadyBy) throw new SafeError('Record the supplier’s rework date first.')
  const charged = v.decision?.optionKey === 'charge_supplier'
  const amount = v.decision?.inputs['amount']
  const currency = v.decision?.inputs['currency']
  const points = v.inspection.failedPoints.map((p) => p.name)
  const body = [
    `Dear ${v.supplierPo.contactName ?? 'Sir or Madam'},`,
    `Further to the inspection${v.inspection.decidedAt ? ` on ${long(v.inspection.decidedAt)}` : ''} under our PO ${v.supplierPo.number ?? ''}, please confirm the rework of the items that failed ${list(points)} by ${long(v.inspection.reworkReadyBy)}.`,
    v.reinspection?.scheduledAt
      ? `The re-inspection is on ${long(v.reinspection.scheduledAt)}, covering ${list(v.reinspection.points)} only.`
      : 'We will confirm the re-inspection date on receipt of your confirmation.',
    charged && typeof amount === 'string' && typeof currency === 'string'
      ? `The re-inspection cost of ${currency} ${Number(amount).toFixed(2)} will be deducted from the balance payment.`
      : null,
    'Kind regards,',
  ]
    .filter(Boolean)
    .join('\n\n')
  await draftExceptionEmail(
    exceptionId,
    {
      purpose: 'supplier_rework',
      mailbox: 'purchase',
      supplierPoId: v.supplierPo.id,
      to: [v.supplierPo.contactEmail],
      subject: `Rework and re-inspection · PO ${v.supplierPo.number ?? ''}`.trim(),
      body: body.replace(/ {2,}/g, ' '),
      kind: 'supplier_query',
      statesClientAmount: false,
    },
    by.id
  )
}
