import 'server-only'
import { SafeError } from '../../../lib/safe-message'
import { registerMaterialiser } from '../candidates'
import type { MaterialisedRecord, Tx } from '../types'
import { companySourceOf } from './shared'

/**
 * Accepting a company (board 118, S20-T05). An existing company with the same domain is reused: contacts added,
 * its blank country, city, website and phone filled, its domains joined, nothing created. Otherwise a company is
 * created as a client, a supplier, a principal (supplier profile type principal) or a forwarder (isForwarder,
 * supplier profile type forwarder), with its contacts and the Zoho contact id. Directory rows (2026-12-05) also bring
 * categories and the RFQ refs the supplier received, kept in the notes, and the first contact date. Merge keeps the other company and adds this one's name as an
 * alias and its domains (a site of the same parent). "Not a company" becomes a contact under a chosen company, or a
 * private person (a company record named for the person, no domain).
 */
type Payload = {
  name: string
  legalName?: string
  type: 'client' | 'supplier' | 'principal' | 'forwarder' | 'not_a_company'
  domains?: string[]
  country?: string | null
  city?: string | null
  phone?: string | null
  trn?: string | null
  website?: string | null
  contacts?: Array<{ name?: string; email?: string; phone?: string; role?: string }>
  zohoContactId?: string | null
  categories?: string[]
  refs?: string[]
  notes?: string | null
  seen?: { first?: string | null; last?: string | null }
}

const SUPPLIER_SIDE = new Set(['supplier', 'principal', 'forwarder'])

/** ISO-2 only: a full country name read elsewhere must not become its first two letters. */
const iso2 = (v: string | null | undefined) =>
  v && /^[A-Za-z]{2}$/.test(v.trim()) ? v.trim().toUpperCase() : null

function notesOf(p: Payload): string | null {
  const parts = [
    p.categories?.length ? `Categories: ${p.categories.join(', ')}` : null,
    p.refs?.length ? `RFQs received: ${p.refs.join(', ')}` : null,
    p.notes?.trim() || null,
  ].filter(Boolean)
  return parts.length ? parts.join('\n').slice(0, 2000) : null
}

/** The supplier profile a supplier-side type needs: principal and forwarder set its type; a plain supplier keeps one. */
async function ensureSupplierProfile(
  tx: Tx,
  companyId: string,
  type: Payload['type'],
  firstContactAt: Date | null
) {
  const profileType = type === 'principal' ? 'principal' : type === 'forwarder' ? 'forwarder' : null
  await tx.supplierProfile.upsert({
    where: { companyId },
    create: {
      companyId,
      ...(profileType ? { type: profileType } : {}),
      ...(firstContactAt ? { firstContactAt } : {}),
    },
    update: profileType ? { type: profileType } : {},
  })
}

registerMaterialiser('company', async (tx, c, ctx) => {
  const p = c.payload as unknown as Payload
  const out: MaterialisedRecord[] = []
  const choice = (ctx.choice ?? {}) as {
    mergeWith?: string
    as?: 'contact_under' | 'person'
    companyId?: string
    type?: Payload['type']
  }
  const type = choice.type ?? p.type
  let companyId: string | null = null

  if (choice.mergeWith) {
    const other = await tx.importCandidate.findUnique({
      where: { id: choice.mergeWith },
      select: { targetId: true, status: true },
    })
    if (!other?.targetId)
      throw new SafeError('Accept the company to keep first, then merge this one into it.')
    const keep = await tx.company.findUniqueOrThrow({
      where: { id: other.targetId },
      select: { aliases: true, domains: true },
    })
    await tx.company.update({
      where: { id: other.targetId },
      data: {
        aliases: [...new Set([...keep.aliases, p.name])],
        domains: [...new Set([...keep.domains, ...(p.domains ?? [])])],
      },
    })
    companyId = other.targetId
  } else if (type === 'not_a_company' && choice.as === 'contact_under') {
    if (!choice.companyId) throw new SafeError('Pick the company this person works for.')
    companyId = choice.companyId
  } else if (type === 'not_a_company' && !choice.as) {
    throw new SafeError('Choose: keep as a contact under a company, keep as a person, or skip.')
  } else {
    const domain = p.domains?.[0] ?? null
    const existing = domain
      ? await tx.company.findFirst({
          where: {
            OR: [{ primaryDomain: domain }, { domains: { has: domain } }],
            mergedIntoId: null,
          },
          select: { id: true },
        })
      : await tx.company.findFirst({
          where: { name: { equals: p.name, mode: 'insensitive' }, mergedIntoId: null },
          select: { id: true },
        })
    if (existing && type !== 'not_a_company') {
      companyId = existing.id
      const had = await tx.company.findUniqueOrThrow({
        where: { id: existing.id },
        select: {
          country: true,
          city: true,
          website: true,
          phone: true,
          domains: true,
          notes: true,
        },
      })
      await tx.company.update({
        where: { id: existing.id },
        data: {
          ...(type === 'client' ? { isClient: true } : { isSupplier: true }),
          ...(type === 'forwarder' ? { isForwarder: true } : {}),
          ...(p.zohoContactId ? { zohoContactId: p.zohoContactId } : {}),
          // Fill blanks only: what a person or an earlier source wrote is never overwritten.
          ...(!had.country && iso2(p.country) ? { country: iso2(p.country) } : {}),
          ...(!had.city && p.city ? { city: p.city.slice(0, 120) } : {}),
          ...(!had.website && p.website ? { website: p.website } : {}),
          ...(!had.phone && p.phone ? { phone: p.phone.slice(0, 60) } : {}),
          ...(!had.notes && notesOf(p) ? { notes: notesOf(p) } : {}),
          domains: [...new Set([...had.domains, ...(p.domains ?? [])])],
        },
      })
      if (SUPPLIER_SIDE.has(type))
        await ensureSupplierProfile(
          tx,
          existing.id,
          type,
          p.seen?.first ? new Date(p.seen.first) : null
        )
    } else {
      const created = await tx.company.create({
        data: {
          name: type === 'not_a_company' ? `${p.name} (private)` : p.name,
          ...(p.legalName ? { legalName: p.legalName } : {}),
          isClient: type === 'client' || type === 'not_a_company',
          isSupplier: SUPPLIER_SIDE.has(type),
          isForwarder: type === 'forwarder',
          country: iso2(p.country),
          city: p.city?.slice(0, 120) ?? null,
          phone: p.phone?.slice(0, 60) ?? null,
          trn: p.trn ?? null,
          website: p.website ?? null,
          primaryDomain: type === 'not_a_company' ? null : domain,
          domains: type === 'not_a_company' ? [] : (p.domains ?? []),
          aliases: [],
          source: companySourceOf(c.sourceSystem),
          zohoContactId: p.zohoContactId ?? null,
          notes: notesOf(p),
        },
        select: { id: true },
      })
      companyId = created.id
      out.push({ recordType: 'company', recordId: created.id })
      if (SUPPLIER_SIDE.has(type))
        await ensureSupplierProfile(
          tx,
          created.id,
          type,
          p.seen?.first ? new Date(p.seen.first) : null
        )
    }
  }

  for (const person of (p.contacts ?? []).slice(0, 20)) {
    if (!person.email && !person.phone) continue
    const email = person.email?.toLowerCase() ?? null
    if (
      email &&
      (await tx.contact.findFirst({
        where: { companyId: companyId!, email },
        select: { id: true },
      }))
    )
      continue
    const contact = await tx.contact.create({
      data: {
        companyId: companyId!,
        name: person.name || null,
        email,
        phone: person.phone ?? null,
        role: person.role ?? null,
      },
      select: { id: true },
    })
    out.push({
      recordType: 'contact',
      recordId: contact.id,
      sourceKey: `${c.sourceKey}#${email ?? person.phone}`,
    })
  }
  // The decision is recorded on the candidate even when nothing new was created (target = the company used).
  if (!out.some((r) => r.recordType === 'company'))
    out.unshift({ recordType: 'company', recordId: companyId!, existing: true })
  return out
})
