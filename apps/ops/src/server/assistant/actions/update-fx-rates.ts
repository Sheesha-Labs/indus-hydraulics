import 'server-only'
import { opsDb } from '@indus/ops-db'
import { registerAction } from '../registry'
import type { ActionDefinition, ProposalDraft } from '../types'

/**
 * `update_fx_rates` (S15-T02, system action, locked Do quietly): the exchange-rate job's identity in the Assistant
 * log. The job (ops.fx.fetch) has already stored the day's Central Bank rates; this row says which, for which rate
 * date, and what failed a check. No model, no effect beyond the log.
 */
export interface FxLogInput {
  attemptId: string
  rateDate: string | null
  slot: string
  status: string
  rowsStored: number
  error: string | null
  currencies: string[]
}

const definition: ActionDefinition<FxLogInput, FxLogInput> = {
  key: 'update_fx_rates',
  group: 'system',
  aiPurpose: 'other',
  external: false,
  concurrencyGroup: 'system',
  surface: 'hint',

  estimate: () => ({ chars: 0, maxTokens: 0 }),

  async gather({ request }) {
    const a = await opsDb.fxFetchAttempt.findUniqueOrThrow({
      where: { id: request.subjectId },
      select: { id: true, rateDate: true, slot: true, status: true, rowsStored: true, error: true },
    })
    const rates = a.rateDate
      ? await opsDb.fxRate.findMany({
          where: { rateDate: a.rateDate, source: { in: ['cbuae', 'manual'] } },
          select: { currency: true },
          orderBy: { currency: 'asc' },
        })
      : []
    return {
      input: {
        attemptId: a.id,
        rateDate: a.rateDate?.toISOString().slice(0, 10) ?? null,
        slot: a.slot,
        status: a.status,
        rowsStored: a.rowsStored,
        error: a.error,
        currencies: rates.map((r) => r.currency),
      },
      versions: { attempt: a.id },
    }
  },

  async propose(input) {
    return {
      ok: true,
      out: input,
      costUsd: '0.000000',
      model: null,
      promptVersion: null,
      callIds: [],
    }
  },

  async verify(out) {
    return {
      out,
      checks: [
        {
          label: `${out.rowsStored} rate${out.rowsStored === 1 ? '' : 's'} stored`,
          status: out.rowsStored ? 'pass' : 'warn',
        },
        ...(out.error
          ? [{ label: 'Some rates failed a check; yesterday’s kept', status: 'warn' as const }]
          : []),
      ],
      confidence: 'sure',
    }
  },

  toProposal(v): ProposalDraft {
    return {
      headline: `Exchange rates for ${v.out.rateDate ?? 'today'} stored · ${v.out.currencies.join(', ') || 'none'}`,
      reasons: [
        { text: `Central Bank of the UAE daily rate, fetched at the ${v.out.slot}:00 slot` },
        ...(v.out.error ? [{ text: v.out.error }] : []),
      ],
      preview: { rateDate: v.out.rateDate, currencies: v.out.currencies },
      checks: v.checks,
      confidence: v.confidence,
      onApproveText: 'Supplier quotes captured from now on lock to these rates',
    }
  },

  async effect() {
    return { note: 'Logged' }
  },
}

registerAction(definition)
