import {
  CATALOGUES,
  buildBreadcrumbLd,
  buildItemListLd,
  catalogueTotals,
  enquiryMailto,
} from '@indus/domain'
import { JsonLd, buildWhatsappHref } from '@indus/ui'
import CataloguesHub from '../../../components/catalogues/CataloguesHub'
import { catalogueFileUrl } from '../../../lib/catalogues'
import type { ResourceCtaCopy } from '../../../lib/resources-content'
import { pageMetadata, urlFor } from '../../../lib/seo'
import { getStoreSettings } from '../../../lib/store-settings'

/**
 * `/catalogues` — the hub for the two downloadable catalogues.
 *
 * The cards, counts and contents come from the registry in
 * `@indus/domain/catalogues`, so the page, the download redirect and the
 * structured data quote the same numbers. The PDFs are not in the repository:
 * the download buttons point at `/catalogues/{slug}/download`, which records
 * the click and redirects to the file named by CATALOGUE_FILES_BASE_URL. Until
 * that is set the buttons read "Request" and open an email.
 *
 * Statically rendered, revalidated hourly. The only live read is the contact
 * block (store settings), which fails to defaults.
 */

const totals = catalogueTotals()

export const metadata = pageMetadata({
  title: 'Hydraulic Hose and Fittings Catalogues — PDF Download',
  description:
    `Download the Indus Hydraulics catalogues: ${totals.constructions} hose constructions from 3 to 102 mm ` +
    `with pressures and standards, and ${totals.partNumbers.toLocaleString('en-GB')} dimensioned fitting part numbers across 14 families.`,
  path: '/catalogues',
})

export const revalidate = 3600

const CTA: ResourceCtaCopy = {
  eyebrow: 'Need a hand',
  heading: 'Not sure which size or connection?',
  headingEmphasis: 'Send us the list.',
  body: 'Send the hose sizes, constructions and fittings you buy most, or a photo of the part you want to match, and we will come back with a quote and a lead time.',
  checklist: [
    'Hose construction and bore, or a photo of the lay line',
    'End fittings and the angle between them',
    'Overall length and quantity',
    'Where it ships to',
  ],
  whatsappLabel: 'WhatsApp the desk',
  emailLabel: 'Email your list',
  phonePrefix: 'Or call',
}

export default async function CataloguesPage() {
  const settings = await getStoreSettings()
  const available = CATALOGUES.every((c) => catalogueFileUrl(c) !== null)

  return (
    <>
      <JsonLd
        data={[
          buildBreadcrumbLd({
            items: [
              { name: 'Home', url: urlFor('/') },
              { name: 'Catalogues', url: urlFor('/catalogues') },
            ],
          }),
          buildItemListLd({
            name: 'Indus Hydraulics catalogues',
            items: CATALOGUES.map((c) => ({ name: c.title, url: urlFor(`/catalogues#${c.slug}`) })),
          }),
        ]}
      />
      <CataloguesHub
        catalogues={CATALOGUES}
        totals={totals}
        available={available}
        cta={CTA}
        contact={{
          phone: settings.contactPhone,
          email: settings.contactEmail,
          whatsappHref: buildWhatsappHref(settings.contactPhone, 'Catalogue enquiry'),
          mailtoHref: enquiryMailto({ subject: 'Catalogue enquiry' }),
        }}
        requestHref={(title) => enquiryMailto({ subject: `Request: ${title}` })}
      />
    </>
  )
}
