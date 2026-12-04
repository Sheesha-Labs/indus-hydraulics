import 'server-only'
import { parseNumber } from '@indus/ops-core'
import { opsDb } from '@indus/ops-db'
import { peek } from '../numbering/allocate'
import { raiseNotification } from '../notify/raise'
import type { ZohoClient } from './client'

/**
 * Tax invoice and credit note number continuity with Zoho Books (S26-T03, ADR-15; 08-map-integrations §4.5). A UAE
 * tax invoice number must continue Zoho's sequence without a gap or a clash, because the accountant also raises
 * invoices in Zoho. Before Ops allocates one, the newest numbers in Zoho are read (two pages, newest created first)
 * and the highest in our pattern compared with the next Ops would give: in step only when next = Zoho's highest + 1
 * (or Zoho holds none in this pattern). Out of step refuses the approval, notifies KB (board 214 "out of step") and
 * allocates nothing. What Zoho holds is recorded as `zoho` observations for board 214.
 */
export interface Continuity {
  ok: boolean
  opsNext: string | null
  zohoMax: string | null
  reason: string | null
}

export async function documentNumberContinuity(
  key: 'tax_invoice' | 'credit_note',
  client: ZohoClient,
  now = new Date()
): Promise<Continuity> {
  const seq = await opsDb.numberSequence.findUnique({
    where: { key },
    select: { pattern: true, seededAt: true, label: true },
  })
  if (!seq?.seededAt)
    return {
      ok: false,
      opsNext: null,
      zohoMax: null,
      reason: `Seed the ${key === 'tax_invoice' ? 'tax invoice' : 'credit note'} numbers in Settings › Numbering first.`,
    }
  const opsNext = await peek(opsDb, key)
  const nextValue = opsNext ? (parseNumber(seq.pattern, opsNext)?.value ?? null) : null
  const numbers =
    key === 'tax_invoice'
      ? await client.listInvoiceNumbers(2)
      : await (async () => {
          const r = await client.request<{ creditnotes?: Array<{ creditnote_number: string }> }>(
            'GET',
            '/creditnotes',
            { query: { per_page: 200, sort_column: 'created_time', sort_order: 'D' } }
          )
          return (r.creditnotes ?? []).map((c) => c.creditnote_number)
        })()
  let top: { formatted: string; value: number } | null = null
  for (const n of numbers) {
    const p = parseNumber(seq.pattern, n)
    if (p && (!top || p.value > top.value)) top = { formatted: p.formatted, value: p.value }
  }
  if (top)
    await opsDb.externalNumberObservation.createMany({
      data: [
        {
          sequenceKey: key,
          formatted: top.formatted,
          value: BigInt(top.value),
          scope: '',
          source: 'zoho',
          sourceRef: `zoho.${key === 'tax_invoice' ? 'invoice' : 'creditnote'}`,
          observedAt: now,
        },
      ],
      skipDuplicates: true,
    })
  const ok = nextValue !== null && (!top || nextValue === top.value + 1)
  if (!ok) {
    await raiseNotification({
      event: 'other',
      severity: 'warning',
      title: `${seq.label} numbers are out of step with Zoho`,
      body: `Zoho's newest is ${top?.formatted ?? 'none'}; Operations would issue ${opsNext ?? 'nothing'}. Settings › Numbering.`,
      dedupeKey: `numbering:${key}:zoho_out_of_step`,
      actionUrl: '/settings/numbering',
    })
    await opsDb.numberSequence.update({
      where: { key },
      data: { continuityStatus: 'out_of_step', outOfStepAt: now, lastCheckedAt: now },
    })
  }
  return {
    ok,
    opsNext,
    zohoMax: top?.formatted ?? null,
    reason: ok
      ? null
      : `Out of step with Zoho: Zoho's newest is ${top?.formatted ?? 'none'}, Operations would issue ${opsNext ?? 'nothing'}. Settings › Numbering.`,
  }
}
