import { opsDb } from '@indus/ops-db'
import { seedClientThread } from '../../src/server/sourcing/testing/chasing-seed'
import { buildCompareWorld, type CompareWorldOut } from './compare-world'

/**
 * S17 e2e and parity world (run in its own process by run-step): the S16 compare world with picks, the client's
 * enquiry email in sales@ (so the quotation replies in the client's thread), a confirmed neutral bank block
 * ("TEST BANK") when none is confirmed locally, and with `priced` the draft quotation built by Pricing and its price
 * guard run. Neutral names and figures only (CLAUDE.md §12).
 */
export type QuotationWorldOut = CompareWorldOut & {
  quotationId: string | null
  version: number | null
  ownerId: string
}

export async function buildQuotationWorld(input: {
  tag: string
  ref: string
  priced?: boolean
  noStamp?: boolean
}): Promise<QuotationWorldOut> {
  const w = (await buildCompareWorld({
    tag: input.tag,
    ref: input.ref,
    picks: true,
  })) as CompareWorldOut
  await seedClientThread(opsDb, w.sent, input.tag)
  const owner = await opsDb.user.findFirstOrThrow({
    where: { role: 'owner', status: 'active' },
    select: { id: true, initials: true },
  })
  const bank = await opsDb.ownBankAccount.findFirst({
    where: { archivedAt: null, confirmedAt: { not: null }, showOnDocuments: true, currency: 'AED' },
    select: { id: true },
  })
  if (!bank)
    await opsDb.ownBankAccount.create({
      data: {
        bankName: 'TEST BANK',
        accountName: 'Test account',
        currency: 'AED',
        iban: 'AE00 0000 0000 0000 0000 000',
        printLines: ['TEST BANK · Test account'],
        source: 'manual',
        signoffStatus: 'signed_off',
        confirmedById: owner.id,
        confirmedAt: new Date(),
      },
    })
  let quotationId: string | null = null
  let version: number | null = null
  if (input.priced) {
    // The price guard asks #19 for its card: the action registry must be loaded in this process.
    await import('../../src/server/assistant/actions')
    const { priceQuotation } = await import('../../src/server/pricing/price-quotation')
    const { runGuardFor } = await import('../../src/server/pricing/guard')
    const r = await priceQuotation(w.enquiryId, owner)
    await runGuardFor(r.quotationId)
    if (input.noStamp)
      await opsDb.quotation.update({
        where: { id: r.quotationId },
        data: { stampMode: 'no_stamp' },
      })
    const q = await opsDb.quotation.findUniqueOrThrow({
      where: { id: r.quotationId },
      select: { version: true },
    })
    quotationId = r.quotationId
    version = q.version
  }
  return { ...w, quotationId, version, ownerId: owner.id }
}

/** A fictional local INDUS/Q block (never in production: S21 seeds the real one), on or off. */
export async function setQuotationSequence(on: boolean): Promise<void> {
  await opsDb.numberSequence.update({
    where: { key: 'quotation' },
    data: { seededAt: on ? new Date() : null },
  })
  if (!on) return
  const c = await opsDb.numberCounter.findUnique({
    where: { sequenceKey_scope: { sequenceKey: 'quotation', scope: '' } },
    select: { nextValue: true },
  })
  if (!c || c.nextValue < 900_000_000n)
    await opsDb.numberCounter.upsert({
      where: { sequenceKey_scope: { sequenceKey: 'quotation', scope: '' } },
      create: { sequenceKey: 'quotation', scope: '', nextValue: 900_000_000n },
      update: { nextValue: 900_000_000n },
    })
}
