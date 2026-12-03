import 'server-only'
import { opsDb, type Prisma } from '@indus/ops-db'

/**
 * INDUS/Q evidence per source (S20-T02b, 06-map-schema §5.1–5.2, ADR-15; board 119 banner, board 214). The highest
 * base number seen in sales@ Sent, Zoho estimates and the old admin's quotes (and dropped files), each with where
 * and when, stored on the job for the review screens. Nothing is seeded here: S21 seeds the sequence once.
 */
export type NumberEvidence = Record<
  string,
  { max: number; formatted: string; sourceRef: string | null; at: string | null } | null
>

export async function numberingEvidence(): Promise<NumberEvidence> {
  const out: NumberEvidence = {
    gmail_sent: null,
    zoho: null,
    legacy_admin: null,
    history_import: null,
  }
  for (const source of ['gmail_sent', 'zoho', 'legacy_admin', 'history_import'] as const) {
    const top = await opsDb.externalNumberObservation.findFirst({
      where: { sequenceKey: 'quotation', source, value: { not: null } },
      orderBy: [{ value: 'desc' }, { observedAt: 'desc' }],
      select: { value: true, formatted: true, sourceRef: true, observedAt: true },
    })
    out[source] = top?.value
      ? {
          max: Number(top.value),
          formatted: top.formatted,
          sourceRef: top.sourceRef,
          at: top.observedAt.toISOString(),
        }
      : null
  }
  return out
}

export async function storeNumberingEvidence(jobId: string): Promise<NumberEvidence> {
  const evidence = await numberingEvidence()
  await opsDb.$transaction(async (tx) => {
    const job = await tx.importJob.findUniqueOrThrow({
      where: { id: jobId },
      select: { counters: true },
    })
    await tx.importJob.update({
      where: { id: jobId },
      data: {
        counters: {
          ...((job.counters as object) ?? {}),
          numbering: evidence,
        } as Prisma.InputJsonValue,
      },
    })
  })
  return evidence
}
