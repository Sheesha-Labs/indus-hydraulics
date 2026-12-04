import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { describe, expect, it } from 'vitest'

/**
 * S36-T03 (ADR-07): only sendOnce calls Gmail's messages.send, and reconcile never imports it — a send that may
 * or may not have gone is never sent again by code. Every retry is a person's click and a new outbound row.
 */
const SRC = join(import.meta.dir, '..', '..')

function files(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name)
    if (statSync(p).isDirectory()) files(p, out)
    else if (/\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name) && !p.includes('/testing/'))
      out.push(p)
  }
  return out
}

describe('one place sends', () => {
  it('messages.send is called only in send-once.ts', () => {
    const callers = files(SRC)
      .filter((p) => /\.messages\.send\(/.test(readFileSync(p, 'utf8')))
      .map((p) => relative(SRC, p))
      // The Gmail client defines the method; it is not a caller.
      .filter((p) => p !== 'server/gmail/client.ts')
    expect(callers).toEqual(['server/mail-send/send-once.ts'])
  })

  it('reconcile never imports sendOnce', () => {
    const src = readFileSync(join(SRC, 'server/mail-send/reconcile.ts'), 'utf8')
    // It may read the sent counter from send-once; it never calls the send.
    expect(src).not.toMatch(/\bsendOnce\b/)
  })
})
