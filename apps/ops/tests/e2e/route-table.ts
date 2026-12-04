/**
 * The console route table (S02-T07): every static console route with its fixture params, the sidebar item it
 * marks active (null: none) and its template. Shared by routes.spec.ts and one-primary.spec.ts (S02-T09).
 */

export const ENQ = '/enquiries/ENQ-2026-0001'
export const SO = '/orders/SO-0001'
export const ID = '00000000-0000-7000-8000-000000000001'

export type Template = 'T1' | 'T2' | 'T3' | 'T4' | 'T5' | 'T6' | 'T7' | 'T8' | 'T9' | 'T10' | 'X1'

/** [path, active sidebar label (null: none), template]. */
export const CONSOLE: readonly (readonly [string, string | null, Template])[] = [
  ['/today', 'Today', 'T8'],
  ['/review', 'Review', 'T4'],
  // S30: the notification centre's history (board 180).
  ['/notifications', null, 'T1'],
  ['/mail/all', 'Mail', 'T3'],
  ['/mail/needs-you', 'Mail', 'T3'],
  // S05: a thread page is real now (a fixture id is not found); tests/e2e/mail.spec.ts opens real threads.
  ['/mail/clients', 'Mail', 'T3'],
  // S19: the Website folder (board 233's list); a submission page is real (tests/e2e/intake-website.spec.ts).
  ['/mail/website', 'Mail', 'T7'],
  ['/enquiries', 'Enquiries', 'T1'],
  // S08: board 14 is a T1 page; the intake list too. An intake batch page is real now (a fixture id is not found):
  // tests/e2e/intake-review.spec.ts and intake-map-email.spec.ts open real batches under T9.
  ['/enquiries/new', 'Enquiries', 'T1'],
  ['/enquiries/intake', 'Enquiries', 'T1'],
  ['/enquiries/leads', 'Enquiries', 'T1'],
  // S09-T05: a lead page is real now (routes by its L- number; a fixture id is not found): tests/e2e/leads.spec.ts
  // opens real leads under T2.
  [ENQ, 'Enquiries', 'T2'],
  ...[
    'lines',
    'suppliers',
    `suppliers/research/${ID}`,
    'rfqs',
    'rfqs/IH-RFQ-2611-P01',
    'questions',
    'deviations',
    'pricing',
    'quotation/R2',
    'files',
    'activity',
    'tender/timeline',
    'tender/bid',
  ].map((s) => [`${ENQ}/${s}`, 'Enquiries', 'T2'] as const),
  [`${ENQ}/compare`, 'Enquiries', 'T6'],
  [`${ENQ}/quotation`, 'Enquiries', 'T5'],
  ['/quotations', 'Quotations', 'T1'],
  ['/orders', 'Orders', 'T1'],
  ...[
    'confirmation',
    'advance',
    'suppliers',
    'inspection',
    'freight',
    'documents',
    'delivery',
    'invoices',
    'profit',
  ].map((s) => [`${SO}/${s}`, 'Orders', 'T2'] as const),
  [`${SO}/review`, 'Orders', 'T4'],
  ...[
    'collection',
    'failed-inspection',
    'cannot-deliver',
    'client-change',
    'claim',
    'supplier-documents',
  ].map((k) => [`${SO}/exceptions/${k}`, 'Orders', 'X1'] as const),
  ['/money', 'Money', 'T8'],
  ['/money/invoices/INV10001', 'Money', 'X1'],
  [`/money/payments/${ID}`, 'Money', 'T4'],
  ['/money/close/2026-11', 'Money', 'T8'],
  ['/suppliers', 'Suppliers', 'T1'],
  ['/suppliers/new', 'Suppliers', 'T9'],
  // S10: supplier and client profiles are real now (a fixture id is not found): tests/e2e/directory-suppliers.spec.ts
  // and directory-clients.spec.ts open real ones; supplier-onboarding, -vetting and -line-card open the wizard steps.
  ['/clients', 'Clients', 'T1'],
  ['/parts', 'Parts', 'T1'],
  ['/parts/equivalents', 'Parts', 'T7'],
  ['/parts/catalogue-suggestions', 'Parts', 'T1'],
  // S29: the part page is real (a fixture id is not found): tests/e2e/parts.spec.ts opens one from the index.
  ['/reports/overdue', 'Reports', 'T1'],
  ['/reports/winloss', 'Reports', 'T1'],
  ['/reports/pipeline', 'Reports', 'T1'],
  ['/assistant/autopilot', 'Autopilot', 'T7'],
  ['/assistant/guardrails', 'Autopilot', 'T7'],
  ['/assistant/cost', 'Autopilot', 'T7'],
  ['/assistant/learned', 'Autopilot', 'T7'],
  ['/assistant/log', 'Assistant log', 'T1'],
  ['/tasks', null, 'T10'],
  ['/callbacks', null, 'T4'],
  ['/search', null, 'T1'],
  ['/history-import', null, 'T9'],
  // S18: /documents/<id>/share is real (a fixture id is not found): tests/e2e/sharing.spec.ts opens a real one.
  ...[
    '',
    '/company',
    '/bank-accounts',
    '/documents',
    '/team',
    '/notifications',
    '/mailboxes',
    '/sending',
    '/templates',
    '/pricing',
    '/terms',
    '/follow-up',
    '/document-templates',
    '/numbering',
    '/intake',
    '/intake/visitor-emails',
    // S21-T01 (board 237).
    '/intake/cutover',
    '/integrations',
    '/accounting',
    '/privacy',
    // S34-T01.
    '/rules',
    '/tips',
    // S35-T05.
    '/help-content',
  ].map((s) => [`/settings${s}`, 'Settings', 'T7'] as const),
]
