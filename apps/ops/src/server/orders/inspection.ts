import 'server-only'
import {
  canInspectionTransition,
  certificateSentence,
  certificatesOk,
  checkCertificates,
  defaultCertificateRequirements,
  INSPECTION_RELEASED,
  TransitionRefused,
  type CertificateFacts,
  type CertificateKind,
  type InspectionStatus,
  type SupplierPoStatus,
} from '@indus/ops-core'
import { opsDb, Prisma } from '@indus/ops-db'
import { SafeError } from '../../lib/safe-message'
import { TX_OPTIONS } from '../../lib/tx-options'
import { requestAction } from '../assistant/request'
import { setActor, writeTracked } from '../assistant/write-tracked'
import { openFromInspection, resolveOnInspectionReleased } from './exceptions/inspection'
import { changeOrderStage } from './stage'
import { changeSupplierPoStatus } from './supplier-pos'

/**
 * Board 42 · inspection check (S25-T02). Goods leave only after the ITP's hold points pass and the certificates
 * match the PO (sets covered, heat numbers on the supplier's packing list, grade). Release with an exception is the
 * Owner's alone: in the machine (`ops-core/state/inspection`) and in the trigger `ops.inspection_exception_owner_only`.
 * A hold pauses the freight booking (automatic, logged) and drafts two emails, each Draft and ask: the corrected
 * certificate request to the supplier (`inspection_certificate_query`) and the note to the client's inspector
 * (`client_tpi_notice`). A reissued certificate that checks ok lifts the hold and resumes the booking.
 *
 * (decision) The model reading of certificates (packages/ops-ai extract/certificate) is not in this sprint, as with
 * the S24 acknowledgements: a person enters what the certificate says, and checkCertificates decides in code.
 */
type Tx = Prisma.TransactionClient
export type InspectionActor = { id: string; role: 'owner' | 'helper' }
export type InspectionDecision = 'release' | 'release_with_exception' | 'hold'

const HOLD_ACTIONS = ['inspection_certificate_query', 'client_tpi_notice'] as const
const PRE_READY: SupplierPoStatus[] = ['acknowledged', 'in_production']
const key = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null)

export interface InspectionItemView {
  id: string
  name: string
  pointType: 'review' | 'witness' | 'hold_point'
  result: 'open' | 'pass' | 'fail' | 'not_applicable'
  note: string | null
}
export interface InspectionCheckView {
  id: string
  documentKind: string
  against: string | null
  status: 'received' | 'requested' | 'pending' | 'missing' | 'not_applicable'
  checkResult: string | null
  ok: boolean | null
  dueAt: string | null
}
export interface RaisedItem {
  label: string
  state: 'Sent' | 'Auto' | 'Draft'
}
export interface InspectionPoView {
  poId: string
  number: string | null
  supplierName: string
  poStatus: SupplierPoStatus
  inspectionRequired: boolean
  inspection: {
    id: string
    status: InspectionStatus
    location: string | null
    scheduledAt: string | null
    bookedAt: string | null
    inspectorKind: 'client_tpi' | 'third_party' | 'indus' | 'supplier_self'
    inspectorName: string | null
    decisionNote: string | null
    photoFileIds: string[]
    items: InspectionItemView[]
    checks: InspectionCheckView[]
    raised: RaisedItem[]
  } | null
}
export interface InspectionView {
  ref: string
  orderId: string
  stage: string
  freightPausedReason: string | null
  pos: InspectionPoView[]
}

export async function inspectionView(ref: string): Promise<InspectionView | null> {
  const o = await opsDb.order.findUnique({
    where: { ref },
    select: {
      id: true,
      ref: true,
      stage: true,
      freightBookingPausedAt: true,
      freightBookingPausedReason: true,
      supplierPos: {
        where: { status: { notIn: ['draft', 'awaiting_approval', 'cancelled'] } },
        orderBy: { createdAt: 'asc' },
        select: {
          id: true,
          number: true,
          status: true,
          inspectionRequired: true,
          supplier: { select: { name: true } },
          inspections: {
            orderBy: { createdAt: 'desc' },
            take: 1,
            select: {
              id: true,
              status: true,
              location: true,
              scheduledAt: true,
              bookedAt: true,
              inspectorKind: true,
              inspectorName: true,
              decisionNote: true,
              photoFileIds: true,
              items: { orderBy: { position: 'asc' } },
              docChecks: { orderBy: { against: 'asc' } },
            },
          },
        },
      },
    },
  })
  if (!o) return null
  const inspIds = o.supplierPos.flatMap((p) => p.inspections.map((i) => i.id))
  const actions = inspIds.length
    ? await opsDb.assistantAction.findMany({
        where: {
          subjectType: 'inspection',
          subjectId: { in: inspIds },
          actionKey: { in: [...HOLD_ACTIONS] },
        },
        orderBy: { createdAt: 'desc' },
        select: { subjectId: true, actionKey: true, state: true },
      })
    : []
  return {
    ref: o.ref,
    orderId: o.id,
    stage: o.stage,
    freightPausedReason: o.freightBookingPausedAt
      ? (o.freightBookingPausedReason ?? 'Paused')
      : null,
    pos: o.supplierPos.map((p) => {
      const i = p.inspections[0]
      const raised: RaisedItem[] = []
      if (i) {
        for (const k of HOLD_ACTIONS) {
          const a = actions.find((x) => x.subjectId === i.id && x.actionKey === k)
          if (!a) continue
          raised.push({
            label:
              k === 'client_tpi_notice'
                ? 'Note to the client’s inspector'
                : 'Corrected certificates from the supplier',
            state: a.state === 'done' ? 'Sent' : 'Draft',
          })
        }
        if (i.status === 'hold' && o.freightBookingPausedAt)
          raised.push({ label: 'Freight booking paused', state: 'Auto' })
      }
      return {
        poId: p.id,
        number: p.number,
        supplierName: p.supplier.name,
        poStatus: p.status as SupplierPoStatus,
        inspectionRequired: p.inspectionRequired,
        inspection: i
          ? {
              id: i.id,
              status: i.status as InspectionStatus,
              location: i.location,
              scheduledAt: i.scheduledAt?.toISOString() ?? null,
              bookedAt: i.bookedAt?.toISOString() ?? null,
              inspectorKind: i.inspectorKind,
              inspectorName: i.inspectorName,
              decisionNote: i.decisionNote,
              photoFileIds: i.photoFileIds,
              items: i.items.map((x) => ({
                id: x.id,
                name: x.name,
                pointType: x.pointType,
                result: x.result,
                note: x.note,
              })),
              checks: i.docChecks.map((c) => ({
                id: c.id,
                documentKind: c.documentKind,
                against: c.against,
                status: c.status,
                checkResult: c.checkResult,
                ok: c.ok,
                dueAt: key(c.dueAt),
              })),
              raised,
            }
          : null,
      }
    }),
  }
}

async function load(tx: Tx, inspectionId: string) {
  const i = await tx.inspection.findUnique({
    where: { id: inspectionId },
    select: {
      id: true,
      status: true,
      supplierPoId: true,
      items: { select: { pointType: true, result: true } },
      docChecks: { select: { ok: true, status: true } },
      supplierPo: {
        select: { status: true, orderId: true, order: { select: { enquiryId: true } } },
      },
    },
  })
  if (!i) throw new SafeError('That inspection was not found.')
  return i
}

/** Every hold point passed or was marked not applicable by a person. */
const holdPointsPassed = (items: Array<{ pointType: string; result: string }>) =>
  items
    .filter((x) => x.pointType === 'hold_point')
    .every((x) => x.result === 'pass' || x.result === 'not_applicable')

async function moveInspection(
  tx: Tx,
  c: {
    inspectionId: string
    from: InspectionStatus
    to: InspectionStatus
    by: InspectionActor | null
    enquiryId: string
    reason?: string | null
    data?: Prisma.InspectionUncheckedUpdateManyInput
    holdPoints?: boolean
    docsOk?: boolean
  }
) {
  const check = canInspectionTransition(c.from, c.to, {
    actor: c.by ? { kind: 'user', role: c.by.role } : { kind: 'system' },
    holdPointsPassed: c.holdPoints ?? false,
    documentsOk: c.docsOk ?? false,
    reason: c.reason ?? null,
  })
  if (!check.ok) throw new TransitionRefused(c.from, c.to, check.reason)
  await writeTracked(
    tx,
    {
      actor: c.by ? { kind: 'user', id: c.by.id } : { kind: 'system' },
      enquiryId: c.enquiryId,
      subjectType: 'inspection',
      subjectId: c.inspectionId,
      changes: [{ field: 'status', before: c.from, after: c.to, kind: 'status' }],
      note: c.reason ?? null,
    },
    async (t) => {
      const { count } = await t.inspection.updateMany({
        where: { id: c.inspectionId, status: c.from },
        data: { ...c.data, status: c.to },
      })
      if (count === 0)
        throw new TransitionRefused(c.from, c.to, 'The inspection changed meanwhile; reload')
    }
  )
}

export interface BookInput {
  supplierPoId: string
  location: string
  scheduledAt: string
  inspectorKind: 'client_tpi' | 'third_party' | 'indus' | 'supplier_self'
  inspectorName: string | null
}

/** Book the inspection of a PO (Owner or Helper): a new row booked, with the default MTC check per line. */
export async function bookInspection(by: InspectionActor, i: BookInput): Promise<string> {
  const po = await opsDb.supplierPo.findUnique({
    where: { id: i.supplierPoId },
    select: {
      status: true,
      inspectionRequired: true,
      order: { select: { enquiryId: true } },
      lines: { select: { position: true, qty: true } },
      inspections: { where: { status: { notIn: ['cancelled', 'failed'] } }, select: { id: true } },
    },
  })
  if (!po) throw new SafeError('That PO was not found.')
  if (!po.inspectionRequired) throw new SafeError('This PO needs no inspection.')
  if (po.inspections.length) throw new SafeError('This PO already has an inspection.')
  if (!['acknowledged', 'in_production', 'ready'].includes(po.status))
    throw new SafeError('Book the inspection once the supplier has acknowledged the PO.')
  const when = new Date(i.scheduledAt)
  if (Number.isNaN(when.getTime())) throw new SafeError('Pick the inspection date.')
  const reqs = defaultCertificateRequirements(
    po.lines.map((l) => ({ position: l.position, qty: Number(l.qty) }))
  )
  return opsDb.$transaction(async (tx) => {
    await setActor(tx, { kind: 'user', id: by.id })
    const row = await tx.inspection.create({
      data: {
        supplierPoId: i.supplierPoId,
        location: i.location.trim() || null,
        scheduledAt: when,
        bookedAt: new Date(),
        inspectorKind: i.inspectorKind,
        inspectorName: i.inspectorName?.trim() || null,
        status: 'booked',
        docChecks: {
          create: reqs.map((r) => ({
            documentKind: r.kind,
            against: r.linePosition == null ? 'Whole PO' : `Line ${r.linePosition}`,
            status: 'pending' as const,
          })),
        },
      },
      select: { id: true },
    })
    await writeTracked(
      tx,
      {
        actor: { kind: 'user', id: by.id },
        enquiryId: po.order.enquiryId,
        subjectType: 'inspection',
        subjectId: row.id,
        changes: [{ field: 'status', before: null, after: 'booked', kind: 'status' }],
        note: `Inspection booked for ${key(when)}`,
      },
      async () => undefined
    )
    return row.id
  }, TX_OPTIONS)
}

/** Add an ITP point the client's plan does not list. */
export async function addItpItem(
  by: InspectionActor,
  i: { inspectionId: string; name: string; pointType: 'review' | 'witness' | 'hold_point' }
): Promise<void> {
  const name = i.name.trim()
  if (!name) throw new SafeError('Name the ITP point.')
  await opsDb.$transaction(async (tx) => {
    await setActor(tx, { kind: 'user', id: by.id })
    const insp = await load(tx, i.inspectionId)
    if (
      INSPECTION_RELEASED.includes(insp.status as InspectionStatus) ||
      insp.status === 'cancelled'
    )
      throw new SafeError('This inspection is closed.')
    const n = await tx.inspectionItem.count({ where: { inspectionId: i.inspectionId } })
    await tx.inspectionItem.create({
      data: { inspectionId: i.inspectionId, name, pointType: i.pointType, position: n + 1 },
    })
  }, TX_OPTIONS)
}

/** Record one ITP point's result. The first result starts the inspection (booked → in progress). */
export async function recordItpResult(
  by: InspectionActor,
  i: { itemId: string; result: 'open' | 'pass' | 'fail' | 'not_applicable'; note: string | null }
): Promise<void> {
  await opsDb.$transaction(async (tx) => {
    await setActor(tx, { kind: 'user', id: by.id })
    const item = await tx.inspectionItem.findUnique({
      where: { id: i.itemId },
      select: { inspectionId: true, result: true },
    })
    if (!item) throw new SafeError('That ITP point was not found.')
    const insp = await load(tx, item.inspectionId)
    const status = insp.status as InspectionStatus
    if (!['booked', 'in_progress', 'hold'].includes(status))
      throw new SafeError('Results are recorded while the inspection is open.')
    if (status === 'booked')
      await moveInspection(tx, {
        inspectionId: insp.id,
        from: 'booked',
        to: 'in_progress',
        by,
        enquiryId: insp.supplierPo.order.enquiryId,
      })
    await writeTracked(
      tx,
      {
        actor: { kind: 'user', id: by.id },
        enquiryId: insp.supplierPo.order.enquiryId,
        subjectType: 'inspection',
        subjectId: insp.id,
        changes: [{ field: 'itp_result', before: item.result, after: i.result, kind: 'other' }],
        note: i.note?.trim() || null,
      },
      (t) =>
        t.inspectionItem.update({
          where: { id: i.itemId },
          data: { result: i.result, note: i.note?.trim() || null },
        })
    )
  }, TX_OPTIONS)
}

export interface CertificateEntry {
  inspectionId: string
  kind: CertificateKind
  number: string | null
  standard: string | null
  heats: string[]
  linePosition: number | null
  setsCovered: number | null
  grade: string | null
}

/**
 * Record a certificate as the person read it (a received Document with its facts) and re-run the checks
 * (`check_certificates`, in code). A hold whose checks now all pass, with every hold point passed, lifts: the
 * inspection goes back to in progress and on to passed, and the freight booking resumes.
 */
export async function recordCertificate(
  by: InspectionActor,
  c: CertificateEntry
): Promise<{ sentence: string; lifted: boolean }> {
  return opsDb.$transaction(async (tx) => {
    await setActor(tx, { kind: 'user', id: by.id })
    const insp = await load(tx, c.inspectionId)
    const status = insp.status as InspectionStatus
    if (!['booked', 'in_progress', 'hold', 'passed'].includes(status))
      throw new SafeError('Certificates are checked while the inspection is open.')
    const facts: CertificateFacts = {
      kind: c.kind,
      standard: c.standard?.trim() || null,
      heats: c.heats.map((h) => h.trim()).filter(Boolean),
      linePosition: c.linePosition,
      setsCovered: c.setsCovered,
      grade: c.grade?.trim() || null,
    }
    await tx.document.create({
      data: {
        kind: c.kind,
        direction: 'received',
        status: 'received',
        number: c.number?.trim() || null,
        orderId: insp.supplierPo.orderId,
        enquiryId: insp.supplierPo.order.enquiryId,
        subjectType: 'inspection',
        subjectId: insp.id,
        extractedFields: facts as unknown as Prisma.InputJsonValue,
      },
    })
    const sentence = await recheck(tx, insp.id, insp.supplierPoId, insp.supplierPo.order.enquiryId)
    let lifted = false
    if (status === 'hold') {
      const after = await load(tx, insp.id)
      if (certificatesOk(after.docChecks) && holdPointsPassed(after.items)) {
        const enquiryId = insp.supplierPo.order.enquiryId
        await moveInspection(tx, {
          inspectionId: insp.id,
          from: 'hold',
          to: 'in_progress',
          by,
          enquiryId,
          reason: 'The reissued certificate checks ok',
        })
        await moveInspection(tx, {
          inspectionId: insp.id,
          from: 'in_progress',
          to: 'passed',
          by,
          enquiryId,
        })
        await resumeFreightBooking(tx, insp.supplierPo.orderId, enquiryId)
        lifted = true
      }
    }
    return { sentence, lifted }
  }, TX_OPTIONS)
}

/** Re-run the certificate checks for an inspection; rows a person marked not applicable stay. */
async function recheck(
  tx: Tx,
  inspectionId: string,
  poId: string,
  enquiryId: string
): Promise<string> {
  const [po, docs, existing, pl] = await Promise.all([
    tx.supplierPo.findUniqueOrThrow({
      where: { id: poId },
      select: { lines: { select: { position: true, qty: true } } },
    }),
    tx.document.findMany({
      where: {
        subjectType: 'inspection',
        subjectId: inspectionId,
        direction: 'received',
        status: 'received',
      },
      orderBy: { createdAt: 'asc' },
      select: { id: true, extractedFields: true },
    }),
    tx.inspectionDocumentCheck.findMany({
      where: { inspectionId },
      select: { id: true, documentKind: true, against: true, status: true, dueAt: true },
    }),
    tx.document.findFirst({
      where: {
        kind: 'supplier_packing_list',
        direction: 'received',
        subjectType: 'supplier_po',
        subjectId: poId,
      },
      orderBy: { createdAt: 'desc' },
      select: { extractedFields: true },
    }),
  ])
  const poLines = po.lines.map((l) => ({ position: l.position, qty: Number(l.qty) }))
  const certificates = docs.map((d) => ({
    ...(d.extractedFields as unknown as CertificateFacts),
    documentId: d.id,
  }))
  const plHeats = (pl?.extractedFields as { heats?: string[] } | null)?.heats ?? null
  const reqs = existing
    .filter((e) => e.status !== 'not_applicable')
    .map((e) => ({
      kind: e.documentKind as CertificateKind,
      linePosition: e.against?.startsWith('Line ') ? Number(e.against.slice(5)) : null,
      dueAt: key(e.dueAt),
    }))
  const drafts = checkCertificates({
    poLines,
    certificates,
    packingListHeats: plHeats,
    requirements: reqs,
  })
  for (const d of drafts) {
    const row = existing.find((e) => e.documentKind === d.documentKind && e.against === d.against)
    const data = {
      documentId: d.documentId,
      status: d.status,
      checkResult: d.checkResult,
      ok: d.ok,
      dueAt: d.dueAt ? new Date(`${d.dueAt}T00:00:00Z`) : null,
    }
    if (row) await tx.inspectionDocumentCheck.update({ where: { id: row.id }, data })
    else
      await tx.inspectionDocumentCheck.create({
        data: { ...data, inspectionId, documentKind: d.documentKind, against: d.against },
      })
  }
  const sentence = certificateSentence(drafts)
  await tx.activityEvent.create({
    data: {
      kind: 'decision',
      actorKind: 'assistant',
      enquiryId,
      subjectType: 'inspection',
      subjectId: inspectionId,
      field: 'certificates',
      after: sentence as Prisma.InputJsonValue,
      note: sentence,
    },
  })
  return sentence
}

/** A person marks a required document not applicable (or back to pending). */
export async function setCheckNotApplicable(
  by: InspectionActor,
  i: { checkId: string; notApplicable: boolean }
): Promise<void> {
  await opsDb.$transaction(async (tx) => {
    await setActor(tx, { kind: 'user', id: by.id })
    const c = await tx.inspectionDocumentCheck.findUnique({
      where: { id: i.checkId },
      select: {
        status: true,
        inspection: {
          select: {
            id: true,
            supplierPoId: true,
            supplierPo: { select: { order: { select: { enquiryId: true } } } },
          },
        },
      },
    })
    if (!c) throw new SafeError('That check was not found.')
    const to = i.notApplicable ? 'not_applicable' : 'pending'
    await writeTracked(
      tx,
      {
        actor: { kind: 'user', id: by.id },
        enquiryId: c.inspection.supplierPo.order.enquiryId,
        subjectType: 'inspection',
        subjectId: c.inspection.id,
        changes: [{ field: 'document_check', before: c.status, after: to, kind: 'other' }],
      },
      (t) =>
        t.inspectionDocumentCheck.update({
          where: { id: i.checkId },
          data: { status: to, ok: i.notApplicable ? null : false },
        })
    )
    if (!i.notApplicable)
      await recheck(
        tx,
        c.inspection.id,
        c.inspection.supplierPoId,
        c.inspection.supplierPo.order.enquiryId
      )
  }, TX_OPTIONS)
}

/**
 * Board 42 "Record decision". Release (Owner or Helper) needs every hold point and certificate; release with an
 * exception is the Owner's alone, with a reason; hold pauses the freight booking and drafts the two emails.
 * A release moves the PO to inspected and, when every PO of the order is inspected or needs none, the order on to
 * freight.
 */
export async function recordInspectionDecision(
  by: InspectionActor,
  d: { inspectionId: string; decision: InspectionDecision; reason: string | null }
): Promise<InspectionStatus> {
  if (d.decision === 'release_with_exception' && by.role !== 'owner')
    throw new SafeError('Only the Owner releases with an exception.')
  const reason = d.reason?.trim() || null
  const result = await opsDb.$transaction(async (tx) => {
    await setActor(tx, { kind: 'user', id: by.id })
    const insp = await load(tx, d.inspectionId)
    const enquiryId = insp.supplierPo.order.enquiryId
    let status = insp.status as InspectionStatus
    const holdPoints = holdPointsPassed(insp.items)
    const docsOk = certificatesOk(insp.docChecks)
    const step = async (
      to: InspectionStatus,
      extra: Partial<Parameters<typeof moveInspection>[1]> = {}
    ) => {
      await moveInspection(tx, {
        inspectionId: insp.id,
        from: status,
        to,
        by,
        enquiryId,
        holdPoints,
        docsOk,
        ...extra,
      })
      status = to
    }
    if (status === 'booked') await step('in_progress')
    if (d.decision === 'hold') {
      if (status !== 'in_progress')
        throw new SafeError('Only an inspection in progress is put on hold.')
      await step('hold', {
        reason,
        data: { decisionNote: reason, decidedById: by.id, decidedAt: new Date() },
      })
      await pauseFreightBooking(
        tx,
        insp.supplierPo.orderId,
        enquiryId,
        reason ?? 'Inspection on hold'
      )
      // Board 196: the hold opens the failed-inspection exception (a re-inspection's hold joins the first one).
      await openFromInspection(tx, insp.id, { kind: 'user', id: by.id })
      return { status, hold: true, enquiryId }
    }
    if (d.decision === 'release') {
      if (status === 'in_progress') {
        if (insp.items.some((x) => x.result === 'fail'))
          throw new SafeError('An ITP point failed: hold, or release with an exception.')
        await step('passed')
      }
      await step('released', {
        reason,
        data: { decisionNote: reason, decidedById: by.id, decidedAt: new Date() },
      })
    } else {
      if (status === 'in_progress') await step(holdPoints && docsOk ? 'passed' : 'hold', { reason })
      await step('released_with_exception', {
        reason,
        data: { decisionNote: reason, decidedById: by.id, decidedAt: new Date() },
      })
    }
    await releasePo(tx, insp.supplierPoId, insp.supplierPo.status as SupplierPoStatus, by, reason)
    await resolveOnInspectionReleased(tx, insp.id, { kind: 'user', id: by.id })
    await resumeFreightBooking(tx, insp.supplierPo.orderId, enquiryId)
    await advanceOrderIfAllInspected(tx, insp.supplierPo.orderId, by)
    return { status, hold: false, enquiryId }
  }, TX_OPTIONS)
  if (result.hold)
    for (const actionKey of HOLD_ACTIONS)
      await requestAction({
        actionKey,
        subjectType: 'inspection',
        subjectId: d.inspectionId,
        enquiryId: result.enquiryId,
        trigger: 'person',
        origin: 'live',
        sourceVersion: `hold:${Date.now()}`,
        requestedById: by.id,
      })
  return result.status
}

async function releasePo(
  tx: Tx,
  poId: string,
  from: SupplierPoStatus,
  by: InspectionActor,
  reason: string | null
) {
  const actor = { kind: 'user' as const, id: by.id, role: by.role }
  let s = from
  if (s === 'acknowledged') {
    await changeSupplierPoStatus(tx, { poId, to: 'in_production', actor })
    s = 'in_production'
  }
  if (PRE_READY.includes(s)) {
    await changeSupplierPoStatus(tx, { poId, to: 'ready', actor, note: 'Ready at inspection' })
    s = 'ready'
  }
  if (s === 'ready')
    await changeSupplierPoStatus(tx, { poId, to: 'inspected', actor, note: reason })
}

async function advanceOrderIfAllInspected(tx: Tx, orderId: string, by: InspectionActor) {
  const o = await tx.order.findUniqueOrThrow({
    where: { id: orderId },
    select: {
      stage: true,
      supplierPos: {
        where: { status: { not: 'cancelled' } },
        select: { status: true, inspectionRequired: true },
      },
    },
  })
  const done = o.supplierPos.every(
    (p) =>
      !p.inspectionRequired ||
      ['inspected', 'shipped', 'delivered', 'invoiced', 'closed'].includes(p.status)
  )
  if (!done) return
  const actor = { kind: 'user' as const, id: by.id }
  if (o.stage === 'production')
    await changeOrderStage(tx, { orderId, to: 'inspection', ctx: { needsInspection: true }, actor })
  if (o.stage === 'production' || o.stage === 'inspection')
    await changeOrderStage(tx, {
      orderId,
      to: 'freight',
      ctx: { needsInspection: true },
      actor,
      note: 'Every PO inspected',
    })
}

/** A hold pauses the freight booking (S25-T04 refuses to book while it is set). Automatic and logged. */
export async function pauseFreightBooking(
  tx: Tx,
  orderId: string,
  enquiryId: string,
  reason: string
): Promise<void> {
  await writeTracked(
    tx,
    {
      actor: { kind: 'system' },
      enquiryId,
      subjectType: 'order',
      subjectId: orderId,
      changes: [{ field: 'freightBookingPaused', before: null, after: reason, kind: 'other' }],
      note: 'Freight booking paused: inspection on hold',
    },
    (t) =>
      t.order.update({
        where: { id: orderId },
        data: { freightBookingPausedAt: new Date(), freightBookingPausedReason: reason },
      })
  )
}

async function resumeFreightBooking(tx: Tx, orderId: string, enquiryId: string): Promise<void> {
  const o = await tx.order.findUniqueOrThrow({
    where: { id: orderId },
    select: { freightBookingPausedReason: true, freightBookingPausedAt: true },
  })
  if (!o.freightBookingPausedAt) return
  await writeTracked(
    tx,
    {
      actor: { kind: 'system' },
      enquiryId,
      subjectType: 'order',
      subjectId: orderId,
      changes: [
        {
          field: 'freightBookingPaused',
          before: o.freightBookingPausedReason,
          after: null,
          kind: 'other',
        },
      ],
      note: 'Freight booking resumed',
    },
    (t) =>
      t.order.update({
        where: { id: orderId },
        data: { freightBookingPausedAt: null, freightBookingPausedReason: null },
      })
  )
}
