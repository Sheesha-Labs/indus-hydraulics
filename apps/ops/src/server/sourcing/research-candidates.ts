import 'server-only'
import { opsDb } from '@indus/ops-db'
import { emitEvent } from '../../inngest/emit'
import { RFQ_DRAFT_REQUESTED } from '../../inngest/sourcing/rfq-draft'
import { SafeError } from '../../lib/safe-message'
import { bumpCounters } from '../assistant/live-counter'
import { writeTracked } from '../assistant/write-tracked'
import { addCandidateToRfq, createSupplierFromCandidate } from '../directory/create-from-candidate'
import { draftableRfqs } from './draft-rfq'
import {
  buildGroupBriefs,
  requestEquivalentsQuestions,
  researchLiveKey,
  verifyCandidate,
} from './research'

/**
 * What a person does with research candidates on board 124 and the 127 states (S13-T05/T06), behind the segment's
 * server actions: add to the group's RFQ (then redraft it), add to the directory only, set aside with a reason
 * (a learning signal), add the top A candidates, merge two names of one supplier or keep them apart, draft
 * website-form text from the checked brief, check unreachable sites again, and ask the equivalents question.
 */
export async function candidateRun(candidateId: string, runId: string) {
  const c = await opsDb.researchCandidate.findFirst({
    where: { id: candidateId, runId },
    select: { run: { select: { enquiryId: true, enquiry: { select: { ref: true } } } } },
  })
  if (!c) throw new SafeError('That candidate is not on this search.')
  return c.run
}

/** The S12 draft run keys on the RFQ and its recipients; a new recipient is a new version. */
async function redraft(rfqId: string, enquiryId: string, userId: string): Promise<void> {
  const ready = (await draftableRfqs(enquiryId)).find((r) => r.id === rfqId)
  if (!ready) return
  await emitEvent({
    name: RFQ_DRAFT_REQUESTED,
    id: `rfq-draft:${rfqId}:${ready.version}`,
    data: { rfqId, enquiryId, userId, version: ready.version },
  })
}

export async function addToRfq(
  runId: string,
  candidateId: string,
  userId: string
): Promise<{ companyId: string }> {
  const run = await candidateRun(candidateId, runId)
  const r = await opsDb.$transaction((tx) => addCandidateToRfq(tx, candidateId, { id: userId }))
  await redraft(r.rfqId, run.enquiryId, userId)
  await bumpCounters([researchLiveKey(run.enquiry.ref)])
  return { companyId: r.companyId }
}

export async function addAndKeep(
  runId: string,
  candidateId: string,
  userId: string
): Promise<{ companyId: string }> {
  const run = await candidateRun(candidateId, runId)
  const r = await opsDb.$transaction((tx) =>
    createSupplierFromCandidate(tx, candidateId, { id: userId })
  )
  await bumpCounters([researchLiveKey(run.enquiry.ref)])
  return { companyId: r.companyId }
}

export async function setNotSuitable(
  runId: string,
  candidateId: string,
  reason: string,
  userId: string
): Promise<void> {
  const run = await candidateRun(candidateId, runId)
  await opsDb.$transaction(async (tx) => {
    const c = await tx.researchCandidate.findUniqueOrThrow({
      where: { id: candidateId },
      select: { status: true, name: true },
    })
    await writeTracked(
      tx,
      {
        actor: { kind: 'user', id: userId },
        enquiryId: run.enquiryId,
        subjectType: 'research_run',
        subjectId: runId,
        changes: [
          { field: 'candidate', before: c.status, after: 'not_suitable', kind: 'decision' },
        ],
        note: `${c.name}: ${reason}`,
      },
      (t) =>
        t.researchCandidate.update({
          where: { id: candidateId },
          data: { status: 'not_suitable', notSuitableReason: reason, decidedById: userId },
        })
    )
    // A choice the research learns from (S07 preference signals).
    await tx.preferenceSignal.create({
      data: {
        kind: 'reject',
        actionKey: 'research_suppliers',
        payload: { candidate: c.name, reason },
        createdById: userId,
      },
    })
  })
  await bumpCounters([researchLiveKey(run.enquiry.ref)])
}

export async function addTopA(
  runId: string,
  groupId: string,
  userId: string
): Promise<{ added: number; skipped: string[] }> {
  const top = await opsDb.researchCandidate.findMany({
    where: { runId, tradeGroupId: groupId, priority: 'a', status: 'verified' },
    orderBy: { createdAt: 'asc' },
    take: 6,
    select: { id: true, name: true },
  })
  if (!top.length) throw new SafeError('No verified A-priority candidate is left to add.')
  const run = await candidateRun(top[0]!.id, runId)
  const skipped: string[] = []
  let rfqId: string | null = null
  await opsDb.$transaction(async (tx) => {
    for (const c of top) {
      try {
        rfqId = (await addCandidateToRfq(tx, c.id, { id: userId })).rfqId
      } catch (e) {
        if (e instanceof SafeError) skipped.push(c.name)
        else throw e
      }
    }
  })
  if (rfqId) await redraft(rfqId, run.enquiryId, userId)
  await bumpCounters([researchLiveKey(run.enquiry.ref)])
  return { added: top.length - skipped.length, skipped }
}

/** "Same supplier, two names": the first keeps its name; contacts and evidence are combined; the other is set aside. */
export async function mergeCandidates(
  runId: string,
  keepId: string,
  dropId: string,
  userId: string
): Promise<void> {
  const run = await candidateRun(keepId, runId)
  await candidateRun(dropId, runId)
  await opsDb.$transaction(async (tx) => {
    const [keep, drop] = await Promise.all(
      [keepId, dropId].map((id) =>
        tx.researchCandidate.findUniqueOrThrow({
          where: { id },
          select: { name: true, contacts: true, evidence: true, sourceUrls: true, status: true },
        })
      )
    )
    if (keep!.status === 'rejected' || drop!.status === 'rejected')
      throw new SafeError('One of these was already set aside.')
    const contacts = [...((keep!.contacts ?? []) as Array<{ value: string }>)]
    for (const c of (drop!.contacts ?? []) as Array<{ value: string }>)
      if (!contacts.some((x) => x.value.toLowerCase() === c.value.toLowerCase())) contacts.push(c)
    const evidence = [
      ...((keep!.evidence ?? []) as unknown[]),
      ...((drop!.evidence ?? []) as unknown[]),
    ]
    await writeTracked(
      tx,
      {
        actor: { kind: 'user', id: userId },
        enquiryId: run.enquiryId,
        subjectType: 'research_run',
        subjectId: runId,
        changes: [
          {
            field: 'candidate',
            before: drop!.name,
            after: `merged into ${keep!.name}`,
            kind: 'decision',
          },
        ],
      },
      async (t) => {
        await t.researchCandidate.update({
          where: { id: keepId },
          data: {
            contacts: contacts as never,
            evidence: evidence as never,
            sourceUrls: [...new Set([...keep!.sourceUrls, ...drop!.sourceUrls])],
          },
        })
        await t.researchCandidate.update({
          where: { id: dropId },
          data: { status: 'rejected', reason: `Merged into ${keep!.name}`, decidedById: userId },
        })
      }
    )
  })
}

export async function keepSeparate(runId: string, aId: string, bId: string): Promise<void> {
  await candidateRun(aId, runId)
  const a = await opsDb.researchCandidate.findUniqueOrThrow({
    where: { id: aId },
    select: { facts: true },
  })
  const facts = (a.facts ?? {}) as { keepSeparate?: string[] }
  await opsDb.researchCandidate.update({
    where: { id: aId },
    data: { facts: { ...facts, keepSeparate: [...new Set([...(facts.keepSeparate ?? []), bId])] } },
  })
}

/**
 * "Send via website form ↗": copy-only text from the group's brief (identifier-checked like every brief), for a
 * person to paste into the supplier's contact form. Ops never fills or submits a form.
 */
export async function websiteFormText(runId: string, candidateId: string): Promise<string> {
  const run = await candidateRun(candidateId, runId)
  const c = await opsDb.researchCandidate.findUniqueOrThrow({
    where: { id: candidateId },
    select: { tradeGroupId: true },
  })
  if (!c.tradeGroupId) throw new SafeError('This candidate has no group.')
  const [brief] = await buildGroupBriefs(run.enquiryId, [c.tradeGroupId])
  const parts = brief!.briefText
    .split('\n')
    .filter(
      (l) => l.startsWith('- ') || l.startsWith('Equivalents') || l.startsWith('Do not offer')
    )
  return [
    'Hello,',
    '',
    'We are an industrial and oilfield equipment supplier based in Dubai, UAE. Please quote the following for delivery to Dubai:',
    ...parts,
    '',
    'Please include the unit price, lead time, price validity and country of origin, and reply by email.',
    '',
    'Thank you.',
  ].join('\n')
}

/** "Retry later" for sites that did not respond: verify them again now (robots.txt is never bypassed). */
export async function retryUnreachable(runId: string, ids: readonly string[]): Promise<number> {
  await candidateRun(ids[0]!, runId)
  await opsDb.researchCandidate.updateMany({
    where: {
      id: { in: [...ids] },
      runId,
      status: { in: ['directory_only', 'marketplace_only', 'verified'] },
    },
    data: { status: 'found' },
  })
  let ok = 0
  for (const id of ids) if ((await verifyCandidate(id)) === 'verified') ok++
  return ok
}

/** "Widen to equivalents": ask the equivalents question (board 125) for the group's lines. */
export async function widenToEquivalents(runId: string, groupId: string): Promise<number> {
  const run = await opsDb.researchRun.findUniqueOrThrow({
    where: { id: runId },
    select: { enquiryId: true },
  })
  const n = await requestEquivalentsQuestions(run.enquiryId, [groupId])
  if (!n) throw new SafeError('Every line here already has an equivalents decision.')
  return n
}

/** The lines of a group, for "Ask client for nameplate" (board 122). */
export async function groupLineNumbers(
  enquiryId: string,
  groupId: string
): Promise<{ name: string; nos: number[] }> {
  const g = await opsDb.tradeGroup.findFirst({
    where: { id: groupId, enquiryId },
    select: { name: true, lines: { where: { cancelledAt: null }, select: { no: true } } },
  })
  if (!g || !g.lines.length) throw new SafeError('That group has no lines.')
  return { name: g.name, nos: g.lines.map((l) => l.no).sort((a, b) => a - b) }
}
