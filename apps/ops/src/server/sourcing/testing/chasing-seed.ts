import type { $Enums, opsDb as OpsDb } from '@indus/ops-db'
import { seedGroups, seedSourcing, type SourcingSeed } from './sourcing-seed'

/**
 * S14 DB tests, e2e and parity data: one RFQ of the S12 seed already sent to some suppliers, each with its own
 * thread in the purchase mailbox holding the RFQ as sent (so follow-ups reply In-Reply-To it), the RFQ lines as
 * sent, and the recipient's status, reply-by and chaser count as given. Neutral names only (CLAUDE.md §12).
 */
export interface SentRecipientSpec {
  /** Index into the S12 seed's suppliers. */
  supplier: number
  /** Reply-by, in days from now (negative: in the past). */
  replyByDays: number
  status?: $Enums.RecipientStatus
  chasersSent?: number
  lastChasedDays?: number | null
  outOfOfficeUntilDays?: number | null
  timezone?: string
}

export interface SentRfqSeed {
  seed: SourcingSeed
  groups: Array<{ id: string; name: string; ref: string; rfqId: string }>
  rfqId: string
  rfqRef: string
  enquiryId: string
  recipientIds: string[]
  threadIds: string[]
  rfqOutboundIds: string[]
  purchaseMailboxId: string
  salesMailboxId: string
}

const DAY = 86_400_000

/** A live mailbox of the role that can send, the oldest, or a new one for this tag. */
export async function liveMailbox(
  db: typeof OpsDb,
  role: 'client' | 'supplier',
  tag: string
): Promise<string> {
  const found = await db.mailbox.findFirst({
    where: { role, status: 'live', canSend: true },
    orderBy: { createdAt: 'asc' },
    select: { id: true },
  })
  if (found) return found.id
  const address = `${role === 'client' ? 'sales' : 'purchase'}-${tag}@example.test`
  const m = await db.mailbox.create({
    data: {
      address,
      displayName: role === 'client' ? 'Sales Example' : 'Purchase Example',
      role,
      status: 'live',
      canSend: true,
      canRead: true,
      sendAsAliases: [address],
      syncState: { create: {} },
    },
    select: { id: true },
  })
  return m.id
}

export async function seedSentRfq(
  db: typeof OpsDb,
  opts: {
    tag: string
    ref: string
    group?: string
    recipients: readonly SentRecipientSpec[]
    now?: Date
    /** Send the RFQ this many days before now. */
    sentDays?: number
  }
): Promise<SentRfqSeed> {
  const now = opts.now ?? new Date()
  const at = (d: number) => new Date(now.getTime() + d * DAY)
  const date = (d: number) => new Date(at(d).toISOString().slice(0, 10))
  const purchaseMailboxId = await liveMailbox(db, 'supplier', opts.tag)
  const salesMailboxId = await liveMailbox(db, 'client', opts.tag)
  const seed = await seedSourcing(db, { tag: opts.tag, ref: opts.ref, isolateTrades: true })
  const groups = await seedGroups(db, seed)
  const g = groups.find((x) => x.name.startsWith(opts.group ?? 'Limit switches')) ?? groups[0]!
  const rfq = await db.supplierRfq.update({
    where: { id: g.rfqId },
    data: { status: 'sent', replyBy: date(opts.recipients[0]?.replyByDays ?? -1) },
    select: {
      id: true,
      ref: true,
      tradeGroup: {
        select: { lines: { select: { id: true, no: true, qty: true, description: true } } },
      },
    },
  })
  const lines = [...(rfq.tradeGroup?.lines ?? [])].sort((a, b) => a.no - b.no)
  for (const [i, l] of lines.entries())
    await db.supplierRfqLine.upsert({
      where: { rfqId_lineId: { rfqId: rfq.id, lineId: l.id } },
      create: {
        rfqId: rfq.id,
        lineId: l.id,
        position: i + 1,
        qtyAsked: l.qty,
        sentDescription: l.description,
      },
      update: {},
    })
  const subject = `RFQ ${rfq.ref} — ${g.name} · ${lines.length} line${lines.length === 1 ? '' : 's'}`
  const recipientIds: string[] = []
  const threadIds: string[] = []
  const rfqOutboundIds: string[] = []
  const sentAt = at(-(opts.sentDays ?? 6))
  for (const [i, spec] of opts.recipients.entries()) {
    const supplierId = seed.supplierIds[spec.supplier]!
    const contact = await db.contact.findFirstOrThrow({
      where: { companyId: supplierId },
      select: { id: true, email: true },
    })
    const thread = await db.mailThread.create({
      data: {
        mailboxId: purchaseMailboxId,
        gmailThreadId: `s14-${opts.tag}-${i}`,
        subject,
        lastMessageAt: sentAt,
        enquiryId: seed.enquiryId,
      },
      select: { id: true },
    })
    const rfcId = `<s14-${opts.tag}-${i}@indushydraulics.me>`
    const out = await db.outboundEmail.create({
      data: {
        kind: 'supplier_rfq',
        mailboxId: purchaseMailboxId,
        threadId: thread.id,
        toAddresses: [contact.email!],
        ccAddresses: [],
        bccAddresses: [],
        subject,
        bodyHtml: '<p>RFQ</p>',
        bodyText: 'RFQ',
        status: 'sent',
        sentAt,
        rfcMessageId: rfcId,
        gmailMessageId: `s14-${opts.tag}-${i}-sent`,
        idempotencyKey: `s14seed:${opts.tag}:${i}`,
        enquiryId: seed.enquiryId,
        companyId: supplierId,
        contactId: contact.id,
        subjectType: 'supplier_rfq_recipient',
      },
      select: { id: true },
    })
    await db.mailMessage.create({
      data: {
        mailboxId: purchaseMailboxId,
        threadId: thread.id,
        gmailMessageId: `s14-${opts.tag}-${i}-out`,
        rfcMessageId: rfcId,
        direction: 'outbound',
        origin: 'live',
        fromAddress: 'purchase@example.test',
        toAddresses: [contact.email!],
        ccAddresses: [],
        subject,
        bodyText: 'RFQ',
        sentAt,
        labelsApplied: [],
      },
    })
    const r = await db.supplierRfqRecipient.create({
      data: {
        rfqId: rfq.id,
        supplierId,
        contactId: contact.id,
        status: spec.status ?? 'sent',
        sentAt,
        replyBy: date(spec.replyByDays),
        threadId: thread.id,
        outboundId: out.id,
        supplierTimezone: spec.timezone ?? 'Asia/Dubai',
        chasersSent: spec.chasersSent ?? 0,
        lastChasedAt: spec.lastChasedDays == null ? null : at(spec.lastChasedDays),
        outOfOfficeUntil:
          spec.outOfOfficeUntilDays == null ? null : date(spec.outOfOfficeUntilDays),
      },
      select: { id: true },
    })
    await db.outboundEmail.update({ where: { id: out.id }, data: { subjectId: r.id } })
    recipientIds.push(r.id)
    threadIds.push(thread.id)
    rfqOutboundIds.push(out.id)
  }
  return {
    seed,
    groups,
    rfqId: rfq.id,
    rfqRef: rfq.ref,
    enquiryId: seed.enquiryId,
    recipientIds,
    threadIds,
    rfqOutboundIds,
    purchaseMailboxId,
    salesMailboxId,
  }
}
