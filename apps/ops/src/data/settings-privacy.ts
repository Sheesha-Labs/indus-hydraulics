import 'server-only'
import { opsDb } from '@indus/ops-db'
import { docTokenRotationStatus, type DocTokenRotation } from '../server/privacy/doc-token-rotation'

/**
 * Board 217 · Data and privacy (S34-T04): the retention, purge-mode, AI statement and data-region rows with their
 * versions; the latest exports; the last retention-purge receipt. One transaction of four reads.
 */
export interface PrivacyView {
  retention: { years: number; version: number; awaiting: boolean }
  purgeMode: { mode: 'dry_run' | 'live'; version: number; awaiting: boolean }
  aiStatement: { text: string; checkedAt: string | null; sourceUrls: string[]; version: number; awaiting: boolean }
  dataRegion: { database: string; functions: string; confirmedAt: string | null; version: number; awaiting: boolean }
  exports: Array<{ id: string; status: string; createdAt: string; finishedAt: string | null; sizeBytes: number | null }>
  lastPurge: { at: string; note: string | null } | null
  lastRekey: { at: string; note: string | null } | null
  docToken: DocTokenRotation
}

const KEYS = ['retention', 'retention.purge_mode', 'privacy.ai_statement', 'privacy.data_region'] as const

export async function getPrivacyView(): Promise<PrivacyView> {
  const [rows, exports, purge, rekey] = await opsDb.$transaction([
    opsDb.settingsEntry.findMany({
      where: { key: { in: [...KEYS] } },
      select: { key: true, value: true, version: true, signoffStatus: true },
    }),
    opsDb.dataExport.findMany({
      orderBy: { createdAt: 'desc' },
      take: 5,
      select: { id: true, status: true, createdAt: true, finishedAt: true, sizeBytes: true },
    }),
    opsDb.activityEvent.findFirst({
      where: { kind: 'retention_purge' },
      orderBy: { at: 'desc' },
      select: { at: true, note: true },
    }),
    opsDb.activityEvent.findFirst({
      where: { kind: 'key_rotation' },
      orderBy: { at: 'desc' },
      select: { at: true, note: true },
    }),
  ])
  const docToken = await docTokenRotationStatus()
  const get = (k: (typeof KEYS)[number]) => {
    const r = rows.find((x) => x.key === k)
    if (!r) throw new Error(`setting ${k} missing`)
    return { v: r.value as Record<string, unknown>, version: r.version, awaiting: r.signoffStatus === 'awaiting' }
  }
  const ret = get('retention')
  const pm = get('retention.purge_mode')
  const ai = get('privacy.ai_statement')
  const dr = get('privacy.data_region')
  return {
    retention: { years: Number(ret.v.years), version: ret.version, awaiting: ret.awaiting },
    purgeMode: { mode: pm.v.mode === 'live' ? 'live' : 'dry_run', version: pm.version, awaiting: pm.awaiting },
    aiStatement: {
      text: String(ai.v.text ?? ''),
      checkedAt: (ai.v.checkedAt as string | null) ?? null,
      sourceUrls: (ai.v.sourceUrls as string[] | undefined) ?? [],
      version: ai.version,
      awaiting: ai.awaiting,
    },
    dataRegion: {
      database: String(dr.v.database ?? ''),
      functions: String(dr.v.functions ?? ''),
      confirmedAt: (dr.v.confirmedAt as string | null) ?? null,
      version: dr.version,
      awaiting: dr.awaiting,
    },
    exports: exports.map((e) => ({
      id: e.id,
      status: e.status,
      createdAt: e.createdAt.toISOString(),
      finishedAt: e.finishedAt?.toISOString() ?? null,
      sizeBytes: e.sizeBytes === null ? null : Number(e.sizeBytes),
    })),
    lastPurge: purge ? { at: purge.at.toISOString(), note: purge.note } : null,
    lastRekey: rekey ? { at: rekey.at.toISOString(), note: rekey.note } : null,
    docToken,
  }
}
