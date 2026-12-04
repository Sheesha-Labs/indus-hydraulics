import { readdirSync, statSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import { describe, expect, it } from 'vitest'
import { CONSOLE } from '../../tests/e2e/route-table'

/**
 * S37-T03 · every console page in the app tree is in the e2e route table (axe, one-primary, skip link and the
 * sidebar checks walk that table), or is listed below with the spec that opens a real record of it. A new page fails
 * here until it is placed.
 */
const APP = join(import.meta.dir, '(console)')

/** Pages opened with real records by their own specs (a fixture id would only show not-found). */
const OPENED_ELSEWHERE: Record<string, string> = {
  '/': 'redirects to /today',
  '/why/[evidenceId]': 'why-drawer.spec.ts',
  '/clients/[id]': 'directory-clients.spec.ts',
  '/suppliers/[id]': 'directory-suppliers.spec.ts',
  '/suppliers/[id]/[section]': 'directory-suppliers.spec.ts',
  '/suppliers/[id]/bank-change/[accountId]': 'supplier-trust.spec.ts',
  '/suppliers/[id]/block': 'supplier-trust.spec.ts',
  '/suppliers/[id]/promote': 'supplier-onboarding.spec.ts',
  '/suppliers/new/[[...step]]': 'supplier-onboarding.spec.ts',
  '/documents/[id]/share': 'sharing.spec.ts',
  '/enquiries/[ref]/compare/quotes/[quoteId]': 'capture.spec.ts',
  '/enquiries/[ref]/compare/states': 'compare.spec.ts',
  '/enquiries/[ref]/compare/validity': 'supplier-hold.spec.ts',
  '/enquiries/[ref]/link': 'record-ops.spec.ts',
  '/enquiries/[ref]/rfqs/[rfqRef]/[supplierId]': 'rfq-recipient.spec.ts',
  '/enquiries/intake/[batchId]': 'intake-review.spec.ts',
  '/enquiries/intake/[batchId]/map': 'intake-map-email.spec.ts',
  '/enquiries/intake/[batchId]/match': 'intake-review.spec.ts',
  '/enquiries/leads/[ref]': 'leads.spec.ts',
  '/enquiries/leads/[ref]/activity': 'leads.spec.ts',
  '/enquiries/leads/[ref]/documents': 'leads.spec.ts',
  '/enquiries/leads/[ref]/notes': 'leads.spec.ts',
  '/mail/[folder]/[threadId]': 'mail.spec.ts',
  '/mail/[folder]/[threadId]/read-lines': 'capture.spec.ts',
  '/mail/website/[submissionId]': 'intake-website.spec.ts',
  '/mail': 'redirects to /mail/all',
  '/reports': 'redirects to /reports/overdue',
  '/parts/[partId]': 'parts.spec.ts',
  '/parts/catalogue-match/[id]': 'parts.spec.ts',
  '/quotations/[no]': 'quotations.spec.ts',
  '/review/quotation/[ref]': 'send-quotation.spec.ts',
  '/review/quotes/[ref]': 'capture.spec.ts',
  '/settings/document-templates/[kind]': 'document-templates.spec.ts',
  '/settings/privacy/exports/[id]': 'privacy.spec.ts',
  '/orders/[ref]': 'orders.spec.ts',
  '/enquiries/[ref]/quotation/[rev]': 'route table (quotation/R2)',
  '/enquiries/[ref]/tender/[section]': 'route table (tender/timeline, tender/bid)',
  '/history-import/[[...step]]': 'route table (/history-import)',
  '/_kit/templates': 'kit, never in production',
  '/_kit/templates/[t]': 'kit, never in production',
  '/_kit/surfaces/toasts': 'kit, never in production',
}

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name)
    if (statSync(p).isDirectory()) walk(p, out)
    else if (name === 'page.tsx') out.push(p)
  }
  return out
}

const PAGES = walk(APP)
  .filter(
    (f) =>
      !relative(APP, f)
        .split(sep)
        .some((s) => s.startsWith('@'))
  )
  .map((f) => {
    const kept = relative(APP, f)
      .split(sep)
      .slice(0, -1)
      .map((s) => decodeURIComponent(s))
      .filter((s) => !/^\(.*\)$/.test(s))
    return '/' + kept.join('/')
  })

function matcher(pattern: string): RegExp {
  const body = pattern
    .split('/')
    .map((s) =>
      s.startsWith('[[...')
        ? '(?:/.*)?'
        : s.startsWith('[...')
          ? '/.+'
          : s.startsWith('[')
            ? '/[^/]+'
            : s
              ? `/${s.replace(/[.*+?^${}()|\\]/g, '\\$&')}`
              : ''
    )
    .join('')
  return new RegExp(`^${body}$`)
}

describe('route inventory (S37-T03)', () => {
  it('finds the console pages', () => {
    expect(PAGES.length).toBeGreaterThan(100)
  })

  it('every console page is in the route table or opened by a named spec', () => {
    const paths = CONSOLE.map(([p]) => p.split('?')[0]!)
    const missing = PAGES.filter(
      (pattern) => !(pattern in OPENED_ELSEWHERE) && !paths.some((p) => matcher(pattern).test(p))
    )
    expect(missing).toEqual([])
  })
})
