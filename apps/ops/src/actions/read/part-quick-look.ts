'use server'

import { err, ok, type Result } from '@indus/ops-core'
import { opsDb } from '@indus/ops-db'
import * as Sentry from '@sentry/nextjs'
import { z } from 'zod'
import { requireOpsUser } from '../../lib/access'
import { SAFE_MESSAGES } from '../../lib/safe-message'

/**
 * Board 164 · Quick look (S29-T03): a part's last supplier price, last Indus price, how often it is asked and its
 * accepted equivalents, from one read of the part with its stats. A read action (no client fetch to internal routes);
 * no margin anywhere. A merged part answers for its survivor; an unknown one says it is asked for the first time.
 */
export interface PartQuickLook {
  partId: string
  partNo: string
  brand: string
  lastSupplier: { priceText: string; supplierShort: string | null; date: string } | null
  lastIndus: { priceText: string; date: string } | null
  asked: { count12m: number; clients12m: number }
  equivalents: string[]
}

const input = z.object({ partId: z.uuid() })
const money = (v: { toFixed: (n: number) => string }) =>
  Number(v.toFixed(2)).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })
const shortDate = (d: Date) =>
  `${d.getUTCDate()} ${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][d.getUTCMonth()]}`

export async function getPartQuickLook(
  raw: z.input<typeof input>
): Promise<Result<PartQuickLook | { unknown: true }>> {
  try {
    await requireOpsUser()
    const { partId } = input.parse(raw)
    const pick = async (id: string) =>
      opsDb.part.findUnique({
        where: { id },
        select: {
          id: true,
          partNo: true,
          brand: true,
          mergedIntoId: true,
          stat: {
            select: {
              asked12m: true,
              clients12m: true,
              lastSupplierPrice: true,
              lastSupplierCurrency: true,
              lastSupplierAt: true,
              lastSupplierCompanyId: true,
              lastIndusPrice: true,
              lastIndusCurrency: true,
              lastIndusAt: true,
            },
          },
          equivalencesA: {
            where: { status: 'accepted', relation: { not: 'not_equivalent' } },
            take: 3,
            select: { partB: { select: { partNo: true } } },
          },
          equivalencesB: {
            where: { status: 'accepted', relation: { not: 'not_equivalent' } },
            take: 3,
            select: { partA: { select: { partNo: true } } },
          },
        },
      })
    let p = await pick(partId)
    if (p?.mergedIntoId) p = await pick(p.mergedIntoId)
    if (!p) return ok({ unknown: true as const })
    const s = p.stat
    const supplier = s?.lastSupplierCompanyId
      ? await opsDb.company.findUnique({
          where: { id: s.lastSupplierCompanyId },
          select: { name: true },
        })
      : null
    return ok({
      partId: p.id,
      partNo: p.partNo,
      brand: p.brand,
      lastSupplier:
        s?.lastSupplierPrice && s.lastSupplierAt
          ? {
              priceText: `${s.lastSupplierCurrency ?? ''} ${money(s.lastSupplierPrice)}`.trim(),
              supplierShort: supplier?.name.split(/\s+/)[0] ?? null,
              date: shortDate(s.lastSupplierAt),
            }
          : null,
      lastIndus:
        s?.lastIndusPrice && s.lastIndusAt
          ? {
              priceText: `${s.lastIndusCurrency ?? ''} ${money(s.lastIndusPrice)}`.trim(),
              date: shortDate(s.lastIndusAt),
            }
          : null,
      asked: { count12m: s?.asked12m ?? 0, clients12m: s?.clients12m ?? 0 },
      equivalents: [
        ...p.equivalencesA.map((e) => e.partB.partNo),
        ...p.equivalencesB.map((e) => e.partA.partNo),
      ].slice(0, 3),
    })
  } catch (e) {
    Sentry.captureException(e)
    return err(SAFE_MESSAGES.generic)
  }
}
