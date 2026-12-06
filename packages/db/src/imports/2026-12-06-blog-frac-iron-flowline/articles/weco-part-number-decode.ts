import type { BlogArticleSeed } from '../shared'

/**
 * Reading TechnipFMC part numbers and the -LT description codes. Facts: _blog/facts/*.json (size-table rows for
 * IH-FMC-ULT-3/-4, CV-TE, SJ-LS10/-LS15/-LS20, PUP-NPS-1502, PUP-INT-1502, CC-HOSE, UNION-1502, UNION-SOUR, SJ-SOUR,
 * TPR), catalogue-general.md (low temperature section, flow-rate IDs, pup joint overview) and the catalogue's -LT
 * lists (research _raw/text.txt) for the description strings. Counts are from the listing rows (787 standard numbers).
 * Codes the facts do not define are listed as undocumented, not guessed.
 */
const ARTICLE: BlogArticleSeed = {
  slug: 'weco-part-number-decode',
  title: 'Reading TechnipFMC part numbers and the -LT description codes',
  excerpt:
    'TechnipFMC flowline part numbers come in three shapes: a P and six digits, seven digits, and nine digits for Coflexip. The -LT suffix marks low-temperature builds, and its list descriptions carry codes such as ULTA030 15K 1502 FXM. This guide decodes what the catalogue shows and says plainly where it does not.',
  categorySlug: 'frac-iron-flowline',
  authorSlug: 'ayush-bhatia',
  seoTitle: 'TechnipFMC Part Numbers and -LT Codes',
  seoDescription:
    'Decode TechnipFMC Weco and Chiksan part numbers: P-prefixed and 7-digit formats, the -LT low-temperature suffix and list codes like ULTA030 15K 1502 FXM.',
  focusKeyword: 'weco part number',
  publishedAt: '2026-12-06T21:00:00.000Z',
  bodyBlocks: [
    {
      type: 'direct_answer',
      question: 'How do I read a TechnipFMC Weco or Chiksan part number?',
      answer:
        'Treat the number as an opaque identifier for a complete assembly: a P and six digits, or seven digits, or nine digits for Coflexip pipe. The catalogue gives no rule for reading size or pressure out of the digits. A -LT suffix on the end marks the low-temperature build of the same part, Charpy tested at −40 °F and fitted with low-temperature seals. The size, figure and service are in the description beside it.',
    },
    {
      type: 'key_takeaways',
      items: [
        'Our listings carry 720 TechnipFMC numbers: 354 with a P and six digits, 353 with seven digits and 13 with nine digits (Coflexip).',
        'A P prefix does not mark a product line: P-numbers and 7-digit numbers sit side by side inside the same family, such as the 3-inch ULT plug valve.',
        'Every one of the 469 -LT numbers in our listings is a standard number plus the suffix, and TechnipFMC marks each as STD or consult-factory (CF).',
        'The -LT lists describe each part in a compact code. Size, pressure, figure, ends and length can be read from it and checked against the size table; several segments are not defined in the catalogue.',
        'Where a description and the catalogue table disagree, treat the description as a hint and confirm the part before ordering.',
      ],
    },
    {
      type: 'lead',
      html: 'People ask us whether a number like P508592 or 3265904 means something. For most of the range the answer is no: it is a reference for a complete assembly, and the details sit in the catalogue row. But the low-temperature lists add a description string that does look like a code, and a good deal of it can be decoded by checking it against the size table. This guide shows what can be decoded and what cannot. It covers <a href="/brands/technipfmc">TechnipFMC Weco®, Chiksan® and Coflexip® flowline equipment</a>. These are registered trademarks of TechnipFMC.',
    },
    { type: 'section_head', number: '/01', title: 'Three shapes of number.', anchor: 'formats' },
    {
      type: 'comparison_table',
      caption: 'TechnipFMC part-number formats in our 57 listings (standard numbers, counted from the size tables)',
      columns: ['Format', 'Example', 'Where it appears', 'Count'],
      rows: [
        { cells: ['P + six digits', 'P508592, P516114', 'Pup joints, fittings, plug and check valves, swivels', '354'] },
        { cells: ['Seven digits', '3265904, 3139475, 3227493', 'The same families, plus butterfly valves, handles and unions', '353'] },
        { cells: ['Nine digits', '102079794, 101754846', 'Coflexip flexible pipe only', '13'] },
        { cells: ['Indus reference code', 'SG-1502-2, TPR-PM200', 'Rows where TechnipFMC prints no number: sour unions and swivels, TPR, coiled tubing swivels, manifold trailers', '67'] },
      ],
    },
    {
      type: 'paragraph',
      html: 'Two points follow. First, the P is part of the number. P508592 and 508592 are not the same string, and a supplier who drops the P is guessing. Second, the catalogue gives no rule for when a part has a P. Look at the <a href="/p/technipfmc-weco-ult-plug-valve-3-inch">3-inch ULT plug valve</a>: 3265904 and P519087 are both ULT valves. The same mix appears in the <a href="/p/technipfmc-weco-pup-joint-nps-fig-1502">NPS pup joints</a>. Our own reference codes (SG-, SJSG-, SJLP-, CT-, TPR-, AFAM) exist only where the catalogue prints no number, such as the sour-gas wing unions, and we quote the TechnipFMC number for those at order.',
    },
    {
      type: 'paragraph',
      html: 'Numbers also identify complete assemblies, not pieces. The wing union tables give a part number for each complete union, and no individual nut, male sub, female sub or seal-ring numbers are printed. That is why a repair needs the figure number, size and pressure rating stamped on the nut and sub, as explained in <a href="/blog/hammer-union-figure-numbers">hammer union figure numbers</a>.',
    },
    { type: 'section_head', number: '/02', title: 'What the -LT suffix means.', anchor: 'lt' },
    {
      type: 'paragraph',
      html: 'TechnipFMC offers standard-service low-temperature equipment for use down to −40 °F (−40 °C). The part number is the standard number with an -LT suffix. The assembly has its pressure-containing metal parts Charpy tested to −40 °F and uses low-temperature seals. In our listings there are 469 -LT numbers across 30 listings, and every one has a standard twin. The catalogue’s swivel pages print -LT numbers beside standard ones without defining the suffix; the low-temperature pages define it. Each -LT line is marked STD (standard product) or CF (consult factory), so the existence of a number is not a promise of availability, and we confirm before quoting.',
    },
    {
      type: 'paragraph',
      html: 'The -LT lists cover C&C hose, ULT plug valves, check valves, butterfly valves, Longsweep and TripleStep swivels, fittings and pup joints. What the suffix does not do is raise the pressure or change the figure: the pressure and ends of P508592-LT are the same as P508592. The seal and temperature side is in <a href="/blog/low-temperature-flowline-lt">the low-temperature flowline guide</a>.',
    },
    { type: 'section_head', number: '/03', title: 'Decoding the description strings.', anchor: 'descriptions' },
    {
      type: 'paragraph',
      html: 'The low-temperature lists print a description for each number. We checked each segment against the size-table row for the same part, and the table below shows only readings the data supports.',
    },
    {
      type: 'comparison_table',
      caption: 'Description codes checked against the size tables',
      columns: ['Code', 'Segment', 'Reading', 'How we know'],
      rows: [
        { cells: ['ULTA030 15K 1502 FXM 2.75B W/PLG CAP BNO (3265904–LT in the catalogue list)', 'ULT', 'Weco ULT plug valve', 'Row is a ULT 150 plug valve'] },
        { cells: ['', '030', 'Size 3 inch', 'ULTA010, 020, 040 sit on the 1, 2 and 4-inch valves'] },
        { cells: ['', '15K 1502', '15,000 psi, Weco Fig 1502', 'Row: 15,000 psi, Fig 1502'] },
        { cells: ['', 'FXM', 'Female by male ends', 'The same 15,000 psi valve is listed as Fig 1502 F×M on row 3265125'] },
        { cells: ['', '2.75B', 'Equals the 3-inch ULT150 bore ID, 2.750 in.', 'Flow-rate table; the B is not defined'] },
        { cells: ['', 'BRC032, BRC052', 'Seen only on hydraulic-actuator valves', 'Pattern in the rows; not defined'] },
        { cells: ['', 'DT-36, DT-90, DT-140', 'Seen only on handwheel gear-operator valves', 'Pattern in the rows; not defined'] },
        { cells: ['CVA020 TE 15K 1502 MXF BNO (P530589-LT)', 'CV, TE', 'Check valve, top entry', 'Row is a top-entry check valve'] },
        { cells: ['', '020', 'Size 2 inch', 'Row is 2 inch; CVA030 and CVA040 sit on 3 and 4-inch valves'] },
        { cells: ['', '15K 1502, MXF', '15,000 psi, Fig 1502, male by female', 'Row: 15,000 psi, Fig 1502 M×F'] },
        { cells: ['', 'REVERSE FLOW', 'Reverse-flow valve', 'Row type says reverse flow'] },
        { cells: ['HA020 1502 060.00 NPST MXF RET NUT BNO (P508592-LT)', 'HA020 1502', '2-inch, Fig 1502 pup joint', 'Row: 2-inch Fig 1502 pup'] },
        { cells: ['', '060.00', 'Length in inches: 60 in. = 5 ft (1,524 mm)', '036.00 = 3 ft, 072.00 = 6 ft, 120.00 = 10 ft on matching rows'] },
        { cells: ['', 'NPST', 'Non-pressure-seal design', 'Catalogue: NPS and NPST designs'] },
        { cells: ['', 'INT, RN, RET NUT', 'INT = integral. RN and RET NUT appear on rows with a retention shoulder', 'Pattern in the rows; not defined'] },
        { cells: ['LA020 LS15 50U 0OO B MXF BNO (3139475-LT)', 'LA020', '2-inch Longsweep swivel', 'Row: 2-inch LS15 swivel'] },
        { cells: ['', 'LS15', 'Longsweep LS15, 15,000 psi', 'Row model'] },
        { cells: ['', '50U', 'Style 50; 60U is Style 60, 20U is Style 20', 'Rows 3139475, 3144630 and 3144126'] },
        { cells: ['', 'MXF', 'Male by female', 'Row: Fig 1502 M×F'] },
      ],
    },
    {
      type: 'paragraph',
      html: 'Read together, the pattern is a product prefix with a size (ULTA030, CVA020, HA020, LA020), then pressure or model, then figure and ends. For a hose, <strong>HA020 LS10 55T1 120.00 1502</strong> reads as a 2-inch Longsweep hose of 120 in. (10 ft), Fig 1502, and the matching row is 3144394, a 10 ft threaded hose with Style 50/50 swivels. That agrees with the catalogue’s C&C hose description. The swivel style digits track the style: <a href="/blog/chiksan-swivel-joint-styles">Chiksan style 20, 30, 50 and 60</a> are explained separately. The Longsweep ten-thousand swivels (LS10) are threaded and read 50T where the union-end LS15 and LS20 read 50U, a consistent pattern across the lists that the catalogue does not state.',
    },
    { type: 'section_head', number: '/04', title: 'Where the code is not documented.', anchor: 'undocumented' },
    {
      type: 'paragraph',
      html: 'Some segments we cannot decode, and we would rather say so than guess. The catalogue does not define: the A in ULTA, CVA, HA, LA and TSIA, or the G in CVG020 and CVG030 (CVG020 TE 10K 1502 describes a 10,000 psi sour-gas row, but the letter itself is not explained); the B after bore sizes such as 2.75B; BNO, HNO and VIO; 0OO B and T1 in the swivel and hose codes; W/PLG CAP and VENT CAP beyond their literal words; U versus plain K in 15KU and 150U; DN; and 4140 on the 1-inch pups. The BRC and DT numbers follow actuator and handwheel valves in every row we checked, but TechnipFMC does not say what they stand for. If your nameplate or parts list carries one of these, send the whole string and we match it to the row.',
    },
    {
      type: 'callout',
      tone: 'warning',
      title: 'The description is not the table',
      body: 'In two rows the description reads MXF while the catalogue table gives the ends as F×M (P537198 and P537196, check valves). TechnipFMC’s own catalogue also prints a different pressure and figure for two in-line flapper check valves (P524738 and P519734) in its table and in its -LT list. We do not restate either; the correct rating and ends are confirmed at order. Never order on the description alone.',
    },
    { type: 'section_head', number: '/05', title: 'What to send us.', anchor: 'ordering' },
    {
      type: 'paragraph',
      html: 'Send the part number exactly as stamped, with or without the -LT suffix, and any description string from the parts list. If the number is missing, send the size, figure number, pressure, end configuration and service, including whether it is sour. Add the length for a pup joint or hose, and the style for a swivel. For repair parts, ask for the genuine kit: <a href="/p/technipfmc-weco-check-valve-repair-kits-elastomer-sets">check valve kits</a> have their own numbers listed against each valve. Do not mix sour and standard parts; check the stamp as described in <a href="/blog/flowline-inspection-gcc">flow iron inspection</a>.',
    },
    {
      type: 'category_link',
      slug: 'flow-iron-pup-joints',
      label: 'Flow iron pup joints',
      blurb: 'Integral and NPS pup joints in Fig 602, 1002, 1502 and 2002, with -LT numbers where TechnipFMC lists them.',
    },
    {
      type: 'category_link',
      slug: 'flow-iron-swivel-joints',
      label: 'Flow iron swivel joints',
      blurb: 'Longsweep and TripleStep swivels by style, size and figure.',
    },
    {
      type: 'product_embed',
      heading: 'Listings used in the examples',
      skus: ['IH-FMC-ULT-3', 'IH-FMC-CV-TE', 'IH-FMC-PUP-NPS-1502', 'IH-FMC-SJ-LS15', 'IH-FMC-CC-HOSE', 'IH-FMC-PUP-INT-1502'],
    },
    {
      type: 'faq_block',
      items: [
        {
          question: 'Is a P-number older or newer than a seven-digit number?',
          answer: 'The catalogue does not say. Both formats appear in the same product families, so use the number as printed.',
        },
        {
          question: 'Can I order the -LT part for a standard line?',
          answer: 'The -LT part has the same size, pressure and ends as its standard twin, with low-temperature seals and Charpy-tested metal. Fit rules still apply: never mix figure numbers or pressure ratings.',
        },
        {
          question: 'What does CF mean in the -LT list?',
          answer: 'Consult factory. It is the opposite of STD (standard product). We confirm availability and price when we quote.',
        },
        {
          question: 'Where do I find the pup joint length in a code?',
          answer: 'In the number with two decimals: 060.00 is 60 inches, which is 5 ft. We checked it against the 3, 5, 6 and 10 ft rows.',
        },
      ],
    },
    {
      type: 'related_articles',
      slugs: ['technipfmc-flowline-guide', 'low-temperature-flowline-lt', 'integral-vs-nps-pup-joints', 'hammer-union-figure-numbers', 'flowline-inspection-gcc'],
    },
    {
      type: 'cta_block',
      heading: 'Got a part number to match?',
      body: 'Send it from the nameplate or parts list, with or without -LT, and we confirm the genuine TechnipFMC part and its ratings.',
      quoteLabel: 'Ask for a quotation',
    },
  ],
}

export default ARTICLE
