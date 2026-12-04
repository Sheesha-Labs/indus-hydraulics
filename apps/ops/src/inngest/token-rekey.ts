import { ENCRYPTED_COLUMNS } from '../lib/crypto-registry'
import { REKEY_REQUESTED, rekeyColumn, writeRekeyReceipt } from '../server/privacy/rekey'
import { defineOpsFunction } from './define'

/**
 * ops.token.rekey (S34-T06): `ops/security.rekey.requested` { requestedById } after the Owner adds a key and makes
 * it active. One step per sealed column; a receipt with counts. One at a time; runs while paused (it changes no
 * behaviour, only how secrets are stored).
 */
export const tokenRekey = defineOpsFunction(
  {
    id: 'ops.token.rekey',
    lane: 'bulk',
    perKey: { key: '"rekey"', limit: 1 },
    retries: 2,
    pause: 'exempt',
  },
  { event: REKEY_REQUESTED },
  async ({ step }) => {
    const byColumn: Record<string, { moved: number; remaining: number }> = {}
    for (const c of ENCRYPTED_COLUMNS)
      byColumn[c.key] = await step.run(`rekey-${c.key}`, () => rekeyColumn(c))
    await step.run('receipt', () => writeRekeyReceipt(byColumn))
    return byColumn
  }
)
