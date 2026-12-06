import { enquiryMailto, primaryDatasheet } from '@indus/domain'

/**
 * The datasheet action every product page offers.
 *
 * One standard block on every PDP, listed or future, whether or not a PDF has
 * been attached yet:
 *
 *  - an attached, open datasheet  -> "Download", via /api/documents/<id>
 *  - none attached, or on request -> "Request", a mail to sales@ naming the
 *    part, so the visitor still has a route and the desk sees the demand
 *
 * Only a document whose kind IS `datasheet` counts. The card used to offer
 * `documents[0]`, which would have presented a service manual as the
 * datasheet. Pure, so the page stays prerenderable: the download route decides
 * access at request time.
 */
export type DatasheetLink =
  | { action: 'download'; href: string; title: string; language: string }
  | { action: 'request'; href: string }

type Doc = { id: string; kind: string; title: string; language: string; isGated: boolean }

export function productDatasheetLink(
  product: { sku: string; title: string; url: string },
  documents: readonly Doc[]
): DatasheetLink {
  const sheet = primaryDatasheet(documents)
  if (sheet && !sheet.isGated) {
    return {
      action: 'download',
      href: `/api/documents/${sheet.id}`,
      title: sheet.title,
      language: sheet.language,
    }
  }
  return { action: 'request', href: datasheetRequestHref(product) }
}

/** Mail to sales@ asking for one part's datasheet. */
export function datasheetRequestHref(product: { sku: string; title: string; url: string }): string {
  return enquiryMailto({
    subject: `Datasheet request: ${product.title} (${product.sku})`,
    body: [
      'Hello Indus Hydraulics,',
      '',
      `Please send the datasheet for: ${product.title}`,
      `Part number: ${product.sku}`,
      `Page: ${product.url}`,
      '',
      'Name:',
      'Company:',
    ].join('\n'),
  })
}
