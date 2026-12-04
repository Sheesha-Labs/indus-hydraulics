import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

/**
 * S34-T05 (board 219): every settings action is the Owner's unless it is on this list. A static sweep over
 * app/(console)/settings/** /actions: each defineAction names its roles, and only the listed ones admit a Helper
 * (the handler then checks the Helper's own toggle where the board says so).
 */
const HELPER_ALLOWED = new Set([
  // Their own account: profile, devices, password, backup codes, notifications and push.
  'profile.update',
  'sessions.sign_out_device',
  'sessions.sign_out_everywhere',
  'security.change_password',
  'security.regenerate_backup_codes',
  'notifications.preferences.save',
  'notifications.push.subscribe',
  'notifications.push.revoke',
  'settings.reset_tips',
  // Connecting their own mailbox (board 85: the Owner confirms access in the mailbox flow).
  'mailbox.connect.start',
  'mailbox.connect.confirm',
  // Cutover and intake runbook steps (board 237: the Helper may run them; the switch itself is guarded there).
  'cutover.step_status',
  'cutover.rollback_intake',
  'cutover.replay',
  'cutover.switch_intake',
  'cutover.verify_intake_test',
  'intake.send_test',
  'intake.test_status',
  // Checks that change nothing.
  'numbering.check',
  'settings.templates.save', // supplier templates with canSendSupplierMail (checked in the handler)
  'settings.templates.learn', // same rule
  'settings.integrations.fx_fetch', // a check: no change
  'settings.integrations.anthropic_check', // a check: no change
])

const ROOT = resolve(import.meta.dirname, '(console)', 'settings')
function files(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n)
    return statSync(p).isDirectory()
      ? files(p)
      : /actions\/[^/]+\.ts$/.test(p) && !p.endsWith('.test.ts')
        ? [p]
        : []
  })
}

describe('settings actions · Owner by default', () => {
  const blocks = files(ROOT).flatMap((f) => {
    const src = readFileSync(f, 'utf8')
    return [...src.matchAll(/defineAction\(\{\s*name: '([^']+)'[\s\S]*?roles: \[([^\]]*)\]/g)].map(
      (m) => ({
        file: relative(ROOT, f),
        name: m[1]!,
        roles: m[2]!.replace(/['\s]/g, '').split(',').filter(Boolean),
      })
    )
  })

  it('finds the settings actions', () => {
    expect(blocks.length).toBeGreaterThan(10)
  })

  it('admits a Helper only where listed', () => {
    for (const b of blocks)
      expect({ name: b.name, helper: b.roles.includes('helper') }).toEqual({
        name: b.name,
        helper: HELPER_ALLOWED.has(b.name),
      })
  })
})
