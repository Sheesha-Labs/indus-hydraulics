import { describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
vi.mock('@indus/ops-db', () => ({ opsDb: {} }))

const { notifyKey, resolverFor, RESOLVERS } = await import('./resolvers')
type Resolver = import('./resolvers').Resolver
const ask = (r: Resolver, subject: string) => r.isResolved({} as never, subject, new Date())

const ID = '01938a52-7c4e-7aa0-9b1e-0123456789ab'

describe('notification resolvers registry', () => {
  it('round-trips every family: the key a call site writes is the key the sweep parses', () => {
    for (const name of Object.keys(RESOLVERS) as Array<keyof typeof RESOLVERS>) {
      const key = notifyKey(name, ID)
      const hit = resolverFor(key)
      expect(hit?.name, name).toBe(name)
      expect(hit?.subject).toBe('exact' in RESOLVERS[name] ? '' : ID)
    }
  })

  it('keeps the stored key formats raised before S30', () => {
    expect(notifyKey('po_received', ID)).toBe(`po:${ID}`)
    expect(notifyKey('assistant_paused')).toBe('assistant_paused')
    expect(notifyKey('mailbox_disconnected', ID)).toBe(`mailbox_disconnected:${ID}`)
    expect(notifyKey('budget_80', '2026-12')).toBe('budget80:2026-12')
    expect(notifyKey('zoho_disconnected')).toBe('zoho-disconnected')
  })

  it('reads a stage or threshold suffix as part of the subject', () => {
    expect(resolverFor(`callback:${ID}:reminder`)).toMatchObject({
      name: 'callback',
      subject: `${ID}:reminder`,
    })
    expect(resolverFor(`company-doc:${ID}:30`)?.name).toBe('company_document')
  })

  it('leaves keys only a person resolves alone', () => {
    expect(resolverFor(`draft-kept:${ID}:2`)).toBeNull()
    expect(resolverFor('cutover:intake:signoff')).toBeNull()
  })

  it('answers false for a subject that is not an id, without asking the database', async () => {
    expect(await ask(RESOLVERS.po_received, 'not-an-id')).toBe(false)
    expect(await ask(RESOLVERS.task_due, '')).toBe(false)
    expect(await ask(RESOLVERS.budget_80, '2020-01')).toBe(true)
  })
})
