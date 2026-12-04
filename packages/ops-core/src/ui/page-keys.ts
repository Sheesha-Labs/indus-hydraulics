/**
 * Page keys (S35-T04): every console route maps to one key, so help articles, empty states and tips can say
 * which page they belong to ("On this page"). Patterns are Ops paths (no /admin prefix); `[x]` is one segment,
 * `[...x]` the rest. First match wins, so specific patterns come first. Pure.
 */
const PATTERNS: ReadonlyArray<readonly [string, string]> = [
  ['today', 'today'],
  ['review', 'review'],
  ['review/[kind]/[ref]', 'review'],
  ['mail', 'mail'],
  ['mail/website', 'mail.website'],
  ['mail/website/[id]', 'mail.website'],
  ['mail/[folder]', 'mail'],
  ['mail/[folder]/[threadId]', 'mail.thread'],
  ['mail/[folder]/[threadId]/read-lines', 'mail.thread'],
  ['enquiries', 'enquiries'],
  ['enquiries/new', 'enquiries.new'],
  ['enquiries/intake', 'enquiries.intake'],
  ['enquiries/intake/[...rest]', 'enquiries.intake'],
  ['enquiries/leads', 'leads'],
  ['enquiries/leads/[ref]', 'lead'],
  ['enquiries/leads/[ref]/[tab]', 'lead'],
  ['enquiries/[ref]', 'enquiry.overview'],
  ['enquiries/[ref]/lines', 'enquiry.lines'],
  ['enquiries/[ref]/suppliers', 'enquiry.suppliers'],
  ['enquiries/[ref]/suppliers/[...rest]', 'enquiry.suppliers'],
  ['enquiries/[ref]/rfqs', 'enquiry.rfqs'],
  ['enquiries/[ref]/rfqs/[...rest]', 'enquiry.rfqs'],
  ['enquiries/[ref]/questions', 'enquiry.questions'],
  ['enquiries/[ref]/compare', 'enquiry.compare'],
  ['enquiries/[ref]/compare/[...rest]', 'enquiry.compare'],
  ['enquiries/[ref]/deviations', 'enquiry.deviations'],
  ['enquiries/[ref]/pricing', 'enquiry.pricing'],
  ['enquiries/[ref]/quotation', 'enquiry.quotation'],
  ['enquiries/[ref]/quotation/[rev]', 'enquiry.quotation'],
  ['enquiries/[ref]/files', 'enquiry.files'],
  ['enquiries/[ref]/activity', 'enquiry.activity'],
  ['enquiries/[ref]/link', 'enquiry.overview'],
  ['enquiries/[ref]/tender/[section]', 'enquiry.tender'],
  ['quotations', 'quotations'],
  ['quotations/[no]', 'quotation'],
  ['orders', 'orders'],
  ['orders/[ref]', 'order.overview'],
  ['orders/[ref]/[tab]', 'order.tab'],
  ['orders/[ref]/exceptions/[kind]', 'order.tab'],
  ['money', 'money'],
  ['money/[...rest]', 'money'],
  ['suppliers', 'suppliers'],
  ['suppliers/new/[...rest]', 'suppliers.new'],
  ['suppliers/new', 'suppliers.new'],
  ['suppliers/[id]', 'supplier'],
  ['suppliers/[id]/[...rest]', 'supplier'],
  ['clients', 'clients'],
  ['clients/[id]', 'client'],
  ['parts', 'parts'],
  ['parts/[...rest]', 'parts'],
  ['reports', 'reports'],
  ['reports/[report]', 'reports'],
  ['assistant/autopilot', 'assistant.autopilot'],
  ['assistant/[page]', 'assistant'],
  ['tasks', 'tasks'],
  ['callbacks', 'callbacks'],
  ['notifications', 'notifications'],
  ['search', 'search'],
  ['history-import', 'history_import'],
  ['history-import/[...rest]', 'history_import'],
  ['settings', 'settings'],
  ['settings/mailboxes', 'settings.mailboxes'],
  ['settings/[...rest]', 'settings'],
  ['why/[id]', 'why'],
  ['documents/[...rest]', 'documents'],
]

/** The keys "On this page" can show; every one should have at least one how-to (S35-T05 coverage). */
export const PAGE_KEYS: readonly string[] = [...new Set(PATTERNS.map(([, k]) => k))]

function matches(pattern: string, segments: readonly string[]): boolean {
  const p = pattern.split('/')
  for (let i = 0; i < p.length; i++) {
    const part = p[i]!
    if (part.startsWith('[...')) return segments.length > i
    if (i >= segments.length) return false
    if (!part.startsWith('[') && part !== segments[i]) return false
  }
  return p.length === segments.length
}

/** The page key for a pathname ("/enquiries/ENQ-2026-0419/rfqs" → "enquiry.rfqs"); null for an unknown path. */
export function pageKeyFor(pathname: string): string | null {
  const segments = pathname.split('?')[0]!.split('/').filter(Boolean)
  if (!segments.length) return 'today'
  for (const [pattern, key] of PATTERNS) if (matches(pattern, segments)) return key
  return null
}
