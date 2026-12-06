import { primaryDatasheet } from '@indus/domain'

/**
 * The datasheet action every product page offers.
 *
 * One standard block on every PDP, listed or future, whether or not a PDF has
 * been attached yet. Both actions open the datasheet form
 * (components/datasheet): with an open datasheet attached the form opens it
 * in a new tab; otherwise the form records a request.
 *
 * Only a document whose kind IS `datasheet` counts — never a service manual
 * that happens to come first. The page carries no download URL: the form's
 * server action returns it once the visitor has filled the form in.
 */
export type DatasheetLink = { action: 'download'; language: string } | { action: 'request' }

type Doc = { kind: string; language: string; isGated: boolean }

export function productDatasheetLink(documents: readonly Doc[]): DatasheetLink {
  const sheet = primaryDatasheet(documents)
  return sheet && !sheet.isGated
    ? { action: 'download', language: sheet.language }
    : { action: 'request' }
}
