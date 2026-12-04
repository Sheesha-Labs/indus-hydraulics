import 'server-only'
import { createClient } from '@supabase/supabase-js'
import { env } from '../../lib/env'
import type { SourceObject } from './plan'

/**
 * S37-T04 · the two storage operations the weekly copy needs and the console never does: list a bucket page by page
 * (List V2, flat keys, a cursor) and a server-side copy into ops-backup (`copy` with `destinationBucket`: no bytes
 * pass through the function, so a large file is never held in memory).
 */
export interface BackupStorage {
  listPage(
    bucket: string,
    cursor: string | null,
    limit: number
  ): Promise<{ objects: SourceObject[]; next: string | null }>
  copy(
    fromBucket: string,
    fromPath: string,
    toBucket: string,
    toPath: string
  ): Promise<'copied' | 'exists'>
  remove(bucket: string, paths: readonly string[]): Promise<void>
}

let override: BackupStorage | null = null
export function setBackupStorageForTests(s: BackupStorage | null): void {
  override = s
}

export function backupStorage(): BackupStorage {
  if (override) return override
  const e = env()
  if (!e.SUPABASE_URL || !e.SUPABASE_SECRET_KEY)
    throw new Error('backup: Supabase Storage is not configured')
  const client = createClient(e.SUPABASE_URL, e.SUPABASE_SECRET_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  })
  return {
    async listPage(bucket, cursor, limit) {
      const { data, error } = await client.storage.from(bucket).listV2({
        limit,
        ...(cursor ? { cursor } : {}),
        with_delimiter: false,
      })
      if (error || !data) throw new Error(`backup: list failed (${bucket})`)
      return {
        objects: data.objects.map((o) => ({
          path: o.key ?? o.name,
          etag: (o.metadata?.eTag ?? '').replace(/"/g, ''),
          size: o.metadata?.size ?? 0,
        })),
        next: data.hasNext ? (data.nextCursor ?? null) : null,
      }
    },
    async copy(fromBucket, fromPath, toBucket, toPath) {
      const { error } = await client.storage
        .from(fromBucket)
        .copy(fromPath, toPath, { destinationBucket: toBucket })
      if (!error) return 'copied'
      if (/exists|duplicate/i.test(error.message)) return 'exists'
      throw new Error(`backup: copy failed (${fromBucket})`)
    },
    async remove(bucket, paths) {
      if (!paths.length) return
      const { error } = await client.storage.from(bucket).remove([...paths])
      if (error) throw new Error(`backup: remove failed (${bucket})`)
    },
  }
}
