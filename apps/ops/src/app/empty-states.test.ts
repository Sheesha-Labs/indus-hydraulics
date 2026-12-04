import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { EMPTY_KEYS, EMPTY_KEY_LIST, emptySlug, type EmptyEntry } from '@indus/ops-core'
import { describe, expect, it } from 'vitest'

/**
 * S35-T02 coverage (board 225): every main list page has an empty state from the registry, every registry
 * state is rendered by its page (or a component the page uses) and has its help_article seed row, so a new list
 * page without an empty state, or a key nobody renders, fails the build.
 */
const SRC = join(import.meta.dir, '..')
const CONSOLE = join(SRC, 'app', '(console)')
const MIGRATIONS = join(SRC, '..', '..', '..', 'packages', 'ops-db', 'migrations')

/** The list pages that must say what fills them (T1 lists and work queues). */
const REQUIRED = [
  'today',
  'review',
  'mail/[folder]',
  'enquiries',
  'enquiries/leads',
  'enquiries/intake',
  'quotations',
  'orders',
  'suppliers',
  'clients',
  'parts',
  'callbacks',
  'notifications',
  'reports/overdue',
  'reports/winloss',
  'reports/pipeline',
  'assistant/log',
  'assistant/learned',
]

function files(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name)
    if (statSync(p).isDirectory()) files(p, out)
    else if (/\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name)) out.push(p)
  }
  return out
}

const SOURCE = files(SRC).map((p) => readFileSync(p, 'utf8'))
const SEEDS = readdirSync(MIGRATIONS)
  .filter((f) => f.endsWith('.sql'))
  .map((f) => readFileSync(join(MIGRATIONS, f), 'utf8'))
  .join('\n')

describe('empty states cover the console (S35-T02)', () => {
  it('every required list page has at least one registry state', () => {
    const routes = new Set<string>(EMPTY_KEY_LIST.map((k) => EMPTY_KEYS[k].route))
    for (const r of REQUIRED) {
      const own = readFileSync(join(CONSOLE, r, 'page.tsx'), 'utf8')
      expect(routes.has(r) || own.includes('<ListEmpty k="'), r).toBe(true)
    }
  })

  it('every state belongs to a real page and is rendered somewhere', () => {
    for (const k of EMPTY_KEY_LIST) {
      const e: EmptyEntry = EMPTY_KEYS[k]
      const page = join(CONSOLE, e.route, 'page.tsx')
      expect(statSync(page, { throwIfNoEntry: false })?.isFile(), `${k}: ${e.route}/page.tsx`).toBe(
        true
      )
      const rendered = e.marker
        ? readFileSync(page, 'utf8').includes(e.marker)
        : SOURCE.some((s) => s.includes(`k="${k}"`))
      expect(rendered, `${k} is rendered`).toBe(true)
    }
  })

  it('every state has its help_article seed row', () => {
    for (const k of EMPTY_KEY_LIST)
      expect(SEEDS.includes(`'${emptySlug(k)}', 'empty'`), k).toBe(true)
  })
})
