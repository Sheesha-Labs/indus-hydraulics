import 'server-only'
import { normaliseCompanyName } from '@indus/ops-core'
import { SafeError } from '../../../lib/safe-message'
import { registerMaterialiser } from '../candidates'
import type { MaterialisedRecord } from '../types'
import { companySourceOf } from './shared'

/**
 * Accepting a company (board 118, S20-T05). An existing company with the same domain is reused (contacts added,
 * nothing created). Otherwise a company is created as a client, a supplier or a forwarder (supplier profile type
 * forwarder), with its contacts and the Zoho contact id. Merge keeps the other company and adds this one's name as an
 * alias and its domains (a site of the same parent). "Not a company" becomes a contact under a chosen company, or a
 * private person (a company record named for the person, no domain).
 */
type Payload = {
  name: string
  legalName?: string
  type: 'client' | 'supplier' | 'forwarder' | 'not_a_company'
  domains?: string[]
  country?: string | null
  trn?: string | null
  website?: string | null
  contacts?: Array<{ name?: string; email?: string; phone?: string; role?: string }>
  zohoContactId?: string | null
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
      await tx.company.update({
        where: { id: existing.id },
        data: {
          ...(type === 'client' ? { isClient: true } : { isSupplier: true }),
          ...(p.zohoContactId ? { zohoContactId: p.zohoContactId } : {}),
        },
      })
    } else {
      const created = await tx.company.create({
        data: {
          name: type === 'not_a_company' ? `${p.name} (private)` : p.name,
          ...(p.legalName ? { legalName: p.legalName } : {}),
          isClient: type === 'client' || type === 'not_a_company',
          isSupplier: type === 'supplier' || type === 'forwarder',
          country: p.country?.slice(0, 2).toUpperCase() ?? null,
          trn: p.trn ?? null,
          website: p.website ?? null,
          primaryDomain: type === 'not_a_company' ? null : domain,
          domains: type === 'not_a_company' ? [] : (p.domains ?? []),
          aliases: [],
          source: companySourceOf(c.sourceSystem),
          zohoContactId: p.zohoContactId ?? null,
          notes: normaliseCompanyName(p.name) ? null : null,
        },
        select: { id: true },
      })
      companyId = created.id
      out.push({ recordType: 'company', recordId: created.id })
      if (type === 'forwarder' || type === 'supplier')
        await tx.supplierProfile.create({
          data: {
            companyId: created.id,
            ...(type === 'forwarder' ? { type: 'forwarder' as const } : {}),
          },
        })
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
