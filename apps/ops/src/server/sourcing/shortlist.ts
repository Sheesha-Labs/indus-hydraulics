import 'server-only'
import {
  askCurrency,
  EXCLUDED_BLOCKED,
  EXCLUDED_NO_CONTACT,
  tzForCountry,
  type GroupNeed,
  type ScoringSupplierType,
  type ScoringTier,
  type SupplierFacts,
} from '@indus/ops-core'
import { opsDb, type Prisma } from '@indus/ops-db'
import { SafeError } from '../../lib/safe-message'
import { TX_OPTIONS } from '../../lib/tx-options'
import { setActor, writeTracked } from '../assistant/write-tracked'
import { groupRfq } from './refs'

/**
 * Known suppliers for each trade group (S12-T03, action #10). Two reads: the enquiry's groups (trade, brands, part
 * numbers), then every supplier that could fit — a line card on a group's trade or brand, or a past quote of a
 * line in one of those trades — with its profile, verified contacts, line cards, quotes and the last twelve months
 * of RFQs. ops-core scores them; this file only reads and writes.
 *
 * A verified contact is an active, unarchived contact with an address seen on the company's own page, in real
 * mail, entered by a person or imported from history; a directory listing or a website form never qualifies.
 * Required certifications are not filtered here (S12 decision): suppliers' certificates are not yet structured,
 * and the RFQ asks each line's certification explicitly. S15 checks the documents offered.
 */
export const SENDABLE_SOURCES = [
  'verified_on_page',
  'manual',
  'email_signature',
  'email_header',
  'history_import',
] as const

export interface ShortlistGroup {
  groupId: string
  rfqId: string | null
  need: GroupNeed
}

export interface ShortlistInputs {
  groups: ShortlistGroup[]
  candidates: SupplierFacts[]
  /** supplierId → best verified contact id (preferred first). */
  contacts: Record<string, string>
  /** supplierIds already sent anything by Ops (not a first contact). */
  known: string[]
  countries: Record<string, string | null>
  timezones: Record<string, string | null>
}

const DAY = 86_400_000

export async function gatherShortlistInputs(
  enquiryId: string,
  now = new Date()
): Promise<ShortlistInputs> {
  const e = await opsDb.enquiry.findUniqueOrThrow({
    where: { id: enquiryId },
    select: {
      tradeGroups: {
        orderBy: { position: 'asc' },
        select: {
          id: true,
          name: true,
          tradeId: true,
          lines: {
            where: { cancelledAt: null },
            select: { requestedMake: true, part: { select: { partNoNorm: true, brand: true } } },
          },
          rfqs: {
            where: { kind: 'primary', status: { notIn: ['released', 'withdrawn'] } },
            take: 1,
            select: { id: true },
          },
        },
      },
    },
  })
  const tradeIds = e.tradeGroups.map((g) => g.tradeId).filter((t): t is string => !!t)
  const brands = [
    ...new Set(
      e.tradeGroups.flatMap((g) =>
        g.lines
          .flatMap((l) => [l.requestedMake, l.part?.brand])
          .filter((b): b is string => !!b && b.trim().length > 1)
      )
    ),
  ]
  const since = new Date(now.getTime() - 365 * DAY)
  const suppliers = await opsDb.company.findMany({
    where: {
      isSupplier: true,
      mergedIntoId: null,
      OR: [
        {
          lineCards: {
            some: {
              status: 'active',
              OR: [{ tradeId: { in: tradeIds } }, { brand: { in: brands, mode: 'insensitive' } }],
            },
          },
        },
        {
          supplierQuotes: {
            some: { lines: { some: { enquiryLine: { part: { tradeId: { in: tradeIds } } } } } },
          },
        },
      ],
    },
    select: {
      id: true,
      name: true,
      country: true,
      supplierProfile: {
        select: {
          type: true,
          tier: true,
          quotesCurrency: true,
          timezone: true,
          firstContactAt: true,
        },
      },
      contacts: {
        where: {
          archivedAt: null,
          status: 'active',
          email: { not: null },
          sourceKind: { in: [...SENDABLE_SOURCES] },
        },
        orderBy: [{ isPreferred: 'desc' }, { createdAt: 'asc' }],
        select: { id: true },
      },
      lineCards: { where: { status: 'active' }, select: { tradeId: true, brand: true } },
      supplierQuotes: {
        where: { receivedAt: { gte: new Date(now.getTime() - 730 * DAY) } },
        select: {
          receivedAt: true,
          lines: {
            select: {
              enquiryLine: { select: { part: { select: { partNoNorm: true, tradeId: true } } } },
            },
          },
        },
      },
      rfqRecipients: {
        where: { sentAt: { gte: since } },
        select: { sentAt: true, repliedAt: true, status: true, excludedFromStats: true },
      },
    },
  })

  const groups: ShortlistGroup[] = e.tradeGroups.map((g) => ({
    groupId: g.id,
    rfqId: g.rfqs[0]?.id ?? null,
    need: {
      tradeId: g.tradeId,
      tradeName: g.name,
      brands: [
        ...new Set(
          g.lines
            .flatMap((l) => [l.requestedMake, l.part?.brand])
            .filter((b): b is string => !!b && b.trim().length > 1)
        ),
      ],
      partNos: g.lines.map((l) => l.part?.partNoNorm).filter((p): p is string => !!p),
      requiredCerts: [],
      destinationCountry: 'AE',
    },
  }))

  const candidates: SupplierFacts[] = suppliers.map((s) => ({
    supplierId: s.id,
    name: s.name,
    type: (s.supplierProfile?.type ?? 'unknown') as ScoringSupplierType,
    tier: (s.supplierProfile?.tier ?? 'contact_only') as ScoringTier,
    country: s.country,
    quotesCurrency: s.supplierProfile?.quotesCurrency ?? null,
    lineCardMatches: s.lineCards,
    pastQuotes: s.supplierQuotes.flatMap((q) =>
      q.lines.map((l) => ({
        partNoNorm: l.enquiryLine?.part?.partNoNorm ?? null,
        tradeId: l.enquiryLine?.part?.tradeId ?? null,
        quotedAt: q.receivedAt.toISOString(),
      }))
    ),
    recipientsLast12m: s.rfqRecipients
      .filter((r) => r.sentAt)
      .map((r) => ({
        sentAt: r.sentAt!.toISOString(),
        repliedAt: r.repliedAt?.toISOString() ?? null,
        quoted: r.status === 'quoted' || r.status === 'partial_quote',
        excludedFromStats: r.excludedFromStats,
      })),
    hasVerifiedContact: s.contacts.length > 0,
    certifications: [],
  }))

  return {
    groups,
    candidates,
    contacts: Object.fromEntries(
      suppliers.filter((s) => s.contacts[0]).map((s) => [s.id, s.contacts[0]!.id])
    ),
    known: suppliers
      .filter((s) => s.supplierProfile?.firstContactAt || s.rfqRecipients.length)
      .map((s) => s.id),
    countries: Object.fromEntries(suppliers.map((s) => [s.id, s.country])),
    timezones: Object.fromEntries(
      suppliers.map((s) => [s.id, s.supplierProfile?.timezone ?? null])
    ),
  }
}

export interface PickToWrite {
  supplierId: string
  contactId: string | null
  currency: { code: string; reason: string; askPort: boolean }
  firstContact: boolean
  timezone: string | null
}

/** Write the picked suppliers as draft recipients of the group's RFQ (action #10's effect). Skips ones already there. */
export async function writeShortlist(
  tx: Prisma.TransactionClient,
  input: {
    enquiryId: string
    groupId: string
    rfqId: string
    picks: PickToWrite[]
    actionId: string
  }
): Promise<number> {
  let added = 0
  for (const p of input.picks) {
    const exists = await tx.supplierRfqRecipient.findUnique({
      where: { rfqId_supplierId: { rfqId: input.rfqId, supplierId: p.supplierId } },
      select: { id: true },
    })
    if (exists) continue
    await writeTracked(
      tx,
      {
        actor: { kind: 'assistant' },
        actionId: input.actionId,
        enquiryId: input.enquiryId,
        subjectType: 'supplier_rfq',
        subjectId: input.rfqId,
        changes: [{ field: 'recipient', before: null, after: p.supplierId, kind: 'supplier' }],
      },
      async (t) => {
        await t.supplierRfqRecipient.create({
          data: {
            rfqId: input.rfqId,
            supplierId: p.supplierId,
            contactId: p.contactId,
            status: 'draft',
            askCurrency: p.currency.code,
            askPort: p.currency.askPort,
            currencyAskedReason: p.currency.reason,
            supplierTimezone: p.timezone,
            firstContact: p.firstContact,
          },
        })
      }
    )
    added++
  }
  await tx.tradeGroup.update({
    where: { id: input.groupId },
    data: { shortlistActionId: input.actionId },
  })
  return added
}

/** Undo of #10: the draft recipients this action created, while still draft. */
export async function undoShortlist(tx: Prisma.TransactionClient, actionId: string): Promise<void> {
  const groups = await tx.tradeGroup.findMany({
    where: { shortlistActionId: actionId },
    select: { id: true },
  })
  for (const g of groups) {
    const rfq = await groupRfq(tx, g.id)
    if (rfq) await tx.supplierRfqRecipient.deleteMany({ where: { rfqId: rfq.id, status: 'draft' } })
    await tx.tradeGroup.update({ where: { id: g.id }, data: { shortlistActionId: null } })
  }
}

// ── The person's edits (board 134 "+ Add supplier" and "×", board 105) ──────────────────────────────

const OPEN_RECIPIENT = ['draft', 'awaiting_approval'] as const

export async function addRecipient(input: {
  rfqId: string
  supplierId: string
  user: { id: string }
}): Promise<{ recipientId: string }> {
  return opsDb.$transaction(async (tx) => {
    await setActor(tx, { kind: 'user', id: input.user.id })
    const rfq = await tx.supplierRfq.findUnique({
      where: { id: input.rfqId },
      select: { id: true, enquiryId: true, status: true },
    })
    if (!rfq || !['reserved', 'draft', 'awaiting_approval'].includes(rfq.status))
      throw new SafeError('This RFQ can no longer take suppliers.')
    const s = await tx.company.findUnique({
      where: { id: input.supplierId },
      select: {
        id: true,
        country: true,
        supplierProfile: {
          select: { tier: true, quotesCurrency: true, timezone: true, firstContactAt: true },
        },
        contacts: {
          where: {
            archivedAt: null,
            status: 'active',
            email: { not: null },
            sourceKind: { in: [...SENDABLE_SOURCES] },
          },
          orderBy: [{ isPreferred: 'desc' }, { createdAt: 'asc' }],
          take: 1,
          select: { id: true },
        },
        _count: { select: { rfqRecipients: { where: { sentAt: { not: null } } } } },
      },
    })
    if (!s) throw new SafeError('That supplier is no longer here.')
    if (s.supplierProfile?.tier === 'blocked') throw new SafeError(EXCLUDED_BLOCKED)
    if (!s.contacts[0]) throw new SafeError(EXCLUDED_NO_CONTACT)
    const existing = await tx.supplierRfqRecipient.findUnique({
      where: { rfqId_supplierId: { rfqId: rfq.id, supplierId: s.id } },
      select: { id: true, removedAt: true },
    })
    if (existing && !existing.removedAt)
      throw new SafeError('That supplier is already on this RFQ.')
    const currency = askCurrency({
      country: s.country,
      quotesCurrency: s.supplierProfile?.quotesCurrency ?? null,
    })
    const data = {
      contactId: s.contacts[0].id,
      status: 'draft' as const,
      askCurrency: currency.code,
      askPort: currency.askPort,
      currencyAskedReason: currency.reason,
      supplierTimezone: s.supplierProfile?.timezone ?? (s.country ? tzForCountry(s.country) : null),
      firstContact: !s.supplierProfile?.firstContactAt && s._count.rfqRecipients === 0,
      removedAt: null,
    }
    const row = await writeTracked(
      tx,
      {
        actor: { kind: 'user', id: input.user.id },
        enquiryId: rfq.enquiryId,
        subjectType: 'supplier_rfq',
        subjectId: rfq.id,
        changes: [{ field: 'recipient', before: null, after: s.id, kind: 'supplier' }],
      },
      (t) =>
        existing
          ? t.supplierRfqRecipient.update({
              where: { id: existing.id },
              data,
              select: { id: true },
            })
          : t.supplierRfqRecipient.create({
              data: { ...data, rfqId: rfq.id, supplierId: s.id },
              select: { id: true },
            })
    )
    return { recipientId: row.id }
  }, TX_OPTIONS)
}

export async function removeRecipient(input: {
  recipientId: string
  user: { id: string }
}): Promise<void> {
  await opsDb.$transaction(async (tx) => {
    await setActor(tx, { kind: 'user', id: input.user.id })
    const r = await tx.supplierRfqRecipient.findUnique({
      where: { id: input.recipientId },
      select: {
        id: true,
        status: true,
        supplierId: true,
        rfqId: true,
        rfq: { select: { enquiryId: true } },
      },
    })
    if (!r) throw new SafeError('That supplier is no longer on this RFQ.')
    if (!(OPEN_RECIPIENT as readonly string[]).includes(r.status))
      throw new SafeError(
        'This RFQ is already scheduled or sent to that supplier; undo or withdraw it instead.'
      )
    await writeTracked(
      tx,
      {
        actor: { kind: 'user', id: input.user.id },
        enquiryId: r.rfq.enquiryId,
        subjectType: 'supplier_rfq',
        subjectId: r.rfqId,
        changes: [{ field: 'recipient', before: r.supplierId, after: null, kind: 'supplier' }],
      },
      async (t) => {
        await t.supplierRfqRecipient.update({
          where: { id: r.id },
          data: { removedAt: new Date() },
        })
        // A draft email to that supplier is dropped with it.
        await t.outboundEmail.updateMany({
          where: {
            subjectType: 'supplier_rfq_recipient',
            subjectId: r.id,
            status: { in: ['draft', 'awaiting_approval'] },
          },
          data: { status: 'cancelled', failureReason: 'Supplier removed from the RFQ' },
        })
      }
    )
  }, TX_OPTIONS)
}
