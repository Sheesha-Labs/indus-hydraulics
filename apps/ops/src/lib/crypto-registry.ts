// Every sealed column (S34-T06, §4.11): the table, the row key, how the sealed value is stored, and the additional
// data it was sealed with. The re-key job walks this list; crypto-registry.test.ts fails when a Prisma field ending
// in "Enc" (or another sealed column) is missing. Values are never logged.
import { additionalData, sha256Hex } from './crypto'

export interface EncryptedColumn {
  key: string
  table: string
  idColumn: string
  column: string
  /** bytes: the sealed string stored as UTF-8 bytea; text: stored as text. */
  storage: 'bytes' | 'text'
  /** Extra columns the additional data needs. */
  extra?: readonly string[]
  /** A column that records the key id beside the value (kept in step). */
  keyIdColumn?: string
  /** SQL filter for rows that hold this kind of value. */
  where?: string
  aad: (row: Record<string, string>) => string
}

export const ENCRYPTED_COLUMNS: readonly EncryptedColumn[] = [
  {
    key: 'user.totp',
    table: 'user',
    idColumn: 'id',
    column: 'totpSecretEnc',
    storage: 'bytes',
    aad: (r) => additionalData('totp', r.id!),
  },
  {
    key: 'zoho.tokens',
    table: 'integration_connection',
    idColumn: 'provider',
    column: 'tokensEnc',
    storage: 'bytes',
    where: `provider = 'zoho_books'`,
    aad: () => additionalData('zoho_books', 'zoho_books'),
  },
  {
    key: 'gmail.refresh',
    table: 'mailbox',
    idColumn: 'id',
    column: 'refreshTokenEnc',
    storage: 'bytes',
    keyIdColumn: 'tokenKeyId',
    aad: (r) => additionalData('gmail-refresh', r.id!),
  },
  {
    key: 'gmail.access',
    table: 'mailbox',
    idColumn: 'id',
    column: 'accessTokenEnc',
    storage: 'bytes',
    aad: (r) => additionalData('gmail-access', r.id!),
  },
  {
    key: 'supplier.iban',
    table: 'supplier_bank_account',
    idColumn: 'id',
    column: 'ibanEnc',
    storage: 'bytes',
    extra: ['supplierId'],
    aad: (r) => additionalData('supplier_iban', r.supplierId!),
  },
  {
    key: 'push.p256dh',
    table: 'push_subscription',
    idColumn: 'id',
    column: 'p256dh',
    storage: 'text',
    extra: ['endpoint'],
    aad: (r) => additionalData('push_subscription.keys', sha256Hex(r.endpoint!)),
  },
  {
    key: 'push.auth',
    table: 'push_subscription',
    idColumn: 'id',
    column: 'auth',
    storage: 'text',
    extra: ['endpoint'],
    aad: (r) => additionalData('push_subscription.keys', sha256Hex(r.endpoint!)),
  },
]

/** Sealed columns deliberately not re-keyed, with why. */
export const NOT_REKEYED: Readonly<Record<string, string>> = {
  'oauth_state.codeVerifierEnc': 'lives minutes; expires before a rotation completes',
}
