/**
 * Empty states (S35-T02, board 225): one per list page and record tab. Each says what fills the list and offers
 * the one action that starts it. Production copy is the `help_article` row `empty.<key>` (kind empty_state,
 * awaiting the Owner's sign-off); the title and text here are the fallback for tests, the kit and a missing row.
 * The action stays here: it is a route, not copy. Pure.
 */
export type EmptyStateAction =
  | { label: string; href: string }
  /** Opens the Help panel on a how-to (S35-T04). */
  | { label: string; help: string }
  /** Opens the command bar. */
  | { label: string; command: 'search' }
  /** The add-client dialog. */
  | { label: string; dialog: 'add_client' }

export interface EmptyEntry {
  /** The console route the state belongs to (the coverage test checks the page exists and renders it). */
  route: string
  title: string
  text: string
  action: EmptyStateAction | null
  /** A link instead of (or beside) a button, for states that have no action of their own. */
  link?: { label: string; href: string }
  /** Good news (the ok mark): nothing is late, nothing waits. */
  positive?: boolean
  /** What the page file renders for this state when the key is passed through a component prop. */
  marker?: string
}

const IMPORT = '/history-import'

export const EMPTY_KEYS = {
  // ── The ten on board 225 ─────────────────────────────────────────────────────────────────────────────────
  today: {
    route: 'today',
    title: 'Today',
    text: 'Your day starts here: what needs you, what came in, what is late. It fills from your mail as soon as the import finishes.',
    action: { label: 'Open the import', href: IMPORT },
  },
  review_all_clear: {
    route: 'review',
    title: 'Review · all clear',
    text: 'Nothing is waiting for you. Proposals from the Assistant appear here.',
    action: { label: 'Go to Today', href: '/today' },
  },
  mail: {
    route: 'mail/[folder]',
    title: 'Mail',
    text: 'sales@ and purchase@ appear here once connected.',
    action: { label: 'Connect a mailbox', href: '/settings/mailboxes' },
  },
  enquiries: {
    route: 'enquiries',
    title: 'Enquiries',
    text: 'Every client enquiry appears here automatically from sales@ and the website.',
    action: { label: 'Forward an enquiry', help: 'forward-an-enquiry' },
  },
  quotations: {
    route: 'quotations',
    title: 'Quotations',
    text: 'Quotations you send from Operations appear here, with Zoho history after the import.',
    action: { label: 'Open an enquiry', href: '/enquiries' },
  },
  orders: {
    route: 'orders',
    title: 'Orders',
    text: 'Orders appear here when a client PO arrives on a quotation.',
    action: { label: 'See how POs are read', help: 'how-pos-are-read' },
  },
  suppliers: {
    route: 'suppliers',
    title: 'Suppliers',
    text: 'Suppliers appear automatically from purchase@, or when the Assistant finds new ones.',
    action: { label: 'Add a supplier', href: '/suppliers/new' },
  },
  clients: {
    route: 'clients',
    title: 'Clients',
    text: 'Clients appear automatically from your mail and Zoho contacts.',
    action: { label: 'Add a client', dialog: 'add_client' },
  },
  parts: {
    route: 'parts',
    title: 'Parts',
    text: 'Every part number asked for or quoted is remembered here.',
    action: { label: 'Search a part', command: 'search' },
  },
  reports: {
    route: 'reports/winloss',
    title: 'Reports',
    text: 'Reports start when there are a few weeks of enquiries and quotations.',
    action: { label: 'Bring in history', href: IMPORT },
  },

  // ── Enquiry tabs ─────────────────────────────────────────────────────────────────────────────────────────
  enquiry_lines: {
    route: 'enquiries/[ref]/lines',
    title: 'No lines yet',
    text: 'Lines appear when the Assistant reads the client’s email or attachment.',
    action: { label: 'Open the activity', href: '/enquiries/[ref]/activity' },
  },
  enquiry_suppliers: {
    route: 'enquiries/[ref]/suppliers',
    title: 'No lines to find suppliers for',
    text: 'Suppliers are proposed for each trade group once the enquiry has lines.',
    action: { label: 'Open the lines', href: '/enquiries/[ref]/lines' },
  },
  enquiry_rfqs: {
    route: 'enquiries/[ref]/rfqs',
    title: 'No RFQs yet',
    text: 'RFQs are drafted for each trade group once suppliers are chosen.',
    action: { label: 'Group lines and draft RFQs', href: '/enquiries/[ref]/suppliers' },
  },
  enquiry_questions: {
    route: 'enquiries/[ref]/questions',
    title: 'No questions to the client',
    text: 'When a line cannot be sourced until the client answers (trim, scope, connection), ask here: only those lines wait, the rest go to suppliers.',
    action: null,
    link: { label: 'Open the lines', href: '/enquiries/[ref]/lines' },
  },
  enquiry_compare: {
    route: 'enquiries/[ref]/compare',
    title: 'No supplier quotes yet',
    text: 'Quotes appear here side by side as suppliers reply to the RFQs.',
    action: { label: 'Open the RFQs', href: '/enquiries/[ref]/rfqs' },
  },
  enquiry_deviations: {
    route: 'enquiries/[ref]/deviations',
    title: 'No deviations',
    text: 'Deviations appear when an offer differs from what the client asked for.',
    action: null,
    link: { label: 'Open Compare', href: '/enquiries/[ref]/compare' },
  },

  enquiry_follow_up: {
    route: 'enquiries/[ref]/activity',
    title: 'No quotation sent yet',
    text: 'Follow-up starts once a quotation has been sent to the client.',
    action: { label: 'Open the quotation', href: '/enquiries/[ref]/quotation' },
  },

  // ── Order tabs (rendered by OrderTabEmpty) ─────────────────────────────────────────────────────────────────
  order_confirmation: {
    route: 'orders/[ref]/confirmation',
    title: 'Nothing to confirm yet',
    text: 'The order acknowledgement and the proforma are drafted when the order is reviewed.',
    action: { label: 'Review the order', href: '/orders/[ref]/review' },
    marker: 'tab="confirmation"',
  },
  order_advance: {
    route: 'orders/[ref]/advance',
    title: 'No advance requested yet',
    text: 'The advance request, the client’s payment and its match to the bank appear here once the proforma is sent.',
    action: { label: 'Open confirmation', href: '/orders/[ref]/confirmation' },
    marker: 'tab="advance"',
  },
  order_suppliers: {
    route: 'orders/[ref]/suppliers',
    title: 'No supplier POs yet',
    text: 'Supplier POs are drafted from the selected quotes and held until the advance is received.',
    action: { label: 'Open the advance', href: '/orders/[ref]/advance' },
    marker: 'tab="suppliers"',
  },
  order_inspection: {
    route: 'orders/[ref]/inspection',
    title: 'No inspection booked',
    text: 'Inspection bookings and reports appear here when the order needs a third-party inspection.',
    action: null,
    link: { label: 'Open supplier POs', href: '/orders/[ref]/suppliers' },
    marker: 'tab="inspection"',
  },
  order_freight: {
    route: 'orders/[ref]/freight',
    title: 'No freight yet',
    text: 'Freight quotes and the booking appear here when the goods are ready.',
    action: null,
    link: { label: 'Open supplier POs', href: '/orders/[ref]/suppliers' },
    marker: 'tab="freight"',
  },
  order_documents: {
    route: 'orders/[ref]/documents',
    title: 'No shipping documents yet',
    text: 'The documents the client asked for are tracked here, with what is still missing.',
    action: null,
    link: { label: 'Open freight', href: '/orders/[ref]/freight' },
    marker: 'tab="documents"',
  },
  order_delivery: {
    route: 'orders/[ref]/delivery',
    title: 'Not delivered yet',
    text: 'Delivery, the client’s receipt and any claim appear here once the goods ship.',
    action: null,
    link: { label: 'Open freight', href: '/orders/[ref]/freight' },
    marker: 'tab="delivery"',
  },
  order_invoices: {
    route: 'orders/[ref]/invoices',
    title: 'No invoices yet',
    text: 'Tax invoices and payments against this order appear here after delivery.',
    action: null,
    link: { label: 'Open delivery', href: '/orders/[ref]/delivery' },
    marker: 'tab="invoices"',
  },
  order_profit: {
    route: 'orders/[ref]/profit',
    title: 'No costs recorded yet',
    text: 'Revenue, costs and the margin as earned appear here as costs are recorded.',
    action: null,
    link: { label: 'Open supplier POs', href: '/orders/[ref]/suppliers' },
    marker: 'tab="profit"',
  },

  // ── Work lists ───────────────────────────────────────────────────────────────────────────────────────────

  callbacks: {
    route: 'callbacks',
    title: 'No call-backs waiting',
    text: 'Call-back requests from the website and your mail appear here.',
    action: { label: 'Go to Today', href: '/today' },
    positive: true,
  },
  leads: {
    route: 'enquiries/leads',
    title: 'No leads yet',
    text: 'Leads appear when someone asks a question that is not yet an enquiry.',
    action: { label: 'Open the website inbox', href: '/mail/website' },
  },
  intake: {
    route: 'enquiries/intake',
    title: 'Nothing waiting',
    text: 'Files you drop here, and enquiries read from mail, queue here until a person confirms their lines.',
    action: { label: 'Forward an enquiry', help: 'forward-an-enquiry' },
  },

  notifications: {
    route: 'notifications',
    title: 'No notifications',
    text: 'Alerts about late replies, failed sends and things only you can decide appear here.',
    action: { label: 'Notification settings', href: '/settings/notifications' },
    positive: true,
  },
  overdue: {
    route: 'reports/overdue',
    title: 'Nothing is overdue',
    text: 'Everything is within its time. New items appear here when a reply, quotation, call-back or invoice runs late.',
    action: { label: 'Go to Today', href: '/today' },
    positive: true,
  },

  // ── Assistant ────────────────────────────────────────────────────────────────────────────────────────────
  assistant_log: {
    route: 'assistant/log',
    title: 'No Assistant actions yet',
    text: 'Every action the Assistant takes is recorded here and cannot be edited.',
    action: { label: 'Open Autopilot', href: '/assistant/autopilot' },
  },
  assistant_learned: {
    route: 'assistant/learned',
    title: 'Nothing learned yet',
    text: 'What the Assistant learns from your edits and decisions appears here for you to keep or undo.',
    action: { label: 'Open Review', href: '/review' },
  },
} as const satisfies Record<string, EmptyEntry>

export type EmptyKey = keyof typeof EMPTY_KEYS

export const EMPTY_KEY_LIST = Object.keys(EMPTY_KEYS) as EmptyKey[]

/** The help_article slug that holds a state's copy. */
export const emptySlug = (key: EmptyKey): string => `empty.${key}`

/** Fill `[ref]`-style placeholders in an action's route. A missing value leaves the route unusable: callers on
 *  record pages always pass it. */
export function fillRoute(href: string, vars: Readonly<Record<string, string>>): string {
  return href.replace(/\[(\w+)\]/g, (m, k: string) =>
    vars[k] !== undefined ? encodeURIComponent(vars[k]) : m
  )
}

/** The copy a page shows: the Owner's `help_article` row when there is one, else the registry's fallback. */
export function emptyCopy(
  key: EmptyKey,
  row: { title: string; body: string } | null | undefined
): { title: string; text: string; fromDb: boolean } {
  const e = EMPTY_KEYS[key]
  return row
    ? { title: row.title, text: row.body, fromDb: true }
    : { title: e.title, text: e.text, fromDb: false }
}
