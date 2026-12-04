import { assistantBacklog } from './assistant/backlog'
import { autopilotSuggestions } from './autopilot/suggestions'
import { budgetReservationSweep } from './budget/reservation-sweep'
import { budgetRollover } from './budget/rollover'
import { budgetThresholdsFn } from './budget/thresholds'
import { preferencesBatchPoll } from './preferences/batch-poll'
import { preferencesLearn } from './preferences/learn'
import { clocksTick } from './clocks/tick'
import { assistantOnResumed } from './assistant/on-resumed'
import { assistantRun } from './assistant/run'
import { captureDocument } from './intake/capture-document'
import { numberingContinuity } from './numbering/continuity'
import { remindersDocuments } from './directory/reminders-documents'
import { rfqRefSweep } from './sourcing/rfq-ref-sweep'
import { rfqDraft } from './sourcing/rfq-draft'
import { rfqSent } from './sourcing/rfq-sent'
import { researchRun } from './sourcing/research-run'
import { chaseSchedule } from './sourcing/chase-schedule'
import { followUpTick } from './followup/follow-up-tick'
import { poReceived } from './orders/po-received'
import { remindersAdvance } from './orders/advance'
import { productionStatus } from './orders/production-status'
import { shippingChecklist } from './orders/shipping-checklist'
import { exceptionsDetect } from './orders/exceptions-detect'
import { partsStatsRefresh } from './parts/stats-refresh'
import { catalogueStatusSync, catalogueSuggestScan } from './parts/catalogue-suggest'
import { briefEvening, briefMorning } from './notify/brief'
import { searchReindex } from './search/reindex'
import { recordOperationExpire } from './record-ops/expire'
import { tenderPlanWatch } from './tenders/plan-watch'
import { tenderMakesCheck } from './tenders/makes-check'
import { tenderBidpackBuild } from './tenders/bidpack-build'
import { reportsInsights } from './reports-insights'
import { exportAll } from './export-all'
import { retentionPurge } from './retention-purge'
import { backupReminders } from './backup-reminders'
import { backupStorageJob } from './backup-storage'
import { tokenRekey } from './token-rekey'
import { notifyDispatch } from './notify/dispatch'
import { notifyResolveSweep } from './notify/resolve-sweep'
import { paymentReminders } from './money/payment-reminders'
import { paymentsPrepare } from './money/payments-prepare'
import { zohoObjectChanged, zohoReconcile } from './zoho/zoho-reconcile'
import { revisionReady } from './quotes/revision-ready'
import { validityWatch } from './quotes/validity-watch'
import { fxFetch } from './fx/fx-fetch'
import { resendEvent } from './mail/resend-event'
import { callbackAlert } from './intake/callback-alert'
import { intakeConsume } from './intake/intake-consume'
import { intakeHealth } from './intake/intake-health'
import { intakeSweep } from './intake/intake-sweep'
import { visitorMailSend } from './intake/visitor-mail'
import { importAccept } from './import/import-accept'
import { importBatchPoll } from './import/import-batch-poll'
import { importHistory } from './import/import-history'
import { importUndo } from './import/import-undo'
import { zohoPoll } from './zoho/zoho-poll'
import { zohoPush } from './zoho/zoho-push'
import { landedCompute } from './quotes/landed-compute'
import { fxRepriceCheck } from './pricing/fx-reprice-check'
import { quoteCapture } from './quotes/quote-capture'
import { rfqChange } from './sourcing/rfq-change'
import { rfqQuestion } from './sourcing/rfq-question'
import { supplierStats } from './directory/supplier-stats'
import { gmailBackfill } from './gmail/backfill'
import { gmailHealth } from './gmail/health'
import { gmailBackfillFetch, gmailMessageFetch } from './gmail/message-fetch'
import { gmailOnConnected } from './gmail/on-connected'
import { gmailPoll } from './gmail/poll'
import { gmailSync } from './gmail/sync'
import { gmailWatchRenew } from './gmail/watch-renew'
import { heartbeat } from './heartbeat'
import { aiProbe } from './ai-probe'
import { integrationsHealth } from './integrations-health'
import { gmailLabelsApply } from './mail/labels-apply'
import { mailboxPurge } from './mail/purge'
import { mailSendReconcile } from './mail/reconcile'
import { mailRoute } from './mail/route'
import { mailBounceSoft } from './mail/soft-bounce'
import { mailSend } from './mail/send'

/** Every Indus Operations Inngest function. concurrency.test.ts checks this list. */
export const opsFunctions = [
  heartbeat,
  aiProbe,
  integrationsHealth,
  gmailOnConnected,
  gmailSync,
  gmailPoll,
  gmailWatchRenew,
  gmailMessageFetch,
  gmailBackfillFetch,
  gmailBackfill,
  gmailHealth,
  mailSend,
  mailSendReconcile,
  mailboxPurge,
  assistantRun,
  assistantOnResumed,
  assistantBacklog,
  clocksTick,
  mailRoute,
  mailBounceSoft,
  gmailLabelsApply,
  autopilotSuggestions,
  budgetRollover,
  budgetReservationSweep,
  budgetThresholdsFn,
  preferencesLearn,
  preferencesBatchPoll,
  captureDocument,
  numberingContinuity,
  supplierStats,
  remindersDocuments,
  rfqRefSweep,
  rfqDraft,
  rfqSent,
  researchRun,
  chaseSchedule,
  followUpTick,
  poReceived,
  remindersAdvance,
  productionStatus,
  shippingChecklist,
  exceptionsDetect,
  partsStatsRefresh,
  catalogueSuggestScan,
  catalogueStatusSync,
  notifyResolveSweep,
  notifyDispatch,
  briefMorning,
  briefEvening,
  searchReindex,
  recordOperationExpire,
  tenderPlanWatch,
  tenderMakesCheck,
  tenderBidpackBuild,
  reportsInsights,
  exportAll,
  retentionPurge,
  tokenRekey,
  backupStorageJob,
  backupReminders,
  paymentReminders,
  paymentsPrepare,
  zohoObjectChanged,
  zohoReconcile,
  revisionReady,
  validityWatch,
  rfqChange,
  rfqQuestion,
  fxFetch,
  quoteCapture,
  landedCompute,
  fxRepriceCheck,
  intakeConsume,
  intakeSweep,
  intakeHealth,
  visitorMailSend,
  callbackAlert,
  resendEvent,
  zohoPoll,
  zohoPush,
  importHistory,
  importBatchPoll,
  importUndo,
  importAccept,
]
