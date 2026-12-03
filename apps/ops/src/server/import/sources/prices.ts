import 'server-only'
import { opsDb, type Prisma } from '@indus/ops-db'
import {
  importConfidence,
  looksLikePartNumber,
  partNoNorm,
  priceFlags,
  priceReadings,
} from '@indus/ops-core'

/** The first token of a description that looks like a part number (legacy lines carry it inside the text). */
const partIn = (text: string) =>
  text.split(/[\s,;()]+/).find((t) => looksLikePartNumber(t) && /\d/.test(t))

/**
 * Price history candidates (S20-T02b, board 120). Built once the reading stages are done, from the job's quotation
 * candidates (what Indus quoted) and supplier-quote-line candidates (what suppliers asked), grouped by normalised
 * part number. Each observation is converted to AED at the CBUAE rate of its date (fx_rate); a missing day uses the
 * nearest earlier rate and drops to Likely; no rate at all leaves it Unsure without an AED value. Flags (decimal,
 * look-alike part numbers, set vs piece) make the row ask; the printed string is always kept.
 */
type Obs = {
  kind: 'supplier' | 'indus'
  sourceKey: string
  partNumber: string
  description: string
  currency: string | null
  printed: string
  date: string | null
  uom?: string | null
}

async function rateOn(
  currency: string,
  date: Date
): Promise<{ rate: string; exact: boolean } | null> {
  if (currency === 'AED') return { rate: '1', exact: true }
  const r = await opsDb.fxRate.findFirst({
    where: { currency, rateDate: { lte: date } },
    orderBy: { rateDate: 'desc' },
    select: { rateToAed: true, rateDate: true, quoteUnit: true },
  })
  if (!r) return null
  const perUnit = r.rateToAed.div(r.quoteUnit || 1)
  return {
    rate: perUnit.toString(),
    exact: r.rateDate.toISOString().slice(0, 10) === date.toISOString().slice(0, 10),
  }
}

export async function buildPriceCandidates(
  jobId: string
): Promise<{ parts: number; prices: number }> {
  const cands = await opsDb.importCandidate.findMany({
    where: {
      jobId,
      entity: { in: ['quotation', 'supplier_quote_line'] },
      status: { in: ['pending', 'accepted'] },
    },
    select: { entity: true, sourceKey: true, payload: true },
  })
  const obs: Obs[] = []
  for (const c of cands) {
    const p = c.payload as Record<string, unknown>
    if (c.entity === 'quotation') {
      for (const l of (p.lines as Array<Record<string, string>> | undefined) ?? [])
        if ((l.partNumber || partIn(l.description ?? '')) && l.unitPrice)
          obs.push({
            kind: 'indus',
            sourceKey: `${c.sourceKey}#${l.position ?? ''}`,
            partNumber: l.partNumber || partIn(l.description ?? '')!,
            description: l.description ?? '',
            currency: (p.currency as string) ?? null,
            printed: l.unitPrice,
            date: (p.date as string) ?? null,
            uom: l.uom ?? null,
          })
    } else if (p.unitPrice) {
      const pn = (p.partNumber as string | undefined) ?? partIn(String(p.description ?? ''))
      if (pn)
        obs.push({
          kind: 'supplier',
          sourceKey: c.sourceKey,
          partNumber: pn,
          description: String(p.description ?? ''),
          currency: (p.currency as string) ?? null,
          printed: String(p.printed ?? p.unitPrice),
          date: (p.date as string) ?? null,
          uom: null,
        })
    }
  }
  const groups = new Map<string, Obs[]>()
  for (const o of obs) {
    const k = partNoNorm(o.partNumber)
    if (k.length >= 3) groups.set(k, [...(groups.get(k) ?? []), o])
  }
  const allNumbers = [...new Set(obs.map((o) => o.partNumber))]
  let prices = 0
  for (const [norm, list] of groups) {
    for (const o of list) {
      const readings = priceReadings(o.printed)
      const unit = Number(readings[0]?.value ?? NaN)
      const peers = list
        .filter((x) => x !== o && x.kind === o.kind)
        .map((x) => Number(priceReadings(x.printed)[0]?.value ?? NaN))
      const flags = priceFlags({
        printed: o.printed,
        unit,
        peers,
        partNumber: o.partNumber,
        otherPartNumbers: allNumbers.filter((n) => n !== o.partNumber),
        uom: o.uom ?? null,
        description: o.description,
        peerUoms: list
          .filter((x) => x !== o)
          .map((x) => x.uom ?? '')
          .filter(Boolean),
      })
      const fx =
        o.currency && o.date ? await rateOn(o.currency.toUpperCase(), new Date(o.date)) : null
      const aed = fx && Number.isFinite(unit) ? (unit * Number(fx.rate)).toFixed(4) : null
      const confidence = !fx
        ? 'unsure'
        : importConfidence({
            sourcesAgree: 2,
            domainMatch: fx.exact,
            flagged: flags.ask.length > 0,
          })
      const sourceSystem = o.sourceKey.startsWith('zoho.')
        ? ('zoho_books' as const)
        : o.sourceKey.startsWith('upload:')
          ? ('uploaded_files' as const)
          : o.sourceKey.startsWith('gmail:')
            ? ('gmail_sales' as const)
            : ('legacy_admin' as const)
      await opsDb.importCandidate.upsert({
        where: {
          jobId_entity_sourceSystem_sourceKey: {
            jobId,
            entity: 'part',
            sourceSystem,
            sourceKey: `price:${o.sourceKey}`,
          },
        },
        create: {
          jobId,
          entity: 'part',
          sourceSystem,
          sourceKey: `price:${o.sourceKey}`,
          payload: {
            norm,
            partNumber: o.partNumber,
            description: o.description.slice(0, 300),
            kind: o.kind,
            currency: o.currency,
            printed: o.printed,
            value: readings[0]?.value ?? null,
            date: o.date,
            aed,
            fxRate: fx?.rate ?? null,
            fxExact: fx?.exact ?? false,
            from: o.sourceKey,
          } as Prisma.InputJsonValue,
          flags: flags as unknown as Prisma.InputJsonValue,
          confidence,
        },
        update: {},
      })
      prices += 1
    }
  }
  return { parts: groups.size, prices }
}
