import 'server-only'
import { registerStageHandler } from '../stages'
import { composeStage } from './compose'
import { LEGACY_PARTS } from './legacy-admin'
import { MAIL_PARTS } from './mail'
import { buildPriceCandidates } from './prices'
import { storeNumberingEvidence } from './numbers'
import { UPLOADED_PART } from './uploaded-files'
import { ZOHO_PART } from './zoho'

/**
 * The import's stages and the sources each reads (S20-T02b). Imported once where ops.import.history loads.
 *   reading_mail         mail (backfill)
 *   finding_companies    mail, old admin
 *   finding_enquiries    mail, old admin
 *   reading_attachments  mail (sent attachment names), old admin (quotation PDFs), dropped folders
 *   matching_zoho        Zoho Books
 * Before "Ready to review": price history candidates and the INDUS/Q evidence per source.
 */
registerStageHandler('reading_mail', composeStage('reading_mail', [MAIL_PARTS.reading]))
registerStageHandler(
  'finding_companies',
  composeStage('finding_companies', [MAIL_PARTS.companies, LEGACY_PARTS.companies])
)
registerStageHandler(
  'finding_enquiries',
  composeStage('finding_enquiries', [MAIL_PARTS.enquiries, LEGACY_PARTS.enquiries])
)
registerStageHandler(
  'reading_attachments',
  composeStage('reading_attachments', [
    MAIL_PARTS.attachments,
    LEGACY_PARTS.attachments,
    UPLOADED_PART,
  ])
)
registerStageHandler('matching_zoho', composeStage('matching_zoho', [ZOHO_PART]))

/** The last step before review opens. */
export async function finaliseImport(jobId: string) {
  const prices = await buildPriceCandidates(jobId)
  const numbering = await storeNumberingEvidence(jobId)
  return { prices, numbering }
}
