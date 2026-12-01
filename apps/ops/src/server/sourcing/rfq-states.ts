import 'server-only'
import { registrationRequest, splitQuoted } from '@indus/ops-core'
import { opsDb } from '@indus/ops-db'

/**
 * Board 141 "NDA or portal registration" (S14-T04): a supplier's reply in an RFQ thread that asks Indus to register
 * on a portal or sign an NDA gives the Owner a task on Today — register or decline. The Assistant never signs up,
 * signs or accepts terms. One task per thread. Called by the mail router for supplier mail.
 */
export async function noteRegistrationRequest(messageId: string): Promise<string | null> {
  const m = await opsDb.mailMessage.findUnique({
    where: { id: messageId },
    select: {
      direction: true,
      origin: true,
      bodyText: true,
      threadId: true,
      thread: {
        select: {
          enquiryId: true,
          rfqRecipients: {
            take: 1,
            select: {
              id: true,
              rfq: { select: { ref: true, enquiryId: true } },
              supplier: { select: { name: true } },
            },
          },
        },
      },
    },
  })
  const r = m?.thread.rfqRecipients[0]
  if (!m || !r || m.direction !== 'inbound' || m.origin !== 'live' || !m.bodyText) return null
  const kind = registrationRequest(splitQuoted(m.bodyText).fresh)
  if (!kind) return null
  const open = await opsDb.task.findFirst({
    where: { kind: 'register_portal', subjectType: 'supplier_rfq_recipient', subjectId: r.id },
    select: { id: true },
  })
  if (open) return open.id
  const owner = await opsDb.user.findFirst({
    where: { role: 'owner', status: 'active' },
    select: { id: true },
  })
  const t = await opsDb.task.create({
    data: {
      title: `Register or decline: ${r.supplier.name} asks for ${kind === 'nda' ? 'an NDA' : 'portal registration'} on ${r.rfq.ref}`,
      kind: 'register_portal',
      source: 'assistant',
      dueAt: new Date(Date.now() + 86_400_000),
      assigneeId: owner?.id ?? null,
      enquiryId: r.rfq.enquiryId,
      subjectType: 'supplier_rfq_recipient',
      subjectId: r.id,
      notes: 'The Assistant never signs up, signs or accepts terms.',
    },
    select: { id: true },
  })
  return t.id
}

/** Sent RFQs every supplier regretted (coverage 0): ops.chase.schedule asks supplier research once per RFQ. */
export async function rfqsAllRegretted(): Promise<Array<{ rfqId: string; enquiryId: string }>> {
  const rfqs = await opsDb.supplierRfq.findMany({
    where: {
      status: 'sent',
      recipients: {
        some: { removedAt: null },
        every: { OR: [{ removedAt: { not: null } }, { status: 'regretted' }] },
      },
    },
    select: { id: true, enquiryId: true },
    take: 50,
  })
  return rfqs.map((r) => ({ rfqId: r.id, enquiryId: r.enquiryId }))
}
