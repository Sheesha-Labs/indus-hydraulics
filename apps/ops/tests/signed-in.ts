import { TIP_KEYS } from '@indus/ops-core'
import { opsDb } from '@indus/ops-db'
import { test as base, expect, type APIRequestContext } from '@playwright/test'

/**
 * `signedInAs('owner' | 'helper')`: a session through the test provider (`ops-test`, OPS_E2E_AUTH=1, never in
 * production) for the demo users `packages/ops-db/src/seed.ts` creates with SEED_DEMO=1. A failed sign-in
 * fails the test: a signed-in suite that skips itself proves nothing.
 *
 * S35-T03: the guided tips are marked dismissed for the user, so a first-day tip never sits over a control
 * another spec clicks. The tips spec passes `{ tips: true }` to see them.
 */
export const DEMO_EMAILS = {
  owner: process.env.OPS_E2E_OWNER_EMAIL ?? 'owner@example.test',
  helper: process.env.OPS_E2E_HELPER_EMAIL ?? 'helper@example.test',
} as const

export type DemoUser = keyof typeof DEMO_EMAILS

async function dismissAllTips(email: string) {
  const user = await opsDb.user.findFirst({ where: { email }, select: { id: true } })
  if (!user) return
  await opsDb.tipState.createMany({
    data: TIP_KEYS.map((tipKey) => ({ userId: user.id, tipKey })),
    skipDuplicates: true,
  })
}

export async function signInByEmail(
  request: APIRequestContext,
  email: string,
  opts: { tips?: boolean } = {}
) {
  if (!opts.tips) await dismissAllTips(email)
  const { csrfToken } = (await (await request.get('/api/auth/csrf')).json()) as {
    csrfToken: string
  }
  return request.post('/api/auth/callback/ops-test', {
    form: { csrfToken, email },
    maxRedirects: 0,
  })
}

export const test = base.extend<{
  signedInAs: (who: DemoUser, opts?: { tips?: boolean }) => Promise<void>
}>({
  // Playwright's fixture callback, named `provide` so the React hooks lint does not read it as `use()`.
  signedInAs: async ({ page }, provide) => {
    await provide(async (who, opts) => {
      const res = await signInByEmail(page.context().request, DEMO_EMAILS[who], opts)
      expect(res.status(), `sign-in as ${who}`).toBe(302)
      expect(res.headers()['location'] ?? '', `sign-in as ${who}`).not.toContain('error=')
    })
  },
})

export { expect }
