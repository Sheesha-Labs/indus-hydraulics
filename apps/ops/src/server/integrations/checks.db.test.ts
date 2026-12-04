import { afterAll, describe, expect, it, vi } from 'vitest'
import { opsDb } from '@indus/ops-db'
import { localDatabaseUrl } from '../mail-send/testing/fixture'

/** The Anthropic check lists models (no tokens) and records the outcome on the provider row (S34-T05). */
const DB_URL = localDatabaseUrl()
vi.mock('@sentry/nextjs', () => ({ captureException: () => undefined, withScope: () => undefined }))
vi.mock('../../inngest/emit', () => ({ emitEvent: async () => true }))
const { checkAnthropic } = await import('./checks')

describe.skipIf(!DB_URL)('anthropic check · local database', () => {
  afterAll(async () => {
    await opsDb.integrationConnection
      .deleteMany({ where: { provider: 'anthropic' } })
      .catch(() => undefined)
    await opsDb.$disconnect()
  })
  it('records ok and error without spending tokens', async () => {
    const list = vi.fn(async () => ({ data: [] }))
    expect((await checkAnthropic({ list })).ok).toBe(true)
    expect(list).toHaveBeenCalledTimes(1)
    expect(
      (await opsDb.integrationConnection.findUniqueOrThrow({ where: { provider: 'anthropic' } }))
        .status
    ).toBe('connected')
    const failing = vi.fn(async () => {
      throw Object.assign(new Error('nope'), { status: 401 })
    })
    expect(await checkAnthropic({ list: failing })).toMatchObject({
      ok: false,
      message: 'The API answered 401',
    })
    expect(
      (await opsDb.integrationConnection.findUniqueOrThrow({ where: { provider: 'anthropic' } }))
        .status
    ).toBe('error')
  })
})
