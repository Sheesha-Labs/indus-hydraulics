import 'server-only'
import { opsDb, type PrismaClient } from '@indus/ops-db'
import { keyRingFromEnv, open, seal, sealedKeyId, type KeyRing } from '../../lib/crypto'
import { ENCRYPTED_COLUMNS, type EncryptedColumn } from '../../lib/crypto-registry'
import { settingSubjectId } from '../settings/subject-id'

/**
 * Re-key (S34-T06, §4.11): every sealed value whose key id is not the active one is opened with its own key and
 * sealed again with the active key and the SAME additional data, 500 rows at a time, each update conditional on
 * the old value (a concurrent write wins). The receipt holds counts per column, never a value.
 */
export const REKEY_REQUESTED = 'ops/security.rekey.requested' as const
const PAGE = 500

/** The Owner may start a re-key only with two or more keys and the active one the newest id. */
export function rekeyAllowed(ring: KeyRing): { ok: true } | { ok: false; reason: string } {
  const ids = Object.keys(ring.keys)
  if (ids.length < 2)
    return {
      ok: false,
      reason: 'Add the new key to OPS_TOKEN_KEYS first (see the key rotation runbook).',
    }
  const newest = [...ids].sort((a, b) => a.localeCompare(b, 'en', { numeric: true })).at(-1)
  if (ring.active !== newest)
    return { ok: false, reason: 'Make the newest key the active one before re-encrypting.' }
  return { ok: true }
}

const asText = (v: unknown, storage: EncryptedColumn['storage']) =>
  storage === 'bytes' ? Buffer.from(v as Uint8Array).toString('utf8') : String(v)

/** One column: returns how many values moved to the active key and how many remain on an old one. */
export async function rekeyColumn(
  c: EncryptedColumn,
  ring = keyRingFromEnv(),
  db: PrismaClient = opsDb
): Promise<{ moved: number; remaining: number }> {
  const cols = [c.idColumn, c.column, ...(c.extra ?? [])].map((x) => `t."${x}"`).join(', ')
  const where = [`t."${c.column}" IS NOT NULL`, c.where ? `(${c.where})` : null]
    .filter(Boolean)
    .join(' AND ')
  let moved = 0
  let remaining = 0
  let after: string | null = null
  for (;;) {
    const rows: Array<Record<string, unknown>> = await db.$queryRawUnsafe(
      `SELECT ${cols} FROM ops."${c.table}" t WHERE ${where} AND ($1::text IS NULL OR t."${c.idColumn}"::text > $1)
        ORDER BY t."${c.idColumn}"::text LIMIT ${PAGE}`,
      after
    )
    for (const r of rows) {
      const sealed = asText(r[c.column], c.storage)
      const kid = sealedKeyId(sealed)
      if (!kid || kid === ring.active) continue
      if (!(kid in ring.keys)) {
        // Sealed with a key this ring does not hold: left as it is and reported (never guessed at).
        remaining += 1
        continue
      }
      const aad = c.aad(Object.fromEntries(Object.entries(r).map(([k, v]) => [k, String(v)])))
      let plain: Buffer
      try {
        plain = open(sealed, aad, ring)
      } catch {
        remaining += 1
        continue
      }
      const next = seal(plain, aad, ring)
      const value = c.storage === 'bytes' ? Buffer.from(next, 'utf8') : next
      const keyIdSet = c.keyIdColumn ? `, "${c.keyIdColumn}" = $4` : ''
      const n = await db.$executeRawUnsafe(
        `UPDATE ops."${c.table}" SET "${c.column}" = $1${keyIdSet} WHERE "${c.idColumn}"::text = $2 AND "${c.column}" = $3`,
        value,
        String(r[c.idColumn]),
        r[c.column],
        ...(c.keyIdColumn ? [ring.active] : [])
      )
      if (n) moved += 1
      else remaining += 1
    }
    if (rows.length < PAGE) break
    after = String(rows[rows.length - 1]![c.idColumn])
  }
  return { moved, remaining }
}

export async function writeRekeyReceipt(
  byColumn: Record<string, { moved: number; remaining: number }>,
  ring = keyRingFromEnv()
) {
  const moved = Object.values(byColumn).reduce((s, x) => s + x.moved, 0)
  const remaining = Object.values(byColumn).reduce((s, x) => s + x.remaining, 0)
  await opsDb.activityEvent.create({
    data: {
      actorKind: 'system',
      subjectType: 'settings',
      subjectId: settingSubjectId('security.token_keys'),
      kind: 'key_rotation',
      field: 'token_keys',
      after: { activeKeyId: ring.active, moved, remaining, byColumn },
      note: `Re-encrypted ${moved} values with the active key; ${remaining} remaining`,
    },
  })
}
