import 'server-only'
import { askCurrency, registrableDomain, tzForCountry, type FoundContact } from '@indus/ops-core'
import type { $Enums, Prisma } from '@indus/ops-db'
import { SafeError } from '../../lib/safe-message'
import { writeTracked } from '../assistant/write-tracked'

/**
 * A research candidate becomes a Contact-only supplier (S13-T05, boards 124 and 126). One transaction:
 *
 *  - a Company (supplier, source research, website, country, city) with a SupplierProfile (tier contact_only, the
 *    model's type guess until a person confirms it, the run that found it and its priority then) — or, when the
 *    candidate duplicates a directory company, that company;
 *  - Contact rows ONLY for contacts verified on the supplier's own page (sourceKind verified_on_page, the page and
 *    when Ops fetched it). Directory-only values are written to the company's notes, never as a sendable contact;
 *  - a line card on the group's trade (unverified, learned: grows as they quote).
 *
 * No guessed or unverified contact ever becomes sendable.
 */
type Tx = Prisma.TransactionClient

export interface CreatedSupplier {
  companyId: string
  created: boolean
  /** The best verified email contact (for the RFQ), or null. */
  emailContactId: string | null
  country: string | null
}

function directoryNote(
  contacts: readonly FoundContact[],
  flags: readonly { kind: string; evidenceUrl: string }[],
  at: Date
): string | null {
  const rows = contacts.filter((c) => c.verification === 'directory_only')
  const parts: string[] = []
  if (rows.length)
    parts.push(
      `Directory only (research ${at.toISOString().slice(0, 10)}), never used for sending:`,
      ...rows.map((c) => `- ${c.kind} ${c.value}${c.sourceUrl ? ` (${c.sourceUrl})` : ''}`)
    )
  // Board 127 "Add one anyway": each risk flag stays on the supplier record.
  if (flags.length)
    parts.push(
      'Risk flags when found:',
      ...flags.map((f) => `- ${f.kind.replace(/_/g, ' ')} (${f.evidenceUrl})`)
    )
  return parts.length ? parts.join('\n') : null
}

export async function createSupplierFromCandidate(
  tx: Tx,
  candidateId: string,
  user: { id: string },
  now = new Date()
): Promise<CreatedSupplier> {
  const c = await tx.researchCandidate.findUniqueOrThrow({
    where: { id: candidateId },
    select: {
      id: true,
      runId: true,
      name: true,
      country: true,
      city: true,
      typeGuess: true,
      priority: true,
      status: true,
      riskFlags: true,
      contacts: true,
      facts: true,
      companyId: true,
      dedupeCompanyId: true,
      tradeGroup: { select: { tradeId: true } },
      run: { select: { enquiryId: true } },
    },
  })
  if (c.status === 'rejected' || c.status === 'not_suitable')
    throw new SafeError('This candidate was set aside; it cannot be added.')
  const contacts = (c.contacts ?? []) as unknown as FoundContact[]
  const website = ((c.facts ?? {}) as { website?: string | null }).website ?? null
  const domain = website ? registrableDomain(website) : null
  const actor = { kind: 'user' as const, id: user.id }

  let companyId = c.companyId ?? c.dedupeCompanyId ?? null
  let created = false
  if (!companyId) {
    const note = directoryNote(
      contacts,
      ((c.riskFlags ?? []) as Array<{ kind: string; evidenceUrl: string }>).filter(
        (f) => f.evidenceUrl
      ),
      now
    )
    const company = await tx.company.create({
      data: {
        name: c.name,
        isSupplier: true,
        source: 'research',
        website,
        primaryDomain: domain,
        domains: domain ? [domain] : [],
        country: c.country,
        city: c.city,
        notes: note,
        supplierProfile: {
          create: {
            tier: 'contact_only',
            type: (c.typeGuess ?? 'unknown') as $Enums.SupplierType,
            foundByRunId: c.runId,
            foundPriority: c.priority,
          },
        },
      },
      select: { id: true },
    })
    companyId = company.id
    created = true
    await writeTracked(
      tx,
      {
        actor,
        enquiryId: c.run.enquiryId,
        subjectType: 'company',
        subjectId: companyId,
        changes: [
          {
            field: 'supplier',
            before: null,
            after: `${c.name} · contact-only (research)`,
            kind: 'supplier',
          },
        ],
      },
      async () => undefined
    )
  }

  // Only contacts verified on the supplier's own page become Contact rows.
  let emailContactId: string | null = null
  for (const k of contacts) {
    if (k.verification !== 'on_page' || (k.kind !== 'email' && k.kind !== 'phone')) continue
    const exists = await tx.contact.findFirst({
      where:
        k.kind === 'email'
          ? { companyId, email: { equals: k.value, mode: 'insensitive' }, archivedAt: null }
          : { companyId, phone: k.value, archivedAt: null },
      select: { id: true },
    })
    const id =
      exists?.id ??
      (
        await tx.contact.create({
          data: {
            companyId,
            ...(k.kind === 'email' ? { email: k.value } : { phone: k.value }),
            sourceKind: 'verified_on_page',
            sourceUrl: k.sourceUrl,
            verifiedAt: k.fetchedAt ? new Date(k.fetchedAt) : now,
            role: k.label ?? null,
          },
          select: { id: true },
        })
      ).id
    if (k.kind === 'email' && !emailContactId) emailContactId = id
  }

  if (c.tradeGroup?.tradeId) {
    const card = await tx.supplierLineCard.findFirst({
      where: { supplierId: companyId, tradeId: c.tradeGroup.tradeId },
      select: { id: true },
    })
    if (!card)
      await tx.supplierLineCard.create({
        data: {
          supplierId: companyId,
          tradeId: c.tradeGroup.tradeId,
          learned: true,
          evidenceUrl: website,
        },
      })
  }

  await tx.researchCandidate.update({
    where: { id: c.id },
    data: { companyId, status: 'added', decidedById: user.id },
  })
  return { companyId, created, emailContactId, country: c.country }
}

/**
 * Add a candidate to its group's RFQ as a draft recipient (board 124 "Add to this RFQ"): the supplier first, then a
 * recipient marked first contact with its best verified email. Refused when there is none. The RFQ's send card
 * (S12) always asks for a first contact, whatever the level.
 */
export async function addCandidateToRfq(
  tx: Tx,
  candidateId: string,
  user: { id: string },
  now = new Date()
): Promise<{ companyId: string; rfqId: string; recipientId: string }> {
  const c = await tx.researchCandidate.findUniqueOrThrow({
    where: { id: candidateId },
    select: {
      tradeGroupId: true,
      run: { select: { enquiryId: true } },
      tradeGroup: {
        select: {
          rfqs: {
            where: { kind: 'primary', status: { in: ['reserved', 'draft', 'awaiting_approval'] } },
            take: 1,
            select: { id: true, ref: true },
          },
        },
      },
    },
  })
  const rfq = c.tradeGroup?.rfqs[0]
  if (!rfq) throw new SafeError('This group has no RFQ open for drafting.')
  const s = await createSupplierFromCandidate(tx, candidateId, user, now)
  if (!s.emailContactId)
    throw new SafeError('No verified contact. Use the website form text instead.')
  const existing = await tx.supplierRfqRecipient.findUnique({
    where: { rfqId_supplierId: { rfqId: rfq.id, supplierId: s.companyId } },
    select: { id: true, removedAt: true },
  })
  const sentBefore = await tx.supplierRfqRecipient.count({
    where: {
      supplierId: s.companyId,
      status: { notIn: ['draft', 'awaiting_approval', 'scheduled', 'withdrawn'] },
    },
  })
  const currency = askCurrency({ country: s.country, quotesCurrency: null })
  const recipientId = await writeTracked(
    tx,
    {
      actor: { kind: 'user', id: user.id },
      enquiryId: c.run.enquiryId,
      subjectType: 'supplier_rfq',
      subjectId: rfq.id,
      changes: [{ field: 'recipient', before: null, after: s.companyId, kind: 'supplier' }],
      note: 'Added from research',
    },
    async (t) => {
      if (existing) {
        await t.supplierRfqRecipient.update({
          where: { id: existing.id },
          data: { removedAt: null, contactId: s.emailContactId, status: 'draft' },
        })
        return existing.id
      }
      const r = await t.supplierRfqRecipient.create({
        data: {
          rfqId: rfq.id,
          supplierId: s.companyId,
          contactId: s.emailContactId,
          status: 'draft',
          askCurrency: currency.code,
          askPort: currency.askPort,
          currencyAskedReason: currency.reason,
          supplierTimezone: s.country ? tzForCountry(s.country) : null,
          firstContact: sentBefore === 0,
        },
        select: { id: true },
      })
      return r.id
    }
  )
  await tx.researchCandidate.update({
    where: { id: candidateId },
    data: { status: 'added_to_rfq' },
  })
  return { companyId: s.companyId, rfqId: rfq.id, recipientId }
}
