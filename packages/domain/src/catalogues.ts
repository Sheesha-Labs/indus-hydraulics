/**
 * The downloadable catalogues, as data.
 *
 * One registry feeds the `/catalogues` hub, the download route and the
 * structured data, so the page, the redirect and the numbers quoted in the copy
 * cannot disagree. The PDFs themselves are not in the repository: they are too
 * large, and they change with each edition. `fileName` is resolved against
 * `CATALOGUE_FILES_BASE_URL` by the download route (apps/web/src/lib/catalogues.ts).
 *
 * Counts are checked by `catalogues.test.ts` against the edition's own totals.
 */

export type CatalogueSlug = 'hose' | 'fittings'

export type CatalogueGroup = {
  /** A series code or a construction family, as printed in the catalogue. */
  code: string
  name: string
  /** What it covers, one line. */
  detail: string
  /** Constructions (hose) or part numbers (fittings). */
  count: number
}

export type Catalogue = {
  slug: CatalogueSlug
  title: string
  /** The edition code printed on the cover. */
  edition: string
  year: number
  pages: number
  summary: string
  facts: readonly { label: string; value: string }[]
  /** Heading for the contents list below the card. */
  groupsHeading: string
  /** Unit for `CatalogueGroup.count`. */
  countUnit: string
  groups: readonly CatalogueGroup[]
  /** File name under `CATALOGUE_FILES_BASE_URL`. */
  fileName: string
  cover: { src: string; alt: string; width: number; height: number }
}

export const CATALOGUES: readonly Catalogue[] = [
  {
    slug: 'hose',
    title: 'Hydraulic Hose Catalogue',
    edition: 'IH-HH-01',
    year: 2026,
    pages: 40,
    summary:
      'Every hose construction we supply and assemble, with dimensions, working and burst pressures, bend radius and weight for each bore, to the international standard named on the page.',
    facts: [
      { label: 'Constructions', value: '27' },
      { label: 'Bore range', value: '3–102 mm' },
      { label: 'Highest rated', value: '1,450 bar' },
      { label: 'Standards', value: 'EN 853 · 856 · 857, SAE 100' },
    ],
    groupsHeading: 'Hose constructions',
    countUnit: 'constructions',
    groups: [
      {
        code: 'Wire braid',
        name: 'One- and two-wire braid',
        detail: 'IH 1SN, 2SN, high-temperature, compact, uprated, pilot and R5 hose',
        count: 12,
      },
      {
        code: 'Suction & return',
        name: 'Helical wire and textile braid',
        detail: 'IH R4 and the half-bend-radius R4-XF',
        count: 2,
      },
      {
        code: 'Textile braid',
        name: 'Push-on, thermoplastic and PTFE',
        detail: 'IH R6-PO, R7 and PTFE',
        count: 3,
      },
      {
        code: 'Wire spiral',
        name: 'Four- and six-wire spiral',
        detail: 'IH 4SP, 4SH, R13, R15 and the thin-cover 4S-TC, 4S-TC+ and 6S-TC',
        count: 7,
      },
      {
        code: 'Cleaning',
        name: 'Jet-wash and waterblast',
        detail: 'IH JW1, JW2 and WB',
        count: 3,
      },
    ],
    fileName: 'indus-hydraulics-hydraulic-hose-catalogue.pdf',
    cover: {
      src: '/catalogues/cover-hose.jpg',
      alt: 'Cover of the Indus Hydraulic Hose Catalogue: hose assemblies above photographs of an excavator and an offshore rig',
      width: 800,
      height: 1132,
    },
  },
  {
    slug: 'fittings',
    title: 'Hydraulic Hose Fittings Catalogue',
    edition: 'IH-HF-01',
    year: 2026,
    pages: 325,
    summary:
      'Crimp fittings, ferrules, one-piece and push-to-connect fittings, swivel joints and accessories, dimensioned for every size, with a part number that names its series, connection, angle, hose size and port.',
    facts: [
      { label: 'Part numbers', value: '3,768' },
      { label: 'Families', value: '14' },
      { label: 'Connection styles', value: '222' },
      { label: 'Materials', value: 'Steel and stainless' },
    ],
    groupsHeading: 'Fitting families',
    countUnit: 'part numbers',
    groups: [
      {
        code: 'IH-MC',
        name: 'Compact two-piece fittings',
        detail: 'BSP and metric, for -04 to -06 hose',
        count: 40,
      },
      {
        code: 'IH-MF',
        name: 'Two-piece fittings, braid and textile hose',
        detail: 'JIC, ORFS, BSP, NPTF, SAE flanges, DIN, French metric and JIS',
        count: 1411,
      },
      {
        code: 'IH-HS / HSS',
        name: 'Heavy-duty spiral fittings',
        detail: 'Steel and stainless, -10 to -48',
        count: 646,
      },
      {
        code: 'IH-XS',
        name: 'Extra-heavy spiral fittings',
        detail: 'Flange, BSP and ferrule range, -24 to -48',
        count: 24,
      },
      {
        code: 'IH-NS',
        name: 'No-skive spiral fittings',
        detail: 'Spiral hose, -10 to -64',
        count: 344,
      },
      {
        code: 'IH-NX',
        name: 'No-skive spiral fittings, long form',
        detail: 'Code 62 flanges, -24 and -32',
        count: 10,
      },
      {
        code: 'IH-PO',
        name: 'Push-on barbed fittings',
        detail: 'BSP male and female, -04 to -16',
        count: 28,
      },
      {
        code: 'IH-AC',
        name: 'Accessories and flange clamps',
        detail: 'Sleeves, armour and SAE Code 61 and 62 clamps',
        count: 62,
      },
      {
        code: 'IH-OK',
        name: 'One-piece crimp fittings',
        detail: 'Hose sizes -06 to -32',
        count: 473,
      },
      {
        code: 'IH-OF',
        name: 'One-piece crimp fittings, small bore',
        detail: 'Hose sizes -03 to -16',
        count: 524,
      },
      {
        code: 'IH-PI',
        name: 'Plug-in hose inserts and adaptors',
        detail: 'With working pressure per size',
        count: 62,
      },
      {
        code: 'IH-FF / FD',
        name: 'Push-to-connect fittings',
        detail: 'Inserts and adaptors, fixed and disconnectable',
        count: 60,
      },
      {
        code: 'IH-RF',
        name: 'Swivel joints',
        detail: 'BSP, SAE, flange and DIN metric',
        count: 78,
      },
      {
        code: 'IH-AF',
        name: 'Adjustable flange fittings',
        detail: '45° and 90°, -12 to -20',
        count: 6,
      },
    ],
    fileName: 'indus-hydraulics-hydraulic-hose-fittings-catalogue.pdf',
    cover: {
      src: '/catalogues/cover-fittings.jpg',
      alt: 'Cover of the Indus Hydraulic Hose Fittings Catalogue: a stepped range of fittings from small to large bore on navy',
      width: 800,
      height: 1132,
    },
  },
] as const

export function getCatalogue(slug: string): Catalogue | undefined {
  return CATALOGUES.find((c) => c.slug === slug)
}

export function catalogueTotals() {
  return {
    catalogues: CATALOGUES.length,
    pages: CATALOGUES.reduce((n, c) => n + c.pages, 0),
    constructions: CATALOGUES.find((c) => c.slug === 'hose')!.groups.reduce(
      (n, g) => n + g.count,
      0
    ),
    partNumbers: CATALOGUES.find((c) => c.slug === 'fittings')!.groups.reduce(
      (n, g) => n + g.count,
      0
    ),
  }
}
