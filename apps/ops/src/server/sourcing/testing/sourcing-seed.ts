import { buildRfqEmail, internalLineRef } from '@indus/ops-core'
import type { $Enums, opsDb as OpsDb, Prisma } from '@indus/ops-db'

/**
 * S12 e2e and parity data (boards 134–137, 63, 105): an enquiry in sourcing with eleven lines across five trades,
 * each line linked to a part of its trade, and known suppliers with verified contacts and line cards. Neutral
 * names only (CLAUDE.md §12): "Example …", "Sample …". Every name carries the tag so runs never collide.
 */
export const S12_TRADES = [
  'Bearings',
  'Limit switches',
  'ESP penetrators',
  'Tong spares · proprietary',
  'Shale-shaker screens',
] as const

const LINES: ReadonlyArray<{
  no: number
  trade: number
  part: string
  description: string
  qty: number
}> = [
  { no: 1, trade: 0, part: '6316-C3', description: '6316-C3 deep groove ball', qty: 40 },
  { no: 2, trade: 0, part: '22220-E1-K', description: '22220-E1-K spherical roller', qty: 12 },
  { no: 3, trade: 0, part: '32222', description: '32222 taper roller', qty: 24 },
  { no: 4, trade: 1, part: 'XCKJ110541', description: 'Limit switch XCKJ110541', qty: 6 },
  { no: 5, trade: 1, part: 'ZCKD21', description: 'Roller lever ZCKD21', qty: 6 },
  { no: 6, trade: 2, part: 'WHP-5K-4AWG', description: 'WHP-5K-4AWG penetrator set', qty: 4 },
  { no: 7, trade: 2, part: 'PT-5KV-4', description: 'Lower pigtail 5 kV #4', qty: 4 },
  { no: 8, trade: 3, part: 'JD-1358', description: 'Jaw die set 13-5/8″ tong', qty: 2 },
  { no: 9, trade: 3, part: 'BSK-01', description: 'Backup spring kit', qty: 2 },
  { no: 10, trade: 4, part: 'API140-4P', description: 'API 140 screen, 4-panel set', qty: 6 },
  { no: 11, trade: 0, part: 'SNL520', description: 'SNL 520 housing', qty: 8 },
]

const SUPPLIERS: ReadonlyArray<{
  name: string
  trade: number
  country: string
  type: 'distributor' | 'manufacturer' | 'stockist'
  tier: 'approved' | 'trial' | 'contact_only'
  brand?: string
}> = [
  {
    name: 'Example Bearing Co',
    trade: 0,
    country: 'AE',
    type: 'distributor',
    tier: 'approved',
    brand: 'SKF',
  },
  { name: 'Sample Seiki Co.', trade: 0, country: 'JP', type: 'manufacturer', tier: 'approved' },
  {
    name: 'Example Hengtai Bearing Co.',
    trade: 0,
    country: 'CN',
    type: 'manufacturer',
    tier: 'trial',
  },
  { name: 'Sample Electricals LLC', trade: 1, country: 'AE', type: 'stockist', tier: 'approved' },
  {
    name: 'Example Automation Spares',
    trade: 1,
    country: 'AE',
    type: 'distributor',
    tier: 'approved',
  },
  {
    name: 'Sample Downhole Supplies FZE',
    trade: 2,
    country: 'AE',
    type: 'distributor',
    tier: 'approved',
  },
  { name: 'Example Rig Supply Co.', trade: 2, country: 'SA', type: 'stockist', tier: 'trial' },
  { name: 'Sample Screen Co.', trade: 4, country: 'CN', type: 'manufacturer', tier: 'approved' },
]

export interface SourcingSeed {
  enquiryId: string
  ref: string
  clientId: string
  tradeIds: string[]
  lineIds: string[]
  supplierIds: string[]
}

const slug = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')

export async function seedSourcing(
  db: typeof OpsDb,
  opts: {
    tag: string
    ref: string
    stage?: 'sourcing' | 'qualifying'
    suppliers?: boolean
    /** S13: trades of this seed only, so other runs' suppliers on the shared trade names never cover its groups. */
    isolateTrades?: boolean
  }
): Promise<SourcingSeed> {
  const tradeIds: string[] = []
  for (const [i, base] of S12_TRADES.entries()) {
    const name = opts.isolateTrades ? `${base} ${opts.tag}` : base
    const t = await db.trade.upsert({
      where: { name },
      update: { archivedAt: null },
      create: { name, slug: `s12-${slug(name)}`, position: 900 + i },
      select: { id: true },
    })
    tradeIds.push(t.id)
  }
  const client = await db.company.create({
    data: {
      name: `Sample Client LLC ${opts.tag}`,
      isClient: true,
      country: 'AE',
      domains: [`client-${opts.tag}.example`],
      contacts: {
        create: {
          name: 'Jordan Example',
          email: `buyer@client-${opts.tag}.example`,
          sourceKind: 'manual',
        },
      },
    },
    select: { id: true },
  })
  const parts: string[] = []
  for (const l of LINES) {
    const p = await db.part.create({
      data: {
        partNo: l.part,
        partNoNorm: `${l.part.toUpperCase().replace(/[^A-Z0-9]/g, '')}${opts.tag.toUpperCase()}`,
        brand: `S12 ${opts.tag}`,
        description: l.description,
        tradeId: tradeIds[l.trade]!,
      },
      select: { id: true },
    })
    parts.push(p.id)
  }
  const e = await db.enquiry.create({
    data: {
      ref: opts.ref,
      title: 'Rig spares — penetrators, tong parts, switches & screens',
      clientId: client.id,
      clientRef: `SC/RIG7/${opts.tag}`,
      receivedVia: 'email',
      receivedAt: new Date(Date.now() - 2 * 86_400_000),
      deadline: new Date(Date.now() + 8 * 86_400_000),
      deliveryPoint: 'Dubai, UAE',
      stage: opts.stage ?? 'sourcing',
      lines: {
        create: LINES.map((l, i) => ({
          no: l.no,
          description: l.description,
          qty: l.qty,
          partId: parts[i]!,
          status: 'open' as const,
        })),
      },
    },
    select: { id: true, lines: { orderBy: { no: 'asc' }, select: { id: true } } },
  })
  const supplierIds: string[] = []
  if (opts.suppliers !== false)
    for (const s of SUPPLIERS) {
      const c = await db.company.create({
        data: {
          name: `${s.name} ${opts.tag}`,
          isSupplier: true,
          country: s.country,
          domains: [`${slug(s.name)}-${opts.tag}.example`],
          supplierProfile: { create: { type: s.type, tier: s.tier } },
          contacts: {
            create: {
              name: 'Sales Desk',
              email: `sales@${slug(s.name)}-${opts.tag}.example`,
              sourceKind: 'verified_on_page',
              verifiedAt: new Date(),
            },
          },
          lineCards: {
            create: { tradeId: tradeIds[s.trade]!, brand: s.brand ?? null, verifiedAt: new Date() },
          },
        },
        select: { id: true },
      })
      supplierIds.push(c.id)
    }
  return {
    enquiryId: e.id,
    ref: opts.ref,
    clientId: client.id,
    tradeIds,
    lineIds: e.lines.map((l) => l.id),
    supplierIds,
  }
}

/** The month scope of IH-RFQ refs in Dubai ("2611"). */
export function rfqScopeNow(now = new Date()): string {
  const d = new Date(now.getTime() + 4 * 3_600_000)
  return `${String(d.getUTCFullYear()).slice(2)}${String(d.getUTCMonth() + 1).padStart(2, '0')}`
}

/** Seed the IH-RFQ series locally when it is not set up (tests only; production is the Owner's step). */
export async function ensureRfqSeries(db: typeof OpsDb): Promise<void> {
  const seq = await db.numberSequence.findUnique({
    where: { key: 'supplier_rfq' },
    select: { seededAt: true },
  })
  if (seq?.seededAt) return
  const owner = await db.user.findFirstOrThrow({
    where: { role: 'owner', status: 'active' },
    select: { id: true },
  })
  await db.$executeRaw`SELECT ops.seed_number_sequence('supplier_rfq', 1::bigint, '{"source":"test"}'::jsonb, ${rfqScopeNow()}, ${owner.id}::uuid)`
}

/** Group the seed's lines by trade with one reserved ref each, as action #9 would (board 134). */
export async function seedGroups(
  db: typeof OpsDb,
  seed: SourcingSeed
): Promise<Array<{ id: string; name: string; ref: string; rfqId: string }>> {
  await ensureRfqSeries(db)
  const lines = await db.enquiryLine.findMany({
    where: { enquiryId: seed.enquiryId },
    orderBy: { no: 'asc' },
    select: { id: true, part: { select: { tradeId: true } } },
  })
  const out: Array<{ id: string; name: string; ref: string; rfqId: string }> = []
  for (const [i, name] of S12_TRADES.entries()) {
    const ids = lines.filter((l) => l.part?.tradeId === seed.tradeIds[i]).map((l) => l.id)
    if (!ids.length) continue
    const g = await db.tradeGroup.create({
      data: { enquiryId: seed.enquiryId, name, tradeId: seed.tradeIds[i]!, position: i },
      select: { id: true },
    })
    await db.enquiryLine.updateMany({ where: { id: { in: ids } }, data: { tradeGroupId: g.id } })
    const rfqId = crypto.randomUUID()
    const ref = await db.$transaction(async (tx) => {
      const [row] = await tx.$queryRaw<Array<{ formatted: string }>>`
        SELECT formatted FROM ops.allocate_number('supplier_rfq', ${rfqScopeNow()}, 'supplier_rfq'::ops."RecordType", ${rfqId}::uuid)`
      await tx.supplierRfq.deleteMany({ where: { ref: row!.formatted, status: 'released' } })
      await tx.supplierRfq.create({
        data: {
          id: rfqId,
          ref: row!.formatted,
          enquiryId: seed.enquiryId,
          tradeGroupId: g.id,
          status: 'reserved',
        },
      })
      return row!.formatted
    })
    out.push({ id: g.id, name, ref, rfqId })
  }
  return out
}

/**
 * Draft RFQ emails for one group, as ops.rfq.draft would leave them (boards 135, 136, 63, 105 e2e and parity):
 * recipients for the given suppliers, the lines as sent, one draft outbound row each from the supplier mailbox with
 * Cc to the client mailbox, and a passing identifier-check run stored for each draft's exact content hash.
 */
export async function seedDrafts(
  db: typeof OpsDb,
  opts: {
    rfqId: string
    supplierIds: string[]
    purchaseMailboxId: string
    salesAddress: string
    contentHash: (c: {
      subject: string
      bodyText: string | null
      bodyHtml: string | null
      to: string[]
      cc: string[]
      attachments: { fileName: string; sha256: string }[]
    }) => string
  }
): Promise<Array<{ recipientId: string; outboundId: string; supplierId: string }>> {
  const rfq = await db.supplierRfq.findUniqueOrThrow({
    where: { id: opts.rfqId },
    select: {
      id: true,
      ref: true,
      enquiryId: true,
      enquiry: { select: { ref: true } },
      tradeGroup: {
        select: {
          name: true,
          lines: {
            orderBy: { no: 'asc' },
            select: {
              id: true,
              no: true,
              description: true,
              qty: true,
              uom: true,
              part: { select: { partNo: true } },
            },
          },
        },
      },
    },
  })
  const lines = rfq.tradeGroup!.lines.map((l, i) => ({
    position: i + 1,
    internalRef: internalLineRef(rfq.enquiry.ref, l.no),
    partNo: l.part?.partNo ?? null,
    description: l.description,
    qty: String(Number(l.qty.toString())),
    uom: l.uom,
    make: 'Any approved',
  }))
  for (const [i, l] of rfq.tradeGroup!.lines.entries())
    await db.supplierRfqLine.upsert({
      where: { rfqId_lineId: { rfqId: rfq.id, lineId: l.id } },
      update: {},
      create: {
        rfqId: rfq.id,
        lineId: l.id,
        position: i + 1,
        qtyAsked: l.qty,
        sentDescription: l.description,
      },
    })
  const templates = await db.emailTemplate.findMany({
    where: {
      key: {
        in: [
          'supplier_rfq',
          'supplier_rfq_single_line',
          'supplier_rfq_zh_line',
          'supplier_rfq_generic_opener',
        ],
      },
    },
    select: { key: true, subjectTemplate: true, bodyTemplate: true },
  })
  const t = (k: string) => templates.find((x) => x.key === k)!
  const out: Array<{ recipientId: string; outboundId: string; supplierId: string }> = []
  for (const supplierId of opts.supplierIds) {
    const s = await db.company.findUniqueOrThrow({
      where: { id: supplierId },
      select: { country: true, contacts: { take: 1, select: { id: true, email: true } } },
    })
    const currency = s.country === 'AE' ? 'AED' : 'USD'
    const r = await db.supplierRfqRecipient.upsert({
      where: { rfqId_supplierId: { rfqId: rfq.id, supplierId } },
      update: {},
      create: {
        rfqId: rfq.id,
        supplierId,
        contactId: s.contacts[0]?.id ?? null,
        status: 'draft',
        askCurrency: currency,
        askPort: s.country !== 'AE',
        currencyAskedReason:
          s.country === 'AE' ? 'UAE supplier: AED, no port' : 'USD with the port of loading',
        firstContact: true,
        openerGeneric: true,
        openerSentence: t('supplier_rfq_generic_opener').bodyTemplate,
        replyBy: new Date(Date.now() + 4 * 86_400_000),
      },
      select: { id: true },
    })
    const email = buildRfqEmail({
      templates: {
        subject: t('supplier_rfq').subjectTemplate,
        subjectSingleLine: t('supplier_rfq_single_line').subjectTemplate,
        cover: t('supplier_rfq').bodyTemplate,
        zhLine: t('supplier_rfq_zh_line').bodyTemplate,
      },
      rfqRef: rfq.ref,
      groupName: rfq.tradeGroup!.name,
      round: 1,
      replyBy: 'in 3 working days',
      currency,
      askPort: s.country !== 'AE',
      validityDays: 45,
      askAlternativeMake: false,
      showTargetPrice: false,
      language: 'en',
      salutation: 'Dear Sales Desk,',
      opener: t('supplier_rfq_generic_opener').bodyTemplate,
      lines,
    })
    const to = [s.contacts[0]!.email!]
    const cc = [opts.salesAddress]
    const hash = opts.contentHash({
      subject: email.subject,
      bodyText: email.bodyText,
      bodyHtml: email.bodyHtml,
      to,
      cc,
      attachments: [],
    })
    const run = await db.identifierCheckRun.upsert({
      where: {
        inputSha256_checkVersion_direction: {
          inputSha256: hash,
          checkVersion: 'identity-det@1+identifier_check@1',
          direction: 'to_supplier',
        },
      },
      update: {},
      create: {
        direction: 'to_supplier',
        subjectType: 'supplier_rfq_recipient',
        subjectId: r.id,
        enquiryId: rfq.enquiryId,
        inputSha256: hash,
        checkVersion: 'identity-det@1+identifier_check@1',
        modelVerdict: 'clear',
        passed: true,
      },
      select: { id: true },
    })
    const row = await db.outboundEmail.create({
      data: {
        channel: 'gmail',
        kind: 'supplier_rfq',
        mailboxId: opts.purchaseMailboxId,
        status: 'draft',
        toAddresses: to,
        ccAddresses: cc,
        subject: email.subject,
        bodyText: email.bodyText,
        bodyHtml: email.bodyHtml,
        idempotencyKey: `rfqdraft:${rfq.id}:${r.id}:seed${Date.now()}`,
        enquiryId: rfq.enquiryId,
        companyId: supplierId,
        subjectType: 'supplier_rfq_recipient',
        subjectId: r.id,
        identifierCheck: {
          runId: run.id,
          inputSha256: hash,
          passed: true,
          at: new Date().toISOString(),
        },
      },
      select: { id: true },
    })
    await db.supplierRfqRecipient.update({ where: { id: r.id }, data: { outboundId: row.id } })
    out.push({ recipientId: r.id, outboundId: row.id, supplierId })
  }
  await db.supplierRfq.update({ where: { id: rfq.id }, data: { status: 'draft' } })
  return out
}

/** The Send supplier RFQs card for one RFQ, as the action would propose it (boards 136, 105 e2e and parity). */
export async function seedSendCard(
  db: typeof OpsDb,
  opts: { rfqId: string; tag: string }
): Promise<{ actionId: string; ref: string }> {
  const rfq = await db.supplierRfq.findUniqueOrThrow({
    where: { id: opts.rfqId },
    select: {
      id: true,
      ref: true,
      replyBy: true,
      enquiry: { select: { id: true, ref: true } },
      tradeGroup: { select: { name: true } },
      _count: { select: { lines: true } },
      recipients: {
        where: { removedAt: null },
        orderBy: { createdAt: 'asc' },
        select: {
          id: true,
          outboundId: true,
          askCurrency: true,
          firstContact: true,
          supplier: { select: { id: true, name: true, country: true } },
        },
      },
    },
  })
  const LABEL: Record<string, { place: string; label: string }> = {
    AE: { place: 'Dubai', label: 'Now · 10:05 Dubai' },
    JP: { place: 'Tokyo', label: 'Mon 09:00 Tokyo = 04:00 Dubai' },
    CN: { place: 'Shanghai', label: 'Mon 09:00 Shanghai = 05:00 Dubai' },
    SA: { place: 'Riyadh', label: 'Sun 09:00 Riyadh = 10:00 Dubai' },
  }
  const rows = rfq.recipients.map((r) => {
    const l = LABEL[r.supplier.country ?? 'AE'] ?? LABEL.AE!
    return {
      recipientId: r.id,
      outboundId: r.outboundId,
      supplierId: r.supplier.id,
      supplier: r.supplier.name,
      place: l.place,
      from: 'purchase@',
      cc: 'sales@',
      currency: r.askCurrency,
      sendAt: new Date().toISOString(),
      sendLabel: l.label,
      firstContact: r.firstContact,
      passed: true,
      reason: null,
    }
  })
  const plan = {
    rfqId: rfq.id,
    rfqRef: rfq.ref,
    enquiryId: rfq.enquiry.id,
    enquiryRef: rfq.enquiry.ref,
    groupName: rfq.tradeGroup?.name ?? 'RFQ',
    lineCount: rfq._count.lines,
    rows,
    replyBy: rfq.replyBy?.toISOString().slice(0, 10) ?? null,
    cap: 80,
    capLeft: 74,
    mailbox: 'purchase@',
    undoMinutes: 5,
    allPassed: true,
    firstContacts: rows.filter((r) => r.firstContact).map((r) => r.supplier),
  }
  const k = rows.length
  const a = await db.assistantAction.create({
    data: {
      ref: `A-S12C-${opts.tag}-${Date.now()}`,
      actionKey: 'send_supplier_rfqs',
      levelAtTime: 'draft_and_ask',
      guardrails: [],
      subjectType: 'supplier_rfq',
      subjectId: rfq.id,
      enquiryId: rfq.enquiry.id,
      headline: `Send ${rfq.ref} (${plan.groupName.toLowerCase()}, ${plan.lineCount} lines) to ${k} suppliers.`,
      reasons: [
        { text: `${plan.groupName}: ${plan.lineCount} lines under one ref for every supplier` },
      ],
      preview: { type: 'send_supplier_rfqs', plan },
      checks: [
        { label: `Identifier check clear on all ${k}`, status: 'pass' },
        { label: `Reply-by set on all ${k}`, status: 'pass' },
        { label: 'purchase@ has 74 of 80 sends left today', status: 'pass' },
      ],
      confidence: 'sure',
      onApproveText:
        'undo bar for 5 minutes, then the UAE supplier sends; the others are Scheduled and appear in the tracker. Each message is filed under Indus/RFQ in Gmail.',
      state: 'proposed',
      surface: 'review',
      output: plan,
      inputs: {
        request: {
          actionKey: 'send_supplier_rfqs',
          subjectType: 'supplier_rfq',
          subjectId: rfq.id,
          enquiryId: rfq.enquiry.id,
          trigger: 'test',
          origin: 'live',
          sourceVersion: opts.tag,
        },
      },
    },
    select: { id: true, ref: true },
  })
  await db.supplierRfq.update({ where: { id: rfq.id }, data: { status: 'awaiting_approval' } })
  await db.supplierRfqRecipient.updateMany({
    where: { rfqId: rfq.id, status: 'draft' },
    data: { status: 'awaiting_approval' },
  })
  return { actionId: a.id, ref: a.ref }
}

/**
 * Board 137 (S12-T07): every recipient status on the seed's RFQs, as the tracker shows them after a week of
 * sending: quoted, auto-reply with its date, a question, a partial quote, no reply after two chasers, sent,
 * bounced, scheduled, regretted, a group still waiting for research (Tong spares) and a withdrawn, blocked
 * supplier. Statuses are written straight (a fixture); the machine is tested in ops-core.
 */
export async function seedTracker(
  db: typeof OpsDb,
  seed: SourcingSeed,
  groups: Array<{ name: string; rfqId: string }>,
  opts: { tag: string; purchaseMailboxId: string }
): Promise<{ threadIds: Record<string, string>; recipientIds: Record<string, string> }> {
  const day = 86_400_000
  const now = Date.now()
  const at = (d: number) => new Date(now + d * day)
  const date = (d: number) => new Date(new Date(now + d * day).toISOString().slice(0, 10))
  const rfqOf = (name: string) => groups.find((g) => g.name === name)!.rfqId
  const extra = async (name: string, tier: 'approved' | 'blocked', trade: number) =>
    (
      await db.company.create({
        data: {
          name: `${name} ${opts.tag}`,
          isSupplier: true,
          country: 'AE',
          domains: [`${slug(name)}-${opts.tag}.example`],
          supplierProfile: { create: { type: 'distributor', tier } },
          lineCards: { create: { tradeId: seed.tradeIds[trade]!, verifiedAt: new Date() } },
        },
        select: { id: true },
      })
    ).id
  const penetrators = await extra('Example Penetrator Systems', 'approved', 2)
  const valves = await extra('Example Valve Supply Ltd', 'blocked', 4)
  const threadIds: Record<string, string> = {}
  const recipientIds: Record<string, string> = {}
  const thread = async (
    key: string,
    inbound?: { fromName?: string; summary?: string; ooo?: Date }
  ) => {
    const t = await db.mailThread.create({
      data: {
        mailboxId: opts.purchaseMailboxId,
        gmailThreadId: `s12-${opts.tag}-${key}`,
        subject: `RFQ ${key}`,
        lastMessageAt: at(-1),
        enquiryId: seed.enquiryId,
      },
      select: { id: true },
    })
    threadIds[key] = t.id
    let messageId: string | null = null
    if (inbound)
      messageId = (
        await db.mailMessage.create({
          data: {
            mailboxId: opts.purchaseMailboxId,
            threadId: t.id,
            gmailMessageId: `s12-${opts.tag}-${key}-in`,
            direction: 'inbound',
            origin: 'live',
            fromAddress: `sales@${key}-${opts.tag}.example`,
            fromName: inbound.fromName ?? null,
            toAddresses: ['purchase@example.test'],
            subject: `Re: RFQ ${key}`,
            summaryEn: inbound.summary ?? null,
            outOfOfficeUntil: inbound.ooo ?? null,
            sentAt: at(-1),
            receivedAt: at(-1),
          },
          select: { id: true },
        })
      ).id
    return { threadId: t.id, messageId }
  }
  type Row = {
    key: string
    rfq: string
    supplierId: string
    status: $Enums.RecipientStatus
    linesQuoted?: number
    replyBy?: number
    extra?: Partial<Prisma.SupplierRfqRecipientUncheckedCreateInput>
    inbound?: { fromName?: string; summary?: string; ooo?: Date }
  }
  const [bearing, seiki, hengtai, electricals, automation, downhole, rig, screen] = seed.supplierIds
  const rows: Row[] = [
    {
      key: 'quoted',
      rfq: 'Bearings',
      supplierId: bearing!,
      status: 'quoted',
      linesQuoted: 4,
      replyBy: 2,
      inbound: { summary: 'Quotation attached' },
    },
    {
      key: 'ooo',
      rfq: 'Bearings',
      supplierId: seiki!,
      status: 'auto_reply',
      replyBy: 3,
      extra: { outOfOfficeUntil: date(-7) },
      inbound: { fromName: 'Sales Desk' },
    },
    {
      key: 'question',
      rfq: 'Bearings',
      supplierId: hengtai!,
      status: 'replied_question',
      replyBy: 2,
      inbound: { summary: 'Asks for a brand preference' },
    },
    {
      key: 'partial',
      rfq: 'Limit switches',
      supplierId: electricals!,
      status: 'partial_quote',
      linesQuoted: 1,
      replyBy: 1,
    },
    {
      key: 'noreply',
      rfq: 'Limit switches',
      supplierId: automation!,
      status: 'no_reply',
      replyBy: 1,
      extra: { chasersSent: 2, lastChasedAt: at(-1) },
    },
    {
      key: 'sent',
      rfq: 'ESP penetrators',
      supplierId: downhole!,
      status: 'sent',
      replyBy: 3,
      extra: { sentAt: at(-2) },
    },
    {
      key: 'bounced',
      rfq: 'ESP penetrators',
      supplierId: rig!,
      status: 'bounced',
      extra: { bounceReason: 'rfq@ mailbox full' },
    },
    {
      key: 'scheduled',
      rfq: 'ESP penetrators',
      supplierId: penetrators,
      status: 'scheduled',
      replyBy: 3,
      extra: { localSendLabel: 'Mon 09:00 IST = 07:30 Dubai', sendAt: at(1) },
    },
    {
      key: 'regretted',
      rfq: 'Shale-shaker screens',
      supplierId: screen!,
      status: 'regretted',
      replyBy: 3,
      inbound: { summary: 'API 140 discontinued' },
    },
    {
      key: 'withdrawn',
      rfq: 'Shale-shaker screens',
      supplierId: valves,
      status: 'withdrawn',
      extra: { withdrawnAt: at(-1), excludedFromStats: true },
    },
  ]
  for (const r of rows) {
    const sentish = !['scheduled', 'withdrawn'].includes(r.status)
    const t = sentish ? await thread(r.key, r.inbound) : null
    const rec = await db.supplierRfqRecipient.create({
      data: {
        rfqId: rfqOf(r.rfq),
        supplierId: r.supplierId,
        status: r.status,
        linesQuoted: r.linesQuoted ?? 0,
        replyBy: r.replyBy === undefined ? null : date(r.replyBy),
        threadId: t?.threadId ?? null,
        sentAt: sentish ? at(-3) : null,
        ...r.extra,
      },
      select: { id: true },
    })
    recipientIds[r.key] = rec.id
    if (r.status === 'quoted' || r.status === 'partial_quote')
      await db.supplierQuote.create({
        data: {
          enquiryId: seed.enquiryId,
          rfqId: rfqOf(r.rfq),
          recipientId: rec.id,
          supplierId: r.supplierId,
          supplierRef: r.status === 'quoted' ? `Q-${opts.tag}` : null,
          quoteDate: at(-1),
          receivedAt: at(-1),
          summaryEn: r.status === 'partial_quote' ? 'ZCKD21 not in stock' : null,
          status: 'confirmed',
        },
      })
    if (r.status === 'replied_question' && t?.messageId)
      await db.supplierQuestion.create({
        data: {
          recipientId: rec.id,
          sourceMessageId: t.messageId,
          question: 'Need brand preference?',
          status: 'received',
        },
      })
  }
  await db.supplierRfq.updateMany({
    where: {
      id: { in: groups.filter((g) => g.name !== 'Tong spares · proprietary').map((g) => g.rfqId) },
    },
    data: { status: 'sent' },
  })
  await db.supplierRfq.update({
    where: { id: rfqOf('Tong spares · proprietary') },
    data: { replyBy: date(4) },
  })
  return { threadIds, recipientIds }
}
