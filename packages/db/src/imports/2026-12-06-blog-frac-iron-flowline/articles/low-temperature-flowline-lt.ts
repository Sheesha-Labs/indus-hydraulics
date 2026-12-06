import type { BlogArticleSeed } from '../shared'

/**
 * -LT low-temperature Weco and Chiksan flowline: what the suffix means, which products have it, and the
 * elastomer temperature limits.
 * Facts used (research folder TechnipFMC/_blog): catalogue-general.md (Weco and Chiksan low temperature
 * equipment and low temperature ranges; typical recommended temperature ranges table; Sour gas / flow rates
 * section for the sour Charpy figure; warnings and cautions); the "Low-temperature versions" text and -LT
 * part-number rows in facts/ for ULT-1 to ULT-4, CV-TE, CV-ILF, CV-DART, SJ-LS10, SJ-LS15, SJ-LS20, SJ-TSI-3,
 * SJ-TSI-4, CC-HOSE, FIT-*, PUP-*, BFV-12, BFV-12N, BFV-22, BFV-22L (counts of rows ending -LT).
 * Weco, Chiksan and Coflexip are registered trademarks of TechnipFMC.
 */
const ARTICLE: BlogArticleSeed = {
  slug: 'low-temperature-flowline-lt',
  title: '-LT low-temperature flowline: the −40 °F Charpy test, the seals and the elastomer limits',
  excerpt:
    'TechnipFMC builds standard-service Weco and Chiksan flowline for use to −40 °F, with an -LT suffix on the part number. This guide explains what changes in an -LT assembly, which products have one, and how seal choice sets the real temperature limits of the iron.',
  categorySlug: 'frac-iron-flowline',
  authorSlug: 'ayush-bhatia',
  seoTitle: '-LT Low-Temperature Flow Iron Explained',
  seoDescription:
    'What the -LT suffix means on Weco and Chiksan flow iron: -40 °F Charpy testing, low-temperature seals, which products have -LT numbers and seal limits.',
  focusKeyword: 'low temperature flow iron',
  publishedAt: '2026-12-06T15:00:00.000Z',
  bodyBlocks: [
    {
      type: 'direct_answer',
      question: 'What does -LT mean on a Weco or Chiksan part number?',
      answer:
        'It marks TechnipFMC’s low-temperature version of a standard-service product, for use down to −40 °F (−40 °C). The part number is the standard number with -LT added. The pressure-containing metal parts are Charpy impact tested at −40 °F, and the assembly is fitted with low-temperature seals.',
    },
    {
      type: 'key_takeaways',
      items: [
        'An -LT assembly differs from its standard twin in two ways: Charpy impact testing of the pressure-containing metal parts at −40 °F, and low-temperature seals. The figure, size, pressure and ends stay the same.',
        'Seals set the working range of standard iron. With nitrile in alloy steel standard service, TechnipFMC gives −20 °F to 240 °F; the -LT build is for colder service.',
        'TechnipFMC marks each -LT part as STD (standard product) or CF (consult factory), so we confirm availability and lead time at quotation.',
        'Sour gas builds are separate: TechnipFMC gives winterized nitrile in alloy steel sour service a range from −50 °F to 240 °F.',
        'Never assume a standard part can be used cold. TechnipFMC’s warnings say freezing lowers the impact strength of ferrous products.',
      ],
    },
    {
      type: 'lead',
      html: 'Most flow iron in the Gulf is not asked to work near freezing. But frac and cementing iron moves between regions, and a spread working in a cold climate needs iron that was tested for it. TechnipFMC’s answer is the <strong>-LT</strong> suffix on its Weco® and Chiksan® flowline. This guide explains what the suffix covers, which products have it, and how to read the seal temperature table. The wider ranges are on the <a href="/brands/technipfmc">TechnipFMC brand page</a>, and for basic flow iron see <a href="/blog/flow-iron-explained">flow iron explained</a>. Weco, Chiksan and Coflexip are registered trademarks of TechnipFMC.',
    },
    { type: 'section_head', number: '/01', title: 'What the -LT build changes.', anchor: 'what-changes' },
    {
      type: 'paragraph',
      html: 'TechnipFMC states that its standard-service low-temperature equipment is for use to −40 °F (−40 °C). Part numbers carry an -LT suffix added to the standard part number. Two things differ. First, the pressure-containing metallic components are Charpy tested at −40 °F, which tests for brittle fracture at low temperature. Second, the seals are low-temperature seals. The product design does not change, so an -LT swivel joint, valve or pup joint is the same figure, size and rating as the standard part. For example, the 3 inch ULT 150 plug valve 3265125 has a low-temperature twin, 3265125-LT, with the same Fig 1502 F×M ends.',
    },
    {
      type: 'paragraph',
      html: 'Sour gas equipment has its own low-temperature measure: TechnipFMC states that sour-service body components are alloy steel meeting NACE MR-01-75 at a maximum 22 HRC hardness and are Charpy impact tested to −50 °F (−46 °C). The sour side is covered in <a href="/blog/sour-gas-flowline-nace">sour gas flowline under NACE MR0175</a>.',
    },
    { type: 'section_head', number: '/02', title: 'Which products have -LT numbers.', anchor: 'products' },
    {
      type: 'paragraph',
      html: 'The catalogue’s -LT tables cover cementing and circulating hose, ULT plug valves, check valves, butterfly valves, Longsweep and TripleStep swivel joints, fittings (elbows, tees, crosses, laterals and wyes), and pup joints, both integral and NPS. Each is marked STD or CF. Across the TechnipFMC listings on our site there are 469 -LT part numbers. The numbers are in the size tables of <a href="/p/technipfmc-weco-ult-plug-valve-3-inch">the 3 inch ULT</a>, <a href="/p/technipfmc-weco-top-entry-check-valve-2-3-4-inch">the top-entry check valve</a>, <a href="/p/technipfmc-chiksan-longsweep-swivel-joint-1502-15000-psi">the LS15 swivel</a>, <a href="/p/technipfmc-chiksan-triplestep-swivel-joint-3-inch">the 3 inch TripleStep</a> and <a href="/p/technipfmc-weco-pup-joint-nps-fig-1502">the NPS 1502 pup joint</a>. How those valves are built is in <a href="/blog/weco-ult-plug-valve">the ULT plug valve guide</a> and <a href="/blog/weco-check-valve-selection">the check valve guide</a>.',
    },
    {
      type: 'comparison_table',
      caption: '-LT part numbers listed per product group (TechnipFMC catalogue)',
      columns: ['Product', '-LT numbers', 'Where to read them'],
      rows: [
        { cells: ['ULT plug valves, 1" to 4"', '2, 1, 5 and 4 (by size)', 'ULT 3 inch and the other ULT listings'] },
        { cells: ['Top-entry check valves', '15', 'Top-entry listing'] },
        { cells: ['In-line flapper and dart check valves', '4 and 5', 'Flapper and dart listings'] },
        { cells: ['Longsweep swivels LS10, LS15, LS20', '14, 24 and 6', 'LS15 listing and its siblings'] },
        { cells: ['TripleStep swivels, 3" and 4"', '12 and 8', 'TSi 3 inch'] },
        { cells: ['Cementing and circulating hose', '5', 'C&C hose listing'] },
        { cells: ['Pup joints, integral Fig 1502 and 2002', '24 and 6', 'Integral pup listings'] },
        { cells: ['Pup joints, NPS Fig 1502 and 602/1002', '77 and 39', 'NPS 1502 listing'] },
        { cells: ['Butterfly valves, Models 12, 12N, 22, 22L', '10, 5, 9 and 14', 'Butterfly valve listings'] },
      ],
    },
    {
      type: 'paragraph',
      html: 'Weco wing unions are missing from that table: the union listings carry no -LT numbers. The temperature table below gives plain no-seal wing unions in ductile iron and carbon steel ranges that start at 20 °F and 0 °F, so for a cold-weather union ask us and do not assume the -LT range covers it. Butterfly valves are a special case: their seat materials are listed with ranges that start between −20 °F and 0 °F, so ask which seat an -LT butterfly valve carries.',
    },
    { type: 'section_head', number: '/03', title: 'The elastomer limits that set the range.', anchor: 'elastomers' },
    {
      type: 'paragraph',
      html: 'The coldest a piece of flow iron can work is set by the metal and the seal together. TechnipFMC publishes typical recommended temperature ranges by seal material and by product line. These are the ones that matter for wing unions, swivel joints, plug valves, check valves, fittings and pup joints:',
    },
    {
      type: 'comparison_table',
      caption: 'Typical Weco and Chiksan recommended temperature ranges by seal and body material (TechnipFMC)',
      columns: ['Seal', 'Body material and service', 'Range'],
      rows: [
        { cells: ['No seal (wing union)', 'Ductile iron', '20 °F (−7 °C) to 300 °F (149 °C)'] },
        { cells: ['No seal (wing union)', 'Carbon steel', '0 °F (−18 °C) to 300 °F (149 °C)'] },
        { cells: ['Nitrile', 'Ductile iron', '20 °F (−7 °C) to 240 °F (116 °C)'] },
        { cells: ['Nitrile', 'Carbon steel', '0 °F (−18 °C) to 240 °F (116 °C)'] },
        { cells: ['Nitrile', 'Alloy steel, standard service', '−20 °F (−29 °C) to 240 °F (116 °C)'] },
        { cells: ['Winterized nitrile', 'Alloy steel, sour gas service', '−50 °F (−46 °C) to 240 °F (116 °C)'] },
        { cells: ['HNBR', 'Ductile iron', '20 °F (−7 °C) to 300 °F (149 °C)'] },
        { cells: ['HNBR', 'Carbon steel, alloy steel standard and sour', '10 °F (−12 °C) to 300 °F (149 °C)'] },
        { cells: ['Viton', 'All body materials listed', '20 °F (−7 °C) to 300 °F (149 °C)'] },
      ],
    },
    {
      type: 'paragraph',
      html: 'Two points follow. First, the coldest standard-service range in the table is −20 °F, so a standard assembly is not rated for −40 °F service. Second, the ductile iron and carbon steel ranges start at 20 °F and 0 °F, and the -LT tables cover the alloy steel flowline products. Our listing of <a href="/p/technipfmc-chiksan-low-pressure-swivel-joint">Chiksan low-pressure swivel joints</a> in ductile iron and carbon steel carries no -LT numbers.',
    },
    { type: 'section_head', number: '/04', title: 'Ordering an -LT part.', anchor: 'ordering' },
    {
      type: 'prose',
      html: '<ul><li><strong>Quote the full number.</strong> Send the part number with its suffix, for example P539257-LT. If the nameplate shows only the standard number, say that the iron is for cold service and we match the -LT twin.</li><li><strong>Expect some consult-factory items.</strong> TechnipFMC marks some -LT numbers as CF. We confirm availability when we quote and do not state stock.</li><li><strong>Match the whole line.</strong> A single standard component in an -LT line is a cold-weather weak point. Check swivels, valves, pups and fittings together.</li><li><strong>Check the seal.</strong> The -LT build fits low-temperature seals. If the fluid or heat is unusual, tell us the fluid and the temperature range and we confirm the seal.</li><li><strong>Handle it with care when cold.</strong> TechnipFMC’s warnings say freezing lowers the impact strength of ferrous products, and they say never to strike a pressurised connection.</li></ul>',
    },
    {
      type: 'callout',
      tone: 'note',
      title: 'Pressure rating does not change',
      body: 'The -LT suffix does not alter the figure or the pressure class. A 15,000 psi Fig 1502 part has a 15,000 psi -LT twin. What changes is the Charpy test temperature and the seal material.',
    },
    {
      type: 'product_embed',
      heading: 'Products with -LT versions',
      skus: ['IH-FMC-ULT-3', 'IH-FMC-CV-TE', 'IH-FMC-SJ-LS15', 'IH-FMC-SJ-TSI-3', 'IH-FMC-PUP-NPS-1502', 'IH-FMC-FIT-TEE-1502'],
    },
    {
      type: 'category_link',
      slug: 'flow-iron-swivel-joints',
      label: 'Flow iron swivel joints',
      blurb: 'Chiksan Longsweep and TripleStep swivels with their -LT part numbers.',
    },
    {
      type: 'category_link',
      slug: 'flow-iron-pup-joints',
      label: 'Flow iron pup joints',
      blurb: 'Integral and NPS pup joints, standard and -LT.',
    },
    {
      type: 'faq_block',
      items: [
        {
          question: 'Is an -LT part a different pressure class?',
          answer:
            'No. The -LT suffix changes the Charpy test temperature and the seals, not the figure, size or pressure rating.',
        },
        {
          question: 'Can I mix -LT and standard parts in one line?',
          answer:
            'The catalogue gives no rule for mixing, but a standard part is not Charpy tested at −40 °F, so the line is only as cold-rated as its weakest part. For a cold-weather job, we suggest quoting the whole line in -LT.',
        },
        {
          question: 'What is the lowest temperature for sour gas iron?',
          answer:
            'TechnipFMC gives winterized nitrile in alloy steel sour gas service a range down to −50 °F (−46 °C), and sour body components are Charpy tested to −50 °F.',
        },
        {
          question: 'Are -LT parts in stock?',
          answer:
            'We cannot say from the catalogue. TechnipFMC marks some -LT parts consult-factory, so we confirm availability and lead time on each quotation.',
        },
      ],
    },
    {
      type: 'related_articles',
      slugs: ['sour-gas-flowline-nace', 'weco-ult-plug-valve', 'weco-check-valve-selection', 'flow-iron-explained'],
    },
    {
      type: 'cta_block',
      heading: 'Need low-temperature iron?',
      body: 'Send the TechnipFMC part numbers with -LT, or a list of the line by size, figure and pressure with the lowest temperature on the job. We confirm each part and its availability.',
      quoteLabel: 'Ask for a quotation',
    },
  ],
}

export default ARTICLE
