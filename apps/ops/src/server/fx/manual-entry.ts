import 'server-only'
import { checkRates, rateDiv, rateTrim } from '@indus/ops-core'
import { opsDb, Prisma } from '@indus/ops-db'
import { getSetting } from '../settings/get'
import { previousRates } from './fetch'

/**
 * A rate entered by hand (S15-T02): the Owner types the Central Bank's printed rate and its unit for a date, with
 * a note (and the page's address when there is one). Stored as source 'manual' with who entered it. The same
 * sanity checks run; a failing value is refused, never stored. A rate already entered for that day is never
 * replaced.
 */
export interface ManualRateInput {
  currency: string
  rateDate: string
  printedRate: string
  quoteUnit: 1 | 100 | 1000
  note: string
  sourceUrl?: string | null
}

export type ManualRateResult =
  { ok: true; rateId: string; aedPerUnit: string } | { ok: false; error: string }

export async function enterManualRate(
  input: ManualRateInput,
  userId: string
): Promise<ManualRateResult> {
  const aedPerUnit = rateDiv(input.printedRate, String(input.quoteUnit))
  const sanity = await getSetting('fx.sanity')
  const [v] = checkRates(
    [
      {
        currency: input.currency,
        printedRate: input.printedRate,
        quoteUnit: input.quoteUnit,
        aedPerUnit,
        unitLabelled: true,
      },
    ],
    await previousRates(input.rateDate),
    sanity
  )
  if (v && !v.ok) return { ok: false, error: `Not stored: ${v.detail}.` }
  try {
    const row = await opsDb.$transaction(async (tx) => {
      const r = await tx.fxRate.create({
        data: {
          currency: input.currency,
          rateToAed: aedPerUnit,
          printedRate: input.printedRate,
          quoteUnit: input.quoteUnit,
          rateDate: new Date(`${input.rateDate}T00:00:00Z`),
          source: 'manual',
          enteredById: userId,
          note: input.note,
          sourceUrl: input.sourceUrl ?? null,
          checks: { sanity: 'ok', entered: true } as Prisma.InputJsonValue,
        },
        select: { id: true },
      })
      await tx.fxFetchAttempt.create({
        data: {
          slot: 'manual',
          status: 'stored',
          rateDate: new Date(`${input.rateDate}T00:00:00Z`),
          rowsStored: 1,
        },
      })
      return r
    })
    return { ok: true, rateId: row.id, aedPerUnit: rateTrim(aedPerUnit) }
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002')
      return {
        ok: false,
        error: `A ${input.currency} rate for ${input.rateDate} was already entered; rates are never replaced.`,
      }
    throw e
  }
}
