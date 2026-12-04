import { describe, expect, it } from 'vitest'
import { VOLUME, volumeSeedRefusal } from './seed-volume'

describe('seed-volume (S37-T02)', () => {
  it('runs on a local database only, with no override', () => {
    expect(
      volumeSeedRefusal('postgresql://postgres:postgres@localhost:54329/ops_volume')
    ).toBeNull()
    expect(volumeSeedRefusal('postgresql://u:p@127.0.0.1/ops')).toBeNull()
    expect(volumeSeedRefusal(undefined)).toBe('DATABASE_URL is not set')
    expect(volumeSeedRefusal('postgresql://u:p@db.example.com:5432/postgres')).toMatch(
      /local database only/
    )
    expect(volumeSeedRefusal('postgresql://u:p@localhost/x?host=db.example.com')).toMatch(/host=/)
    expect(volumeSeedRefusal('not a url')).toBe('DATABASE_URL does not parse')
  })

  it('targets about two years of Indus scale', () => {
    expect(VOLUME.enquiries * VOLUME.linesPerEnquiry).toBe(60_000)
    expect(VOLUME.threads * VOLUME.messagesPerThread).toBe(80_000)
    expect(VOLUME.activity).toBe(150_000)
  })
})
