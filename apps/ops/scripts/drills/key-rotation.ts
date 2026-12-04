/**
 * S37-T01 · local rotation rehearsal (never production): the token-encryption key and the document-link secret.
 *
 *   bun --conditions=react-server scripts/drills/key-rotation.ts
 *
 * Token keys: a drill key is added to this process's key ring and made active; every sealed column in
 * lib/crypto-registry.ts is re-sealed with it by the same rekeyColumn the `ops.token.rekey` job runs; no value may
 * remain on the old id; then the original key is made active again and everything moves back (a second run of the
 * same job: idempotent, and the local app keeps working with .env.local unchanged). No value is printed.
 *
 * Document links: a link signed with the old secret still opens while it is OPS_DOC_TOKEN_SECRET_PREVIOUS, and is
 * refused once the previous secret is dropped; a link signed with neither is refused.
 *
 * Each part records a drill_run row ('key_rotation', 'doc_token_rotation', environment 'local').
 */
import { createHmac, randomBytes } from 'node:crypto'
import { opsDb } from '@indus/ops-db'
import { signDocToken, verifyDocToken } from '@indus/ops-core'
import { keyRingFromEnv, open, sealedKeyId, type KeyRing } from '../../src/lib/crypto'
import { ENCRYPTED_COLUMNS } from '../../src/lib/crypto-registry'
import { rekeyColumn } from '../../src/server/privacy/rekey'
import { assertLocalDatabase, assertNonProduction } from './assert-non-production'
import { finishDrill, startDrill } from './record-drill'

assertNonProduction()
assertLocalDatabase()

const at = () => new Date().toISOString()

async function countByKey(): Promise<Record<string, number>> {
  const out: Record<string, number> = {}
  for (const c of ENCRYPTED_COLUMNS) {
    const where = [`"${c.column}" IS NOT NULL`, c.where ? `(${c.where})` : null]
      .filter(Boolean)
      .join(' AND ')
    const rows: Array<Record<string, unknown>> = await opsDb.$queryRawUnsafe(
      `SELECT "${c.column}" AS v FROM ops."${c.table}" t WHERE ${where}`
    )
    for (const r of rows) {
      const v = r.v
      const text = c.storage === 'bytes' ? Buffer.from(v as Uint8Array).toString('utf8') : String(v)
      const kid = sealedKeyId(text) ?? '(none)'
      out[kid] = (out[kid] ?? 0) + 1
    }
  }
  return out
}

async function rekeyAll(ring: KeyRing) {
  const by: Record<string, { moved: number; remaining: number }> = {}
  for (const c of ENCRYPTED_COLUMNS) by[c.key] = await rekeyColumn(c, ring, opsDb)
  return by
}

async function tokenKeys() {
  const run = await startDrill('key_rotation')
  const observations: Array<{ at: string; what: string }> = []
  const original = keyRingFromEnv()
  const drillKid = `drill${Date.now().toString(36)}`
  const rotated: KeyRing = {
    keys: { ...original.keys, [drillKid]: randomBytes(32).toString('base64') },
    active: drillKid,
  }
  const before = await countByKey()
  observations.push({ at: at(), what: `before: ${JSON.stringify(before)}` })

  const t0 = Date.now()
  const first = await rekeyAll(rotated)
  const second = await rekeyAll(rotated)
  const after = await countByKey()
  const moved = Object.values(first).reduce((s, x) => s + x.moved, 0)
  const again = Object.values(second).reduce((s, x) => s + x.moved, 0)
  observations.push({
    at: at(),
    what: `rotated to the drill key: moved ${moved}, second run moved ${again}; after ${JSON.stringify(after)}`,
  })
  const onOld = Object.entries(after)
    .filter(([k]) => k !== drillKid && k in original.keys)
    .reduce((s, [, n]) => s + n, 0)

  // A sample of each column opens with the rotated ring (the additional data still binds the row).
  let opened = 0
  for (const c of ENCRYPTED_COLUMNS) {
    const cols = [c.idColumn, c.column, ...(c.extra ?? [])].map((x) => `t."${x}"`).join(', ')
    const rows: Array<Record<string, unknown>> = await opsDb.$queryRawUnsafe(
      `SELECT ${cols} FROM ops."${c.table}" t WHERE t."${c.column}" IS NOT NULL ${c.where ? `AND (${c.where})` : ''} LIMIT 1`
    )
    for (const r of rows) {
      const v = r[c.column]
      const text = c.storage === 'bytes' ? Buffer.from(v as Uint8Array).toString('utf8') : String(v)
      if (sealedKeyId(text) !== drillKid) continue
      open(
        text,
        c.aad(Object.fromEntries(Object.entries(r).map(([k, x]) => [k, String(x)]))),
        rotated
      )
      opened += 1
    }
  }
  observations.push({ at: at(), what: `${opened} sampled values open with the rotated ring` })

  const back = await rekeyAll({ keys: rotated.keys, active: original.active })
  const restored = await countByKey()
  const leftOnDrill = restored[drillKid] ?? 0
  observations.push({
    at: at(),
    what: `rotated back to the configured key: moved ${Object.values(back).reduce((s, x) => s + x.moved, 0)}; ${leftOnDrill} left on the drill key`,
  })
  const passed = onOld === 0 && again === 0 && leftOnDrill === 0
  await finishDrill(run, {
    outcome: passed ? 'passed' : 'failed',
    observations,
    timeToDetectSec: null,
    timeToRecoverSec: Math.round((Date.now() - t0) / 1000),
    notes:
      'Local rehearsal; production rotation needs new key values entered by Ayush (vercel env add).',
  })
  console.log(
    `key_rotation ${passed ? 'passed' : 'FAILED'} (moved ${moved}, on old after ${onOld})`
  )
  return passed
}

async function docToken() {
  const run = await startDrill('doc_token_rotation')
  const mac = (secret: string, message: string) =>
    new Uint8Array(createHmac('sha256', secret).update(message).digest())
  const oldSecret = randomBytes(32).toString('base64url')
  const newSecret = randomBytes(32).toString('base64url')
  const otherSecret = randomBytes(32).toString('base64url')
  const now = Date.now()
  const claims = { lid: randomBytes(16).toString('base64url'), exp: now + 86_400_000 }
  const oldLink = signDocToken(claims, oldSecret, mac)
  const foreign = signDocToken(claims, otherSecret, mac)
  const during = verifyDocToken(oldLink, { current: newSecret, previous: oldSecret }, now, mac).ok
  const afterDrop = verifyDocToken(oldLink, { current: newSecret }, now, mac).ok
  const neither = verifyDocToken(foreign, { current: newSecret, previous: oldSecret }, now, mac).ok
  const fresh = verifyDocToken(
    signDocToken(claims, newSecret, mac),
    { current: newSecret },
    now,
    mac
  ).ok
  const passed = during && !afterDrop && !neither && fresh
  await finishDrill(run, {
    outcome: passed ? 'passed' : 'failed',
    observations: [
      { at: at(), what: `old link during rotation opens: ${during}` },
      { at: at(), what: `old link after the previous secret is dropped opens: ${afterDrop}` },
      { at: at(), what: `link signed with neither secret opens: ${neither}` },
      { at: at(), what: `link signed with the new secret opens: ${fresh}` },
    ],
    timeToDetectSec: null,
    timeToRecoverSec: null,
    notes:
      'Signing and verification exactly as server/documents/links.ts (HMAC-SHA256, current then previous).',
  })
  console.log(`doc_token_rotation ${passed ? 'passed' : 'FAILED'}`)
  return passed
}

const ok = (await tokenKeys()) && (await docToken())
await opsDb.$disconnect()
process.exit(ok ? 0 : 1)
