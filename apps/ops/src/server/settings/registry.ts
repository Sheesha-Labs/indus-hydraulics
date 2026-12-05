import { z } from 'zod'

/**
 * The settings registry (S03-T04, ADR-01, ADR-28): one entry per `ops.settings_entry` key, with the
 * strict Zod schema its value must satisfy, who may change it, whether its seeded default waits for
 * the Owner's sign-off, and where Settings shows it.
 *
 * The VALUES live in the database (seeded by `…_ops_settings_defaults_seed.sql`, edited in Settings
 * and the setup wizard). Nothing here is a default: a component or service that needs a threshold
 * reads it with `getSetting(key)`, never from a constant (apps/ops/CLAUDE.md §6.10).
 *
 * Pure (Zod only, no server imports), so client forms may reuse a schema for inline validation.
 * The server always validates again (`updateSetting`).
 */

/** Mirrors `ops."SignoffStatus"` (get.ts asserts the two stay equal). */
export type SignoffStatus = 'awaiting' | 'signed_off' | 'carried' | 'not_required'

/** Settings home groups (board 84 sidebar and the Settings home list). */
export type SettingSection =
  | 'company'
  | 'money'
  | 'assistant'
  | 'documents'
  | 'enquiries'
  | 'access'
  | 'sending'
  | 'data'
  | 'setup'

// ── Shared field schemas ────────────────────────────────────────────────────────────────────

/** A percentage written as a number of percent (18 = 18 %). */
const pct = z
  .number()
  .finite()
  .min(0, 'Use a percentage from 0 to 100.')
  .max(100, 'Use a percentage from 0 to 100.')

/** ISO 4217 shape. Membership of `ops.currency` (active) is checked by `updateSetting`. */
const ccy = z.string().regex(/^[A-Z]{3}$/, 'Use a three-letter currency code, e.g. AED.')

const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use a 24-hour time, e.g. 06:00.')

const positiveAmount = z.number().finite().positive('Use an amount above zero.')

const wording = z.string().trim().min(1, 'Write the wording.').max(200)

function wholeNumber(min: number, max: number, unit: string) {
  return z
    .number()
    .int('Use a whole number.')
    .min(min, `Use ${min} to ${max} ${unit}.`)
    .max(max, `Use ${min} to ${max} ${unit}.`)
}

function unique<T>(list: readonly T[]): boolean {
  return new Set(list).size === list.length
}

function isTimeZone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat('en', { timeZone: tz })
    return true
  } catch {
    return false
  }
}

// ── Schemas per key ─────────────────────────────────────────────────────────────────────────

const companyProfile = z.strictObject({
  legalName: z.string().trim().max(200),
  tradingName: z.string().trim().max(200),
  /** UAE TRN: 15 digits, or empty until Setup 1 fills it. */
  trn: z.string().regex(/^(\d{15})?$/, 'A TRN is 15 digits.'),
  addressLines: z.array(z.string().trim().min(1).max(200)).max(6),
  phone: z.string().trim().max(40),
  website: z.string().trim().max(200),
  /** Where the copy script took the values from ("Copied from previous setup — check"). */
  copiedFrom: z.string().trim().min(1).max(200).nullable(),
  /** When the Owner confirmed the copied values on Setup 1. */
  confirmedAt: z.iso.datetime({ offset: true }).nullable(),
})

const companyAssets = z.strictObject({
  logoFileId: z.uuid().nullable(),
  stampFileId: z.uuid().nullable(),
  /** userId → file id of that person's signature image. */
  signatures: z.record(z.uuid(), z.uuid()),
})

const currency = z
  .strictObject({
    book: ccy,
    quotation: z.array(ccy).min(1, 'Choose at least one quotation currency.').max(13),
    defaultQuotation: ccy,
  })
  .superRefine((v, ctx) => {
    if (!unique(v.quotation)) {
      ctx.addIssue({ code: 'custom', path: ['quotation'], message: 'Each currency once.' })
    }
    if (!v.quotation.includes(v.defaultQuotation)) {
      ctx.addIssue({
        code: 'custom',
        path: ['defaultQuotation'],
        message: 'The default must be one of the quotation currencies.',
      })
    }
  })

const fx = z
  .strictObject({
    source: z.enum(['CBUAE']),
    fetchTimes: z.array(hhmm).min(1).max(6),
    timezone: z.string().refine(isTimeZone, 'Use a time zone such as Asia/Dubai.'),
    lockAt: z.enum(['capture']),
    repriceThresholdPct: pct.refine((n) => n > 0, 'Use a threshold above zero.'),
  })
  .superRefine((v, ctx) => {
    const sorted = [...v.fetchTimes].sort()
    if (!unique(v.fetchTimes) || sorted.some((t, i) => t !== v.fetchTimes[i])) {
      ctx.addIssue({
        code: 'custom',
        path: ['fetchTimes'],
        message: 'List each fetch time once, earliest first.',
      })
    }
  })

const vat = z.strictObject({
  standardRatePct: pct,
  localWording: wording,
  exportWording: wording,
  /** S34 (board 215): the evidence an export needs for zero rating. Filled by migration 0559. */
  exportEvidence: z.array(z.string().trim().min(2).max(60)).max(8).optional(),
  /** S34: a quotation in another currency also shows the VAT line in AED. */
  aedLineWhenForeign: z.boolean().optional(),
  /** S34: mixed treatment — goods zero-rated, local services at the standard rate. */
  mixedGoodsPct: pct.optional(),
  mixedServicesPct: pct.optional(),
  /** S34: print the local wording line on offers. */
  offerLine: z.boolean().optional(),
})

const pricingDefaults = z
  .strictObject({
    /** sell = landed / (1 − margin), so 100 % is impossible. */
    marginPct: pct.refine((n) => n < 100, 'Use a margin below 100%.'),
    floorPct: pct,
    hardMinPct: pct,
    rounding: z.strictObject({
      stepAed: positiveAmount,
      above: z.strictObject({ thresholdAed: positiveAmount, stepAed: positiveAmount }),
    }),
    priceGuardPct: pct.refine((n) => n > 0, 'Use a guard above zero.'),
  })
  .superRefine((v, ctx) => {
    if (v.floorPct > v.marginPct) {
      ctx.addIssue({
        code: 'custom',
        path: ['floorPct'],
        message: 'The floor cannot be above the default margin.',
      })
    }
    if (v.hardMinPct > v.floorPct) {
      ctx.addIssue({
        code: 'custom',
        path: ['hardMinPct'],
        message: 'The hard minimum cannot be above the floor.',
      })
    }
  })

const landedDefaults = z.strictObject({
  freightPct: pct,
  insurancePct: pct,
  dutyPct: pct,
  bankPct: pct,
})

/** D17 (S07): 'custom' once any row differs from its preset; a label, never applied as a preset. */
const assistantMode = z.strictObject({
  mode: z.enum(['careful', 'balanced', 'hands_off', 'custom']),
})

/**
 * The monthly AI budget (C14). `mode` (S05-T01): `warn_pause_research` pauses only supplier research at the
 * limit, `hard_stop` refuses every model call, `warn_only` never refuses. ops.ai_budget_reserve reads both.
 */
const assistantBudget = z.strictObject({
  monthlyUsd: positiveAmount.max(100_000),
  mode: z.enum(['warn_pause_research', 'hard_stop', 'warn_only']).default('warn_pause_research'),
})

/** S08-T07: how "revert by" is computed (board 93 "Why 26 Sep"); working days. */
const ackRevertBy = z.strictObject({
  pricingDays: z.number().min(0).max(10),
  bufferDays: z.number().min(0).max(10),
  defaultSupplierReplyDays: z.number().min(0).max(30),
  defaultNoDeadlineDays: z.number().min(1).max(30),
})

/** S09-T04/T06: public webmail domains: a sender there is never matched to a company by domain. */
const freeMailDomains = z.strictObject({
  domains: z
    .array(
      z
        .string()
        .trim()
        .toLowerCase()
        .regex(/^[a-z0-9-]+(\.[a-z0-9-]+)+$/, 'Use a domain such as webmail.example.')
    )
    .max(300),
})

/** S09-T06: look up a sender's domain age (RDAP; only the domain leaves). */
const rdapEnabled = z.strictObject({ enabled: z.boolean() })

/** S09-T07 (board 171): when a client's open questions are reminded, called about and given a fallback. */
const questionsClock = z.strictObject({
  reminderWorkingDays: z.number().int().min(1).max(10),
  callTaskHour: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use HH:MM.'),
  supplierLeadWorkingDays: z.number().int().min(1).max(20),
})

/** S10 board 50: the /u upload link (expiry, reminder cadence, requests per 10 minutes per link and address). */
const supplierDocsRequest = z.strictObject({
  expiryDays: wholeNumber(1, 60, 'days'),
  reminderEveryDays: wholeNumber(1, 30, 'days'),
  rateLimitPer10Min: wholeNumber(5, 500, 'requests'),
})

/** S10 boards 51, 52, 130 (P09, C21, C40): trial limits, re-screening, re-proposal, promotion, cooling-off. */
const suppliersTrust = z.strictObject({
  trialPos: wholeNumber(1, 20, 'POs'),
  trialPerPoUsd: positiveAmount.max(10_000_000),
  trialTpiEachPo: z.boolean(),
  rescreenDays: wholeNumber(7, 730, 'days'),
  rescreenAboveUsd: positiveAmount.max(100_000_000),
  reproposeMonths: wholeNumber(1, 36, 'months'),
  approvedAfterPos: wholeNumber(1, 50, 'POs'),
  coolingOffHours: wholeNumber(24, 168, 'hours'),
})

/** S10 C18: reminder thresholds in days before a document expires, largest first. */
const documentReminders = z.strictObject({
  thresholds: z
    .array(wholeNumber(1, 365, 'days'))
    .min(1, 'Keep at least one reminder.')
    .max(5, 'Use up to five reminders.')
    .refine(unique, 'Use each number of days once.'),
})

const researchCap = z.strictObject({
  perEnquiryUsd: positiveAmount.max(1_000),
  allowMoreUsd: z.number().finite().min(0).max(1_000),
})

const links = z.strictObject({ expiryDays: wholeNumber(1, 365, 'days') })

/** S18 (P26): whether a newly issued document of each kind is shared online by default. */
const linksShareDefaults = z.strictObject({
  quotation: z.boolean(),
  order_acknowledgement: z.boolean(),
  proforma_invoice: z.boolean(),
  tax_invoice: z.boolean(),
  delivery_note: z.boolean(),
  order_status: z.boolean(),
})

/** S18 (D14, C27): the host client links are written with. The routes do not read it. */
const linksPublicHost = z.strictObject({
  host: z
    .string()
    .regex(
      /^(localhost(:\d{2,5})?|[a-z0-9-]+(\.[a-z0-9-]+)+)$/,
      'Use a host name such as operations.indushydraulics.com.'
    ),
})

/** S18 (08 §6): client page abuse limits. */
const linksRateLimits = z.strictObject({
  submitPerLinkPerHour: wholeNumber(1, 100, 'submissions'),
  submitPerIpPerHour: wholeNumber(1, 200, 'submissions'),
  uploadUrlPerLinkPerHour: wholeNumber(1, 100, 'uploads'),
  freshLinkPerLinkPerDay: wholeNumber(1, 20, 'requests'),
})

const intake = z.strictObject({
  callbackAlertMinutes: wholeNumber(1, 1440, 'minutes'),
  duplicateWindowDays: wholeNumber(1, 90, 'days'),
  /** C19: 20 MB per upload; Gmail's own 25 MB is the ceiling. */
  maxUploadMb: wholeNumber(1, 25, 'MB'),
})

/** S19 (P27): the call-back promise and its wording (board 235). */
const intakeCallback = z.strictObject({
  promiseMinutes: wholeNumber(15, 480, 'minutes'),
  promiseWording: z.string().trim().min(1, 'Write the promise.').max(200),
  /** An RFQ and a call-back from the same visitor this close together are one enquiry (the call opens it). */
  mergeMinutes: wholeNumber(0, 240, 'minutes'),
})
/** S19: the spam filter on website submissions. */
const intakeSpam = z.strictObject({ filter: z.enum(['off', 'standard', 'strict']) })
/** S19: "form not reaching Operations" (board 238) and who hears about it. */
const intakeAlerts = z.strictObject({
  silenceMinutes: wholeNumber(5, 240, 'minutes'),
  recipients: z
    .array(z.enum(['owner', 'helper']))
    .min(1)
    .max(2),
  email: z.boolean(),
})
/** S19: where website attachments may be copied from (ADR-21), and the website alert sender X-Indus-Intake trusts. */
const intakeSources = z.strictObject({
  buckets: z
    .array(
      z
        .string()
        .trim()
        .regex(/^[a-z0-9][a-z0-9._-]{1,62}$/)
    )
    .max(5),
  alertSenders: z.array(z.string().trim().toLowerCase().email()).max(5),
})
/** S20 (P07): the history import's default range and its one-time AI budget (outside the monthly cap). */
const historyImport = z.strictObject({
  monthsDefault: z.union([z.literal(3), z.literal(12), z.literal(24)]),
  budgetUsd: positiveAmount.max(1_000),
})
/** S20: never read, store, count by address or show in review (family and personal threads). Owner only. */
const historyNeverImport = z.strictObject({
  addresses: z.array(z.email().transform((v) => v.toLowerCase())).max(500),
  domains: z
    .array(
      z
        .string()
        .trim()
        .toLowerCase()
        .regex(/^(?!-)[a-z0-9-]+(\.[a-z0-9-]+)+$/, 'Use a domain such as example.com.')
    )
    .max(500),
})
/** S20 (ADR-17): Zoho push mode (dry_run until S21) and the daily call allowance of the Zoho plan. */
const zoho = z.strictObject({
  pushMode: z.enum(['dry_run', 'live']),
  dailyCallLimit: wholeNumber(100, 100_000, 'calls'),
  /** S21-T03: when the Owner confirmed Zoho's own estimate auto-numbering is manual (live needs it). */
  estimateNumberingManualAt: z.iso.datetime().nullable().optional(),
})
/** S22 (P13): pipeline probability on sending and by the client's status; a typed value always wins. */
const pipelineProbability = z.strictObject({
  onSend: wholeNumber(0, 100, 'percent'),
  byClientStatus: z.record(z.string().min(1).max(40), z.number().int().min(0).max(100)),
})
/** S23 (P15): a "to follow" line gives up after N working days from the quotation, extendable by M. */
const quotationToFollow = z.strictObject({
  giveUpWorkingDays: wholeNumber(1, 60, 'days'),
  extendWorkingDays: wholeNumber(1, 30, 'days'),
})
/** S23 (#23): ask suppliers to hold prices; one reminder after N working days; watch after send. */
const supplierHold = z.strictObject({
  reminderWorkingDays: wholeNumber(1, 10, 'days'),
  watchDaysAfterSend: wholeNumber(1, 60, 'days'),
})
/** S24: advance reminders (working days after the proforma), the release threshold, the supplier's
 * acknowledgement window and what approve-all on the won bundle leaves out (§9.3: supplier POs). */
const orders = z.strictObject({
  advanceReminderDays: z.array(z.number().int().min(0).max(90)).min(1).max(6),
  advanceReleasePct: z.number().min(50).max(100),
  supplierAckWorkingDays: wholeNumber(1, 15, 'days'),
  bundleApproveAllExcludes: z.array(z.enum(['supplier_po', 'order_ack', 'proforma'])),
})
/** S30 (boards 179-181): the brief, quiet hours, weekends and the high-value line (P17; KB signs off). */
const notify = z.strictObject({
  briefTime: hhmm,
  eveningSummary: z.boolean(),
  quietHoursStart: hhmm,
  quietHoursEnd: hhmm,
  weekendMode: z.enum(['same_as_weekdays', 'urgent_only', 'off']),
  highValueAed: z.number().min(0).max(100_000_000),
  briefFrom: z.enum(['system']),
})
/** S30 (board 56): the tasks the console makes by itself. */
const tasksAuto = z.strictObject({
  supplierChase: z.boolean(),
  callback: z.boolean(),
  paymentFollowUp: z.boolean(),
})
/** S32 (boards 172–177): tender plan offsets, chasing and the bid-pack rule (P16; KB signs off). */
const tenders = z.strictObject({
  submissionLeadWorkingDays: wholeNumber(0, 10, 'working days'),
  planOffsets: z.strictObject({
    internal_review: wholeNumber(0, 10, 'working days'),
    compare_and_price: wholeNumber(0, 10, 'working days'),
    supplier_reply_by: wholeNumber(0, 10, 'working days'),
    supplier_rfqs_out: wholeNumber(0, 20, 'working days'),
  }),
  noChasingBeforeAward: z.boolean(),
  chaserOffsetsWorkingDays: z.array(z.number().int().min(-10).max(10)).max(5),
  incompletePackRule: z.enum(['warn', 'block']),
  closingDayAlertHours: wholeNumber(1, 168, 'hours'),
})
/** S34 (board 217): the AI provider data-use statement, drafted from the provider's current terms. */
const privacyAiStatement = z.strictObject({
  text: z.string().trim().min(20).max(2000),
  checkedAt: z.iso.date().nullable(),
  sourceUrls: z.array(z.url()).max(10),
})
/** S34 (board 217): where the data lives (database and functions regions). */
const privacyDataRegion = z.strictObject({
  database: z.string().trim().min(3).max(120),
  functions: z.string().trim().min(3).max(120),
  confirmedAt: z.iso.date().nullable(),
})
/** S34-T06: the retention purge reports what it would remove (dry_run) until the Owner turns it live. */
const retentionPurgeMode = z.strictObject({ mode: z.enum(['dry_run', 'live']) })
/** S34 (board 217): how long an Export-everything download link works. */
const exportLinkHours = z.strictObject({ hours: wholeNumber(1, 168, 'hours') })
/** S33 (boards 53–55): when work counts as overdue; the Overdue page prints the rule from these values. */
const reportsSla = z.strictObject({
  supplierRfq: z.strictObject({
    basis: z.literal('reply_by'),
    graceWorkingDays: wholeNumber(0, 10, 'working days'),
  }),
  quotationNotSent: z.strictObject({
    afterWorkingDaysFromLastSupplierQuote: wholeNumber(1, 20, 'working days'),
  }),
  linesToReview: z.strictObject({ afterWorkingHours: wholeNumber(1, 40, 'working hours') }),
  callback: z.strictObject({ afterWorkingHours: wholeNumber(1, 40, 'working hours') }),
  proposalWaiting: z.strictObject({ afterWorkingHours: wholeNumber(1, 80, 'working hours') }),
  advanceUnpaid: z.strictObject({ afterDaysFromProforma: wholeNumber(1, 60, 'days') }),
  invoice: z.strictObject({ basis: z.literal('due_date') }),
  inspectionRelease: z.strictObject({
    afterWorkingDaysFromScheduled: wholeNumber(0, 20, 'working days'),
  }),
})
/** S33: the share of overdue-eligible work the Owner aims to clear on time. */
const reportsSlaTarget = z.strictObject({ targetPct: pct })
/** S33 (C7): probability per pipeline column; a quotation's own probability overrides it. */
const reportsStageProbabilities = z.strictObject({
  enquiry: wholeNumber(0, 100, 'percent'),
  sourcing: wholeNumber(0, 100, 'percent'),
  quotes_in: wholeNumber(0, 100, 'percent'),
  quoted: wholeNumber(0, 100, 'percent'),
  negotiation: wholeNumber(0, 100, 'percent'),
})
/** S33: a sent quotation with no decision this many days after its validity counts as lapsed. */
const reportsLapse = z.strictObject({ days: wholeNumber(1, 365, 'days') })
/** S33: the currency reports display in; the book stays AED. */
const reportsCurrency = z.strictObject({ code: ccy })
/** S33: the reports flag Zoho figures older than this. */
const reportsZohoStale = z.strictObject({ minutes: wholeNumber(5, 1440, 'minutes') })
/** S29 (board 166): when a part is suggested to the website catalogue (P14; KB signs off). */
const partsCatalogueSuggest = z.strictObject({
  minAsks: wholeNumber(1, 100, 'asks'),
  minClients: wholeNumber(1, 50, 'clients'),
  windowMonths: wholeNumber(1, 24, 'months'),
})
/** S29 (board 59): a catalogue candidate at or above this confidence is proposed as matched. */
const catalogueMatch = z.strictObject({
  thresholdPct: z.number().min(50).max(100),
})
/** S28 (boards 196-200): order exception defaults (P20; KB signs off). */
const exceptions = z.strictObject({
  reinspectionCostDefault: z.enum(['charge_supplier', 'indus_absorbs']),
  reinspectionLeadWorkingDays: wholeNumber(0, 20, 'days'),
  supplierSilentWorkingDays: wholeNumber(1, 30, 'days'),
  claimAckWorkingDays: wholeNumber(1, 15, 'days'),
  cargoInsurancePct: z.number().min(100).max(150),
  cargoInsuranceExcessAed: z.number().min(0).max(1_000_000).nullable(),
  holdPaymentOnDocumentMismatch: z.boolean(),
})
/** S25: production chasing (board 41). */
const production = z.strictObject({
  statusWeekday: z.enum(['MON', 'TUE', 'WED', 'THU', 'FRI']),
  slipAskDays: wholeNumber(0, 60, 'days'),
  unansweredChasesBeforeCall: wholeNumber(1, 10, 'chases'),
  atRiskBufferDays: wholeNumber(0, 60, 'days'),
})
/** S25: freight quotes (board 43) and what a forwarder may be told. */
const freight = z.strictObject({
  missingInsurancePct: z.number().min(0).max(5),
  requestReplyWorkingDays: wholeNumber(1, 10, 'days'),
  defaultTransitDays: z.record(z.string().min(1).max(30), z.number().int().min(0).max(120)),
  bookingMayNameConsignee: z.boolean(),
  /** Board 72: a further shipment costs this share of the chosen freight until a forwarder quotes it. */
  extraShipmentPct: z.number().min(0).max(200),
})
/** S27 (boards 202-206): money defaults (P21; KB signs off, the accountant for absorbMethod). */
const money = z.strictObject({
  shortPaidPct: z.number().min(50).max(100),
  paymentReminderSteps: z.array(z.number().int().min(-30).max(90)).min(1).max(8),
  callTaskAfterDays: wholeNumber(1, 120, 'days'),
  creditHoldOverdueDays: wholeNumber(1, 180, 'days'),
  bankChangeCoolingOffHours: wholeNumber(1, 168, 'hours'),
  rescreenDays: wholeNumber(7, 365, 'days'),
  accountantEmail: z.string().trim().toLowerCase().email().nullable(),
  helperSeesBankDetails: z.enum(['masked', 'full', 'hidden']),
  absorbMethod: z.enum(['payment_bank_charges', 'credit_note']),
  monthPackAllowIncomplete: z.boolean(),
})
/** S27 (board 205): what Ops may write in Zoho, and the contact fields kept in step (never bank details). */
const zohoWrite = z.strictObject({
  writeScopes: z.array(z.string().min(3).max(80)).min(1).max(10),
  contactSyncFields: z
    .array(z.enum(['name', 'legalName', 'trn', 'email', 'phone', 'billingAddress', 'currency']))
    .min(1),
})
/** S26 (board 44): may a maker's own certificate in the client pack carry the maker's name. */
const documentsClientPack = z.strictObject({
  certificateMakerNames: z.enum(['allow_maker', 'block_all']),
})
/** S26 (board 46): how the advance shows on the tax invoice, and the Zoho scopes invoicing asks for. */
const invoices = z.strictObject({
  advanceDeduction: z.enum(['negative_line', 'zoho_retainer']),
  zohoScopes: z.array(z.string().min(3).max(80)).min(1).max(6),
})
/** S26 (board 73): the cost of money tied up in the order, per year. */
const profit = z.strictObject({
  carryingCostPct: z.number().min(0).max(30),
})
/** S19: the visitor acknowledgement's reply promise. */
const intakeVisitor = z.strictObject({
  replyWithinWorkingDays: wholeNumber(1, 10, 'days'),
  /** #7 on a website RFQ with no part to quote (no lines, no text, no file). */
  noLinesQuestion: z.string().trim().min(10, 'Write the question.').max(400),
})
/** S19 (C26): visitor mail's sender. */
const visitorSender = z.strictObject({
  from: z.string().trim().min(3).max(200),
  replyTo: z.string().trim().toLowerCase().email(),
  mode: z.enum(['no_reply', 'sales']),
})

/** S35 (board 224): the walk-through enquiry is a dry run — nothing it would send leaves. */
const onboardingWalkthroughMode = z.strictObject({ mode: z.enum(['dry_run']) })
/** S35: mail forwarded to this address starts a walk-through (the Owner sets it; null until then). */
const onboardingWalkthroughAddress = z.strictObject({ address: z.email().nullable() })
/** S35: the Owner closed the first-hour checklist. */
const onboardingFirstHourDismissed = z.strictObject({ dismissed: z.boolean() })

/**
 * S36-T01 (board 220): the AI retry schedule and probe interval, when Zoho counts as failing, when the day's
 * CBUAE rates count as late, and the Zoho banner copy ({since}, {zohoMessage}). Open item P24.
 */
const systemStates = z.strictObject({
  aiRetryMinutes: z.array(z.number().int().min(1).max(60)).min(1).max(5),
  aiProbeMinutes: z.number().int().min(1).max(30),
  zohoFailingAfterMinutes: z.number().int().min(15).max(240),
  fxStaleAfter: hhmm,
  zohoFailingCopy: z.string().trim().min(10).max(300),
})

/** S37-T05: whether Ops runs under a zero-data-retention agreement with Anthropic (docs/ai-data-use.md). */
const aiZeroDataRetention = z.strictObject({
  adopted: z.boolean(),
  decidedAt: z.iso.date().nullable(),
  note: z.string().trim().max(300),
})

/** S37-T04: how long ops-backup keeps a copy deleted at the source, and how often a restore drill is due. */
const backupPolicy = z.strictObject({
  deletedObjectRetentionDays: z.number().int().min(7).max(365),
  restoreDrillIntervalDays: z.number().int().min(30).max(365),
})

/** S34-T06: when the client-document link secret was last rotated (the runbook records it). */
const docTokenRotatedAt = z.strictObject({ at: z.iso.date().nullable() })

/** S34: at least five years (UAE commercial and VAT record keeping). */
const retention = z.strictObject({ years: wholeNumber(5, 20, 'years') })

const auth = z.strictObject({
  /** Display only: Auth.js reads 8 h from code; making it live is an S34 item. */
  sessionHours: wholeNumber(1, 24, 'hours'),
  lockAttempts: wholeNumber(3, 20, 'attempts'),
  lockMinutes: wholeNumber(1, 1440, 'minutes'),
  inviteDays: wholeNumber(1, 30, 'days'),
  resetMinutes: wholeNumber(5, 1440, 'minutes'),
})

const undo = z.strictObject({ sendWindowMinutes: wholeNumber(1, 60, 'minutes') })

/** S05-T02: how long an internal Assistant effect (link, label) can be undone. */
const internalUndo = z.strictObject({ minutes: wholeNumber(1, 60, 'minutes') })

/** S05-T09: the mail pipeline switch. Off: new mail is stored, never classified. */
const mailPipeline = z.strictObject({ enabled: z.boolean() })

/** `Name <address>` or a bare address. */
const mailbox = z
  .string()
  .trim()
  .max(200)
  .refine((s) => {
    const m = /^(?:[^<>@]{1,100} <([^<>\s]+)>|([^<>\s]+))$/.exec(s)
    const address = m?.[1] ?? m?.[2]
    return address !== undefined && z.email().safeParse(address).success
  }, 'Use an address, or a name and an address: Name <address>.')

const systemEmailSender = z.strictObject({ from: mailbox, replyTo: z.email() })

const setupProgress = z.strictObject({
  /** Users who have seen the first-run welcome (board 78). */
  welcomeSeenBy: z
    .array(z.uuid())
    .max(20)
    .refine((ids) => unique(ids), 'Each person once.'),
})

/** S04-T02: the Indus/* labels Ops creates in each mailbox (08-map-integrations §1.8; P02 sign-off). */
const LABEL_KEYS = [
  'enquiry',
  'clientReply',
  'po',
  'supplierQuote',
  'supplierQuestion',
  'needsOwner',
  'notBusiness',
  'ignore',
] as const
const indusLabel = z
  .string()
  .trim()
  .regex(/^Indus\/[^/\s][^/]{0,39}$/, 'Labels start with "Indus/" and are at most 40 characters.')
const mailLabelNames = z
  .strictObject({
    ...(Object.fromEntries(LABEL_KEYS.map((k) => [k, indusLabel])) as Record<
      (typeof LABEL_KEYS)[number],
      typeof indusLabel
    >),
    // S12-T05: sent supplier RFQs. Defaulted, so the seeded value (which predates it) still parses; created in
    // the mailbox on first use. Applied by ops.rfq.sent only: the S05 labeler does not manage it.
    rfq: indusLabel.default('Indus/RFQ'),
    // S14-T04: an RFQ closed quietly (board 140). Defaulted like rfq; applied by ops.rfq.sent only.
    withdrawn: indusLabel.default('Indus/Withdrawn'),
    // S17-T04: a sent client quotation (board 157). Defaulted like rfq; applied by ops.rfq.sent only.
    quotation: indusLabel.default('Indus/Quotation'),
  })
  .refine((v) => unique(Object.values(v)), 'Each label name once.')

/** S04-T02: the consent explainer's data-location line (ADR-32; board 86 said "EU region"). */
const mailboxConsent = z.strictObject({ dataLocation: z.string().trim().min(10).max(240) })

/** S04-T05: senders past mail never imports (P07 owns the full UI). Lower-case addresses and domains. */
const backfillExclusions = z.strictObject({
  addresses: z.array(z.email().transform((v) => v.toLowerCase())).max(500),
  domains: z
    .array(
      z
        .string()
        .trim()
        .toLowerCase()
        .regex(/^(?!-)[a-z0-9-]+(\.[a-z0-9-]+)+$/, 'Use a domain such as example.com.')
    )
    .max(500),
})

/** S04-T06: send timing (boards 87, 99, 100). Times are local clock "HH:MM" (the shared `hhmm` above). */
const span = z
  .strictObject({ start: hhmm, end: hhmm })
  .refine((v) => v.start < v.end, 'The end must be after the start.')
const sendTiming = z.strictObject({
  clientHours: span,
  window: z.strictObject({ after: hhmm, releaseAt: hhmm }),
  ramadanHours: span,
  supplierMorning: span,
  chaserNoFridayAfter: hhmm,
  capReset: hhmm,
  // S04-T07 board 87 "Send window". Optional so the S04-T06 seed row still parses (absent = next_morning).
  clientWindow: z.enum(['next_morning', 'immediately']).optional(),
})

/** S04-T07: signature blocks by sender (board 87). Sanitised HTML + its text, keyed by ops.user id. */
const signatureBlock = z.strictObject({
  html: z.string().max(10_000),
  text: z.string().max(5_000),
})
const sendSignatures = z.record(z.uuid(), signatureBlock)

/** S04-T07: attachment file names (board 87). `{n}` the document number, `{ref}` the RFQ reference. */
const fileNamePattern = z
  .string()
  .trim()
  .min(5)
  .max(80)
  .regex(/^[A-Za-z0-9 ._{}-]+\.pdf$/, 'Use letters, digits, - and _ only, ending in .pdf.')
const attachmentNames = z.strictObject({
  quotation: fileNamePattern.refine((v) => v.includes('{n}'), 'Include {n} for the number.'),
  supplierRfq: fileNamePattern.refine(
    (v) => v.includes('{ref}'),
    'Include {ref} for the reference.'
  ),
})

/** S04-T07: internal addresses the Owner's diagnostic "Send a test email…" may send to. */
const testAllowlist = z.strictObject({
  addresses: z.array(z.email().trim().toLowerCase()).max(10),
})
const weekday = z.number().int().min(0).max(6)
const countryWeekends = z.strictObject({
  default: z.array(weekday).min(1).max(3),
  byCountry: z.record(z.string().regex(/^[A-Z]{2}$/), z.array(weekday).min(1).max(3)),
})

/** S12 (P10): when suppliers are asked to reply, and the extra day for far-zone countries. */
const rfqReplyBy = z.strictObject({
  workingDays: wholeNumber(1, 30, 'working days'),
  beforeClientDeadline: wholeNumber(0, 30, 'working days'),
  extraDaysCountries: z
    .array(z.string().regex(/^[A-Z]{2}$/, 'Use two-letter country codes.'))
    .max(50)
    .refine(unique, 'List each country once.'),
})
const rfqValidity = z.strictObject({ minDays: wholeNumber(1, 365, 'days') })
const rfqShortlist = z.strictObject({ maxPerGroup: wholeNumber(1, 20, 'suppliers') })
const rfqOpenedTracking = z.strictObject({ enabled: z.boolean() })
/** S14-T05: after a question is answered, reply-by resumes no sooner than this many working days later. */
const rfqReplyByResume = z.strictObject({ minWorkingDays: wholeNumber(0, 10, 'working days') })

// ── FX lock and supplier quote capture (S15, P11) ─────────────────────────────────────────────────

const fxCbuae = z.strictObject({
  url: z.url({ protocol: /^https$/ }),
  userAgent: z.string().trim().min(3).max(80),
  timeoutMs: z.number().int().min(1_000).max(60_000),
})
const fxSanity = z.strictObject({
  usdPeg: positiveAmount,
  usdTolerance: z.number().finite().min(0).max(0.5),
  dayMoveMaxPct: pct.refine((n) => n > 0, 'Use a limit above zero.'),
  lockMaxAgeWorkingDays: wholeNumber(1, 30, 'working days'),
})
const captureRules = z.strictObject({
  autoConfirmRequireAllSure: z.boolean(),
  escalatePages: wholeNumber(1, 500, 'pages'),
  escalateUnsurePct: pct,
})

/** S16 (boards 148, 153): locked FX older than this warns on Compare; quotes older than this are stale. */
const compareStaleness = z.strictObject({
  fxStaleHours: wholeNumber(1, 720, 'hours'),
  staleQuoteDays: wholeNumber(1, 365, 'days'),
})

/** S17 (C37): validity of a new client quotation. */
const quotationDefaults = z.strictObject({
  validityDays: wholeNumber(1, 365, 'days'),
})

/** S17 (boards 106, 155): the band around the last price quoted to the same client before the guard warns. */
const pricingGuard = z.strictObject({
  lastPriceWarnPct: pct.refine((n) => n > 0, 'Use a band above zero.'),
})

// ── Supplier research (S13, P08) ──────────────────────────────────────────────────────────────

export const RESEARCH_REGIONS = ['uae', 'gcc', 'india', 'oem_authorised', 'china'] as const
const researchRegions = z.strictObject({
  order: z
    .array(z.enum(RESEARCH_REGIONS))
    .min(1, 'Keep at least one region.')
    .refine(unique, 'Use each region once.'),
})
const researchLimits = z.strictObject({
  webSearchUses: wholeNumber(1, 10, 'searches'),
  webFetchUses: wholeNumber(0, 10, 'pages'),
  maxTurnsPerSweep: wholeNumber(1, 20, 'turns'),
  maxCandidatesPerSweep: wholeNumber(1, 30, 'candidates'),
  contactPageCap: wholeNumber(1, 10, 'pages'),
  cacheDays: wholeNumber(0, 730, 'days'),
  minSweepUsd: z.number().finite().min(0.05).max(5),
  userAgent: z.string().trim().min(3).max(80),
})
const researchPriorityRules = z.strictObject({
  a: z.string().trim().min(10).max(400),
  b: z.string().trim().min(10).max(400),
  c: z.string().trim().min(10).max(400),
})
const riskSentence = z.string().trim().min(5).max(200)
const researchRiskWording = z.strictObject({
  marketplace_only: riskSentence,
  grey_market: riskSentence,
  certificate_mismatch: riskSentence,
  oem_claim_unverified: riskSentence,
  copied_spec: riskSentence,
})
const researchGreyMarket = z.strictObject({
  brands: z.array(z.string().trim().min(1).max(80)).max(200),
})

// ── The registry ───────────────────────────────────────────────────────────────────────────

export type SettingDef<S extends z.ZodType = z.ZodType> = {
  schema: S
  /** Only the Owner may change it (`can(user, 'change_settings')`). */
  ownerOnly: boolean
  /** Seeded as `awaiting`: the Owner must confirm the default (ADR-28). */
  signoff: boolean
  label: string
  section: SettingSection
  /** Currency codes in the value, checked against `ops.currency` (active) before a save. */
  currencies?: (value: z.output<S>) => readonly string[]
  /** Margins or costs: its history rows are hidden from a Helper without canSeeMargins. */
  sensitive?: boolean
}

function def<S extends z.ZodType>(d: SettingDef<S>): SettingDef<S> {
  return d
}

export const SETTINGS = {
  'company.profile': def({
    schema: companyProfile,
    ownerOnly: true,
    signoff: false,
    label: 'Company details',
    section: 'company',
  }),
  'company.assets': def({
    schema: companyAssets,
    ownerOnly: true,
    signoff: false,
    label: 'Logo, stamp and signatures',
    section: 'company',
  }),
  currency: def({
    schema: currency,
    ownerOnly: true,
    signoff: false,
    label: 'Currencies',
    section: 'money',
    currencies: (v) => [v.book, ...v.quotation, v.defaultQuotation],
  }),
  fx: def({
    schema: fx,
    ownerOnly: true,
    signoff: true,
    label: 'Exchange rates',
    section: 'money',
  }),
  vat: def({ schema: vat, ownerOnly: true, signoff: true, label: 'VAT', section: 'money' }),
  'pricing.defaults': def({
    schema: pricingDefaults,
    ownerOnly: true,
    signoff: true,
    label: 'Margin, floor and rounding',
    section: 'money',
    sensitive: true,
  }),
  'landed.defaults': def({
    schema: landedDefaults,
    ownerOnly: true,
    signoff: true,
    label: 'Landed cost fallback rates',
    section: 'money',
    sensitive: true,
  }),
  'assistant.mode': def({
    schema: assistantMode,
    ownerOnly: true,
    signoff: false,
    label: 'How much the Assistant does',
    section: 'assistant',
  }),
  'assistant.budget': def({
    schema: assistantBudget,
    ownerOnly: true,
    signoff: true,
    label: 'Monthly AI budget',
    section: 'assistant',
  }),
  'ack.revert_by': def({
    schema: ackRevertBy,
    ownerOnly: true,
    signoff: true,
    label: 'Acknowledgement: revert-by rule',
    section: 'enquiries',
  }),
  'qualify.free_mail_domains': def({
    schema: freeMailDomains,
    ownerOnly: true,
    signoff: true,
    label: 'Public webmail domains',
    section: 'enquiries',
  }),
  'qualify.rdap_enabled': def({
    schema: rdapEnabled,
    ownerOnly: true,
    signoff: true,
    label: 'Check a sender domain’s age',
    section: 'enquiries',
  }),
  'questions.clock': def({
    schema: questionsClock,
    ownerOnly: true,
    signoff: true,
    label: 'Client questions: reminder, call and fallback',
    section: 'enquiries',
  }),
  'supplier_docs.request': def({
    schema: supplierDocsRequest,
    ownerOnly: true,
    signoff: true,
    label: 'Supplier document link: expiry and reminders',
    section: 'documents',
  }),
  'suppliers.trust': def({
    schema: suppliersTrust,
    ownerOnly: true,
    signoff: true,
    label: 'Supplier trial, screening and bank cooling-off',
    section: 'money',
  }),
  'documents.reminders': def({
    schema: documentReminders,
    ownerOnly: true,
    signoff: true,
    label: 'Document expiry reminders',
    section: 'documents',
  }),
  'rfq.reply_by': def({
    schema: rfqReplyBy,
    ownerOnly: true,
    signoff: true,
    label: 'Supplier reply-by rule',
    section: 'sending',
  }),
  'rfq.validity': def({
    schema: rfqValidity,
    ownerOnly: true,
    signoff: true,
    label: 'Price validity asked of suppliers',
    section: 'sending',
  }),
  'rfq.shortlist': def({
    schema: rfqShortlist,
    ownerOnly: true,
    signoff: true,
    label: 'Known suppliers proposed per trade group',
    section: 'enquiries',
  }),
  'rfq.opened_tracking': def({
    schema: rfqOpenedTracking,
    ownerOnly: true,
    signoff: true,
    label: 'Opened tracking on supplier RFQs',
    section: 'sending',
  }),
  'rfq.reply_by_resume': def({
    schema: rfqReplyByResume,
    ownerOnly: true,
    signoff: true,
    label: 'Reply-by after a supplier question is answered',
    section: 'sending',
  }),
  'fx.cbuae': def({
    schema: fxCbuae,
    ownerOnly: true,
    signoff: true,
    label: 'Central Bank exchange-rate page',
    section: 'money',
  }),
  'fx.sanity': def({
    schema: fxSanity,
    ownerOnly: true,
    signoff: true,
    label: 'Exchange-rate checks and lock age',
    section: 'money',
  }),
  'capture.rules': def({
    schema: captureRules,
    ownerOnly: true,
    signoff: true,
    label: 'Supplier quote capture',
    section: 'assistant',
  }),
  'compare.staleness': def({
    schema: compareStaleness,
    ownerOnly: true,
    signoff: true,
    label: 'Compare: stale rates and quotes',
    section: 'money',
  }),
  'quotation.defaults': def({
    schema: quotationDefaults,
    ownerOnly: true,
    signoff: true,
    label: 'Quotation validity',
    section: 'money',
  }),
  'pricing.guard': def({
    schema: pricingGuard,
    ownerOnly: true,
    signoff: true,
    label: 'Price guard: last price to the same client',
    section: 'money',
    sensitive: true,
  }),
  'research.cap': def({
    schema: researchCap,
    ownerOnly: true,
    signoff: true,
    label: 'Supplier research cap',
    section: 'assistant',
  }),
  'research.regions': def({
    schema: researchRegions,
    ownerOnly: true,
    signoff: true,
    label: 'Supplier research regions, in order',
    section: 'assistant',
  }),
  'research.limits': def({
    schema: researchLimits,
    ownerOnly: true,
    signoff: true,
    label: 'Supplier research limits',
    section: 'assistant',
  }),
  'research.priority_rules': def({
    schema: researchPriorityRules,
    ownerOnly: true,
    signoff: true,
    label: 'Candidate priority A, B and C',
    section: 'assistant',
  }),
  'research.risk_wording': def({
    schema: researchRiskWording,
    ownerOnly: true,
    signoff: true,
    label: 'Supplier risk flag wording',
    section: 'assistant',
  }),
  'research.grey_market': def({
    schema: researchGreyMarket,
    ownerOnly: true,
    signoff: true,
    label: 'Grey-market brands',
    section: 'assistant',
  }),
  links: def({
    schema: links,
    ownerOnly: true,
    signoff: true,
    label: 'Client link expiry',
    section: 'documents',
  }),
  'links.share_defaults': def({
    schema: linksShareDefaults,
    ownerOnly: true,
    signoff: true,
    label: 'Share online by default, per document',
    section: 'documents',
  }),
  'links.public_host': def({
    schema: linksPublicHost,
    ownerOnly: true,
    signoff: true,
    label: 'Client link host (D14)',
    section: 'documents',
  }),
  'links.rate_limits': def({
    schema: linksRateLimits,
    ownerOnly: true,
    signoff: true,
    label: 'Client page limits',
    section: 'documents',
  }),
  'intake.callback': def({
    schema: intakeCallback,
    ownerOnly: true,
    signoff: true,
    label: 'Call-back promise',
    section: 'enquiries',
  }),
  'intake.spam': def({
    schema: intakeSpam,
    ownerOnly: true,
    signoff: true,
    label: 'Website spam filter',
    section: 'enquiries',
  }),
  'intake.alerts': def({
    schema: intakeAlerts,
    ownerOnly: true,
    signoff: true,
    label: 'Website intake alerts',
    section: 'enquiries',
  }),
  'intake.sources': def({
    schema: intakeSources,
    ownerOnly: true,
    signoff: true,
    label: 'Website attachment source and alert sender',
    section: 'enquiries',
  }),
  'intake.visitor': def({
    schema: intakeVisitor,
    ownerOnly: true,
    signoff: true,
    label: 'Visitor acknowledgement promise',
    section: 'enquiries',
  }),
  'visitor.sender': def({
    schema: visitorSender,
    ownerOnly: true,
    signoff: true,
    label: 'Visitor email sender',
    section: 'sending',
  }),
  intake: def({
    schema: intake,
    ownerOnly: true,
    signoff: true,
    label: 'Website enquiries and call-backs',
    section: 'enquiries',
  }),
  history_import: def({
    schema: historyImport,
    ownerOnly: true,
    signoff: true,
    label: 'History import range and one-time budget',
    section: 'data',
  }),
  'history_import.never_import': def({
    schema: historyNeverImport,
    ownerOnly: true,
    signoff: true,
    label: 'Never import (history)',
    section: 'data',
  }),
  production: def({
    schema: production,
    ownerOnly: true,
    signoff: true,
    label: 'Production chasing',
    section: 'money',
  }),
  freight: def({
    schema: freight,
    ownerOnly: true,
    signoff: true,
    label: 'Freight quotes and forwarders',
    section: 'money',
  }),
  money: def({
    schema: money,
    ownerOnly: true,
    signoff: true,
    label: 'Money: reminders, credit hold, cooling-off and the month pack',
    section: 'money',
  }),
  'zoho.write': def({
    schema: zohoWrite,
    ownerOnly: true,
    signoff: true,
    label: 'Zoho Books write access and contact sync',
    section: 'data',
  }),
  'documents.client_pack': def({
    schema: documentsClientPack,
    ownerOnly: true,
    signoff: true,
    label: 'Client pack: maker names on certificates',
    section: 'money',
  }),
  invoices: def({
    schema: invoices,
    ownerOnly: true,
    signoff: true,
    label: 'Tax invoices: advance deduction and Zoho access',
    section: 'money',
  }),
  profit: def({
    schema: profit,
    ownerOnly: true,
    signoff: true,
    label: 'Order profit: carrying cost',
    section: 'money',
  }),
  notify: def({
    schema: notify,
    ownerOnly: true,
    signoff: true,
    label: 'Notifications: the brief, quiet hours, weekends and high value',
    section: 'assistant',
  }),
  'onboarding.walkthrough_mode': def({
    schema: onboardingWalkthroughMode,
    ownerOnly: true,
    signoff: true,
    label: 'First day: the walk-through sends nothing',
    section: 'setup',
  }),
  'onboarding.walkthrough_address': def({
    schema: onboardingWalkthroughAddress,
    ownerOnly: true,
    signoff: true,
    label: 'First day: walk-through forwarding address',
    section: 'setup',
  }),
  'onboarding.first_hour_dismissed': def({
    schema: onboardingFirstHourDismissed,
    ownerOnly: true,
    signoff: true,
    label: 'First day: checklist closed',
    section: 'setup',
  }),
  'ai.zero_data_retention': def({
    schema: aiZeroDataRetention,
    ownerOnly: true,
    signoff: true,
    label: 'AI: zero data retention with Anthropic',
    section: 'data',
  }),
  'backup.policy': def({
    schema: backupPolicy,
    ownerOnly: true,
    signoff: true,
    label: 'Backups: deleted-object retention and restore drill interval',
    section: 'data',
  }),
  'system.states': def({
    schema: systemStates,
    ownerOnly: true,
    signoff: true,
    label: 'System states: retries, thresholds and the Zoho banner',
    section: 'data',
  }),
  'security.doc_token_rotated_at': def({
    schema: docTokenRotatedAt,
    ownerOnly: true,
    signoff: false,
    label: 'Client link secret: last rotated',
    section: 'data',
  }),
  'privacy.ai_statement': def({
    schema: privacyAiStatement,
    ownerOnly: true,
    signoff: true,
    label: 'What the AI provider does with our data',
    section: 'data',
  }),
  'privacy.data_region': def({
    schema: privacyDataRegion,
    ownerOnly: true,
    signoff: true,
    label: 'Where the data lives',
    section: 'data',
  }),
  'retention.purge_mode': def({
    schema: retentionPurgeMode,
    ownerOnly: true,
    signoff: true,
    label: 'Retention purge: report only or remove',
    section: 'data',
  }),
  'export.link_hours': def({
    schema: exportLinkHours,
    ownerOnly: true,
    signoff: true,
    label: 'How long an export link works',
    section: 'data',
  }),
  'reports.sla': def({
    schema: reportsSla,
    ownerOnly: true,
    signoff: true,
    label: 'Reports: when work counts as overdue',
    section: 'enquiries',
  }),
  'reports.sla_target_pct': def({
    schema: reportsSlaTarget,
    ownerOnly: true,
    signoff: true,
    label: 'Reports: on-time target',
    section: 'enquiries',
  }),
  'reports.stage_probabilities': def({
    schema: reportsStageProbabilities,
    ownerOnly: true,
    signoff: true,
    label: 'Reports: pipeline probability by stage',
    section: 'enquiries',
  }),
  'reports.lapse_after_days': def({
    schema: reportsLapse,
    ownerOnly: true,
    signoff: true,
    label: 'Reports: when an undecided quotation lapses',
    section: 'enquiries',
  }),
  'reports.currency': def({
    schema: reportsCurrency,
    ownerOnly: true,
    signoff: true,
    label: 'Reports: display currency',
    section: 'money',
    currencies: (v) => [v.code],
  }),
  'reports.zoho_stale_minutes': def({
    schema: reportsZohoStale,
    ownerOnly: true,
    signoff: true,
    label: 'Reports: when Zoho figures are stale',
    section: 'money',
  }),
  tenders: def({
    schema: tenders,
    ownerOnly: true,
    signoff: true,
    label: 'Tenders: plan, chasing and the bid pack',
    section: 'enquiries',
  }),
  'tasks.auto': def({
    schema: tasksAuto,
    ownerOnly: true,
    signoff: true,
    label: 'Tasks the console makes by itself',
    section: 'assistant',
  }),
  'parts.catalogue_suggest': def({
    schema: partsCatalogueSuggest,
    ownerOnly: true,
    signoff: true,
    label: 'Parts: when a part is suggested to the website catalogue',
    section: 'enquiries',
  }),
  'catalogue.match': def({
    schema: catalogueMatch,
    ownerOnly: true,
    signoff: true,
    label: 'Catalogue: match threshold',
    section: 'enquiries',
  }),
  exceptions: def({
    schema: exceptions,
    ownerOnly: true,
    signoff: true,
    label: 'Order exceptions: re-inspection, silence, claims and documents',
    section: 'money',
  }),
  orders: def({
    schema: orders,
    ownerOnly: true,
    signoff: true,
    label: 'Orders: advance reminders, release and acknowledgements',
    section: 'money',
  }),
  'quotation.to_follow': def({
    schema: quotationToFollow,
    ownerOnly: true,
    signoff: true,
    label: 'Lines to follow: give-up and extension',
    section: 'money',
  }),
  supplier_hold: def({
    schema: supplierHold,
    ownerOnly: true,
    signoff: true,
    label: 'Supplier price holds',
    section: 'money',
  }),
  'pipeline.probability': def({
    schema: pipelineProbability,
    ownerOnly: true,
    signoff: true,
    label: 'Pipeline probability by client status',
    section: 'enquiries',
  }),
  zoho: def({
    schema: zoho,
    ownerOnly: true,
    signoff: true,
    label: 'Zoho Books push mode and daily calls',
    section: 'data',
  }),
  retention: def({
    schema: retention,
    ownerOnly: true,
    signoff: true,
    label: 'How long records are kept',
    section: 'data',
  }),
  auth: def({
    schema: auth,
    ownerOnly: true,
    signoff: true,
    label: 'Sign-in and invitations',
    section: 'access',
  }),
  undo: def({
    schema: undo,
    ownerOnly: true,
    signoff: false,
    label: 'Undo window for sends',
    section: 'sending',
  }),
  'assistant.internal_undo_minutes': def({
    schema: internalUndo,
    ownerOnly: true,
    signoff: true,
    label: 'Undo window for the Assistant’s own changes',
    section: 'assistant',
  }),
  'assistant.mail_pipeline_enabled': def({
    schema: mailPipeline,
    ownerOnly: true,
    signoff: false,
    label: 'Let the Assistant sort new mail',
    section: 'assistant',
  }),
  'system_email.sender': def({
    schema: systemEmailSender,
    ownerOnly: true,
    signoff: true,
    label: 'System email sender',
    section: 'sending',
  }),
  'mail.label_names': def({
    schema: mailLabelNames,
    ownerOnly: true,
    signoff: true,
    label: 'Gmail label names',
    section: 'sending',
  }),
  'mailbox.consent': def({
    schema: mailboxConsent,
    ownerOnly: true,
    signoff: true,
    label: 'Mailbox consent wording',
    section: 'sending',
  }),
  'mail.backfill_exclusions': def({
    schema: backfillExclusions,
    ownerOnly: true,
    signoff: true,
    label: 'Never import from these senders',
    section: 'sending',
  }),
  'send.timing': def({
    schema: sendTiming,
    ownerOnly: true,
    signoff: true,
    label: 'When emails are sent',
    section: 'sending',
  }),
  'calendar.country_weekends': def({
    schema: countryWeekends,
    ownerOnly: true,
    signoff: true,
    label: 'Weekends by country',
    section: 'sending',
  }),
  'send.signatures': def({
    schema: sendSignatures,
    ownerOnly: true,
    signoff: false,
    label: 'Signatures',
    section: 'sending',
  }),
  'send.attachment_names': def({
    schema: attachmentNames,
    ownerOnly: true,
    signoff: true,
    label: 'Attachment file names',
    section: 'sending',
  }),
  'mail.test_allowlist': def({
    schema: testAllowlist,
    ownerOnly: true,
    signoff: false,
    label: 'Test email addresses',
    section: 'sending',
  }),
  'setup.progress': def({
    schema: setupProgress,
    ownerOnly: false,
    signoff: false,
    label: 'First-run progress',
    section: 'setup',
  }),
} as const

export type Settings = typeof SETTINGS
export type SettingKey = keyof Settings
export type SettingValue<K extends SettingKey> = z.output<Settings[K]['schema']>

export const SETTING_KEYS = Object.keys(SETTINGS) as SettingKey[]

export function isSettingKey(key: string): key is SettingKey {
  return Object.hasOwn(SETTINGS, key)
}

/** The registry entry for a key, typed loosely for code that handles any key. */
export function settingDef(key: SettingKey): SettingDef {
  return SETTINGS[key] as unknown as SettingDef
}

// Named value types for the callers that read one key often.
export type AuthSettings = SettingValue<'auth'>
export type SystemEmailSender = SettingValue<'system_email.sender'>
export type CompanyProfile = SettingValue<'company.profile'>
export type MailLabelNames = SettingValue<'mail.label_names'>
export type MailLabelKey = keyof MailLabelNames
export type SendTiming = SettingValue<'send.timing'>
export type CountryWeekends = SettingValue<'calendar.country_weekends'>
export type ReportsSlaSetting = SettingValue<'reports.sla'>
export type SendSignatures = SettingValue<'send.signatures'>
export type AttachmentNames = SettingValue<'send.attachment_names'>
