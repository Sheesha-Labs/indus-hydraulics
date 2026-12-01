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

/** Client mailboxes this module created; `releaseSeedMailboxes` hands them back (see below). */
const CREATED_CLIENT_MAILBOXES = new Set<string>()

/**
 * Teardown for every S14 test file: a client mailbox the seed had to create is made Personal again (as ack-email's
 * spec does), because several screens read "the live client mailbox" (the purchase@ Cc on board 85, setup, the
 * relay) and a stray one changes what other suites see. Files run one at a time against the local database.
 */
export async function releaseSeedMailboxes(db: typeof OpsDb): Promise<void> {
  if (!CREATED_CLIENT_MAILBOXES.size) return
  await db.mailbox.updateMany({
    where: { id: { in: [...CREATED_CLIENT_MAILBOXES] }, role: 'client' },
    data: { role: 'personal' },
  })
  CREATED_CLIENT_MAILBOXES.clear()
}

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
  if (role === 'client') CREATED_CLIENT_MAILBOXES.add(m.id)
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

/**
 * Board 138 history for one recipient: `sent` chasers already gone in its thread (rows sent, emails sent with the
 * S14 wording), its count and last chase, and optionally an auto-reply naming a stand-in on the supplier's own
 * domain (the out-of-office card). Written straight, as a fixture: the engine is tested in chasers.db.test.ts.
 */
export async function seedChaseHistory(
  db: typeof OpsDb,
  s: SentRfqSeed,
  index: number,
  opts: { tag: string; sent: number; now?: Date; outOfOffice?: boolean }
): Promise<{ recipientId: string; supplierId: string }> {
  const now = opts.now ?? new Date()
  const recipientId = s.recipientIds[index]!
  const r = await db.supplierRfqRecipient.findUniqueOrThrow({
    where: { id: recipientId },
    select: {
      supplierId: true,
      threadId: true,
      contactId: true,
      contact: { select: { email: true } },
      supplier: { select: { domains: true, name: true } },
    },
  })
  const rfq = await db.supplierRfq.findUniqueOrThrow({
    where: { id: s.rfqId },
    select: { ref: true, tradeGroup: { select: { name: true } } },
  })
  const lastDays = [-5, -3, -1]
  for (let n = 1; n <= opts.sent; n += 1) {
    const at = new Date(now.getTime() + (lastDays[n - 1] ?? -1) * DAY)
    const out = await db.outboundEmail.create({
      data: {
        kind: 'supplier_chaser',
        mailboxId: s.purchaseMailboxId,
        threadId: r.threadId,
        toAddresses: [r.contact!.email!],
        ccAddresses: [],
        bccAddresses: [],
        subject: `Re: RFQ ${rfq.ref} — ${rfq.tradeGroup?.name ?? 'RFQ'}`,
        bodyText: `Dear Sir or Madam,\n\nA short follow-up on our RFQ ${rfq.ref} for ${(rfq.tradeGroup?.name ?? 'the items').toLowerCase()} (2 lines, below). A price for either line would help.`,
        bodyHtml: '<p>Follow-up</p>',
        status: 'sent',
        sentAt: at,
        gmailMessageId: `s14h-${opts.tag}-${index}-${n}`,
        idempotencyKey: `chaser:${s.rfqId}:${n}:${recipientId}`,
        enquiryId: s.enquiryId,
        companyId: r.supplierId,
        contactId: r.contactId,
        subjectType: 'supplier_rfq_recipient',
        subjectId: recipientId,
      },
      select: { id: true },
    })
    await db.rfqChaser.upsert({
      where: { recipientId_n: { recipientId, n } },
      create: { rfqId: s.rfqId, recipientId, n, dueAt: at, status: 'sent', outboundId: out.id },
      update: { status: 'sent', dueAt: at, outboundId: out.id },
    })
  }
  await db.company.update({ where: { id: r.supplierId }, data: { phone: '+971 4 000 0000' } })
  await db.supplierRfqRecipient.update({
    where: { id: recipientId },
    data: {
      status: 'no_reply',
      chasersSent: opts.sent,
      lastChasedAt: new Date(now.getTime() + (lastDays[opts.sent - 1] ?? -1) * DAY),
    },
  })
  if (opts.outOfOffice && r.threadId) {
    const domain = r.supplier.domains[0] ?? r.contact!.email!.split('@')[1]!
    const until = new Date(now.getTime() - 8 * DAY)
    await db.mailMessage.create({
      data: {
        mailboxId: s.purchaseMailboxId,
        threadId: r.threadId,
        gmailMessageId: `s14h-${opts.tag}-${index}-ooo`,
        direction: 'inbound',
        origin: 'live',
        classification: 'auto_reply',
        fromAddress: r.contact!.email!,
        fromName: 'Sales Desk',
        toAddresses: ['purchase@example.test'],
        ccAddresses: [],
        subject: 'Automatic reply',
        bodyText: 'Away until the date below.',
        sentAt: new Date(now.getTime() - 10 * DAY),
        outOfOfficeUntil: until,
        labelsApplied: [],
      },
    })
    const standIn = await db.contact.create({
      data: {
        companyId: r.supplierId,
        name: 'Stand In',
        email: `export@${domain}`,
        sourceKind: 'email_signature',
      },
      select: { id: true },
    })
    await db.supplierRfqRecipient.update({
      where: { id: recipientId },
      data: { outOfOfficeUntil: until, proposedCcContactId: standIn.id },
    })
    await db.activityEvent.create({
      data: {
        actorKind: 'assistant',
        kind: 'terms',
        enquiryId: s.enquiryId,
        subjectType: 'supplier_rfq_recipient',
        subjectId: recipientId,
        field: 'replyBy',
        note: 'Reply-by moved from 27 Nov to 28 Nov; chasers wait',
      },
    })
  }
  return { recipientId, supplierId: r.supplierId }
}

/**
 * The client's side of the S14 seed (board 108): the enquiry's contact and the client's enquiry email in the sales
 * mailbox, recorded as the enquiry's intake, so a relay replies in the client's own thread from sales@.
 */
export async function seedClientThread(
  db: typeof OpsDb,
  s: SentRfqSeed,
  tag: string
): Promise<{ threadId: string; contactEmail: string; messageId: string }> {
  const contact = await db.contact.findFirstOrThrow({
    where: { companyId: s.seed.clientId },
    select: { id: true, email: true },
  })
  await db.enquiry.update({ where: { id: s.enquiryId }, data: { contactId: contact.id } })
  const t = await db.mailThread.create({
    data: {
      mailboxId: s.salesMailboxId,
      gmailThreadId: `s14c-${tag}`,
      subject: `RFQ SC/RIG7/${tag} — Rig spares`,
      lastMessageAt: new Date(Date.now() - 9 * DAY),
      enquiryId: s.enquiryId,
    },
    select: { id: true },
  })
  const m = await db.mailMessage.create({
    data: {
      mailboxId: s.salesMailboxId,
      threadId: t.id,
      gmailMessageId: `s14c-${tag}-in`,
      rfcMessageId: `<s14c-${tag}@client.example>`,
      direction: 'inbound',
      origin: 'live',
      classification: 'client_enquiry',
      fromAddress: contact.email!,
      fromName: 'Jordan Example',
      toAddresses: ['sales@example.test'],
      ccAddresses: [],
      subject: `RFQ SC/RIG7/${tag} — Rig spares`,
      bodyText: 'Please quote the attached list.',
      sentAt: new Date(Date.now() - 9 * DAY),
      labelsApplied: [],
    },
    select: { id: true },
  })
  await db.intakeBatch.create({
    data: { source: 'mail', mailMessageId: m.id, status: 'confirmed', enquiryId: s.enquiryId },
  })
  return { threadId: t.id, contactEmail: contact.email!, messageId: m.id }
}
