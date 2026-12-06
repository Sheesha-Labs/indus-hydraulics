import type { BlogArticleSeed } from '../shared'

/**
 * Sour gas flowline: Weco unions, Chiksan swivels, valves and Coflexip under NACE MR0175 as TechnipFMC states it.
 * Facts used (research folder TechnipFMC/_blog): catalogue-general.md (Sour gas service, Wing unions figure table,
 * Weco wing unions by figure, Flow rates / Sour gas, low temperature section, Coflexip H2S and CO2 limits,
 * warnings and cautions); facts/IH-FMC-UNION-SOUR.json, UNION-2202, SJ-SOUR, ULT-1, ULT-2, ULT-3, CV-TE, CV-KITS.
 * The catalogue pages disagree on the sour rating of Fig 1002 and Fig 1003, so those two are not tabulated here.
 * Weco, Chiksan and Coflexip are registered trademarks of TechnipFMC.
 */
const ARTICLE: BlogArticleSeed = {
  slug: 'sour-gas-flowline-nace',
  title: 'Sour gas flowline: Weco and Chiksan ratings, identification and NACE MR0175 limits',
  excerpt:
    'TechnipFMC makes sour gas Weco unions, Chiksan swivels, plug valves and check valves to NACE MR0175 and API RP 14E. This guide shows how sour ratings differ from standard ratings by figure, how to identify sour parts, and why sour and standard iron must never be mixed.',
  categorySlug: 'frac-iron-flowline',
  authorSlug: 'ayush-bhatia',
  seoTitle: 'Sour Gas Flow Iron: Weco and Chiksan NACE',
  seoDescription:
    'Sour gas Weco unions, Chiksan swivels and valves to NACE MR0175: ratings by figure against standard service, green paint, stamps, seals and what to send.',
  focusKeyword: 'sour gas flow iron nace',
  publishedAt: '2026-12-06T16:00:00.000Z',
  bodyBlocks: [
    {
      type: 'direct_answer',
      question: 'What makes flow iron sour gas rated?',
      answer:
        'TechnipFMC makes its sour gas Weco and Chiksan flowline in accordance with NACE MR0175 and API RP 14E. The body material is alloy steel, specially heat treated and 100% tested for controlled hardness, at a maximum of 22 HRC. The parts are stamped “Sour Gas” or “NACE MR-01-75” and painted olive green. Sour ratings are usually lower than the standard rating of the same figure.',
    },
    {
      type: 'key_takeaways',
      items: [
        'Sour builds are rated lower than standard builds for most figures: Fig 1502 is 15,000 psi standard but 10,000 psi sour, butt-weld or non-pressure seal ends only.',
        'Fig 2202 exists only as a sour gas union: 15,000 psi, 2 and 3 inch, butt-weld only. The catalogue’s union table gives Fig 2002 (20,000 psi) no sour rating.',
        'Identification is by olive green primer and a “Sour Gas” or “NACE MR-01-75” stamp. Sour parts can physically interchange with standard ones, so the paint and stamp are the safeguard.',
        'TechnipFMC does not warrant the performance of any elastomer in sour gas service. Send the H2S and CO2 content and the temperature when you enquire.',
        'Never use a standard part in sour service, and never mix sour and standard components in one line.',
      ],
    },
    {
      type: 'lead',
      html: 'Sour service is where a wrong part does the most damage, and where flow iron is easiest to get wrong because sour and standard parts can look alike. TechnipFMC marks its sour gas range of Weco® unions, Chiksan® swivels, plug valves and check valves so that it can be told apart at a glance, and rates each figure separately. This guide sets out those ratings and the identification rules. For how union figures are read in general, start with <a href="/blog/hammer-union-figure-numbers">hammer union figure numbers</a>. The sour unions are on the <a href="/c/hammer-unions-sour-gas-service">sour gas hammer unions</a> shelf, and the brand overview is on the <a href="/brands/technipfmc">TechnipFMC page</a>. Weco, Chiksan and Coflexip are registered trademarks of TechnipFMC.',
    },
    { type: 'section_head', number: '/01', title: 'What is different about sour gas iron.', anchor: 'what-is-different' },
    {
      type: 'paragraph',
      html: 'The catalogue states that sour gas flowline is made in accordance with NACE MR0175 and API RP 14E. The body components are alloy steel, specially heat treated for controlled hardness, and the subs and nuts of the unions are 100% tested for it. Controlled hardness is the point: it resists sulphide stress cracking, but it also lowers strength, which is why the sour rating of a figure is usually lower than its standard rating. TechnipFMC gives a maximum hardness of 22 HRC and Charpy impact testing to −50 °F (−46 °C) for sour body components. Sour products are marked and identified: raised or stamped lettering on the body and end connections, all sour gas products painted green, and a label showing the pressure rating and operating temperature range.',
    },
    {
      type: 'paragraph',
      html: 'Seals are the part TechnipFMC does not stand behind. Fluoroelastomer seals or O-rings are used in all sour gas unions, with a primary seal working alongside the metal-to-metal seal. TechnipFMC states that it does not warrant the performance of any elastomer for sour gas service, so the fluid, the H2S and CO2 content and the temperature decide whether the seal is suitable. We ask for them on every sour enquiry.',
    },
    { type: 'section_head', number: '/02', title: 'Union ratings: standard against sour, by figure.', anchor: 'unions' },
    {
      type: 'comparison_table',
      caption: 'Weco wing union cold working pressure, standard service against sour gas service, with the sour end restriction (TechnipFMC catalogue)',
      columns: ['Figure', 'Standard', 'Sour gas', 'Sour sizes and ends'],
      rows: [
        { cells: ['400', '4,000 psi to 4"; 2,500 psi 5" to 12"', 'Same as standard', 'Butt-weld only above 4"; line pipe thread not offered for sour'] },
        { cells: ['602', '6,000 psi, 1" to 4"', '6,000 psi', '1" to 4"'] },
        { cells: ['1502', '15,000 psi, 1" to 4"', '10,000 psi', 'Butt-weld or non-pressure seal (NPS) only'] },
        { cells: ['2002', '20,000 psi, 2" and 3"', 'No sour union rating in the table', 'Confirm at quotation'] },
        { cells: ['2202', 'No standard build', '15,000 psi', '2" and 3", butt-weld only'] },
      ],
    },
    {
      type: 'paragraph',
      html: 'The sour union listing also shows Fig 1002 and Fig 1003 sour builds. TechnipFMC’s catalogue pages are not consistent on those two ratings, so we confirm them at quotation rather than print them here. The detail for every sour figure is on <a href="/p/technipfmc-weco-sour-gas-wing-unions-nace">the sour gas wing union listing</a>, and the 15,000 psi union has its own page: <a href="/p/technipfmc-weco-figure-2202-wing-union">the Fig 2202 wing union</a>, part numbers 3235746 (2 inch) and 3257994 (3 inch). For how 2202 compares with 1502, 1505 and 2002 for standard service, see <a href="/blog/weco-1502-1505-2002-2202">choosing 1502, 1505, 2002 or 2202</a>.',
    },
    { type: 'section_head', number: '/03', title: 'Swivel joints for sour service.', anchor: 'swivels' },
    {
      type: 'paragraph',
      html: 'Chiksan® sour gas swivels are made to the same NACE MR0175 and API RP 14E basis. The special feature is the bearing: sour-service steel is heat treated for controlled hardness, so it is not hard enough to carry a bearing load, and TechnipFMC fits patented snap-in ball races that give a hard bearing surface. Elastomeric packing with a stainless anti-extrusion ring and a secondary O-ring keep line fluid off the races. A leak-detection port sits between the packing and the O-ring: any leakage past the packing is forced out through the port, which tells you the packing needs replacing. Sour swivels come with integral Weco wing union ends.',
    },
    {
      type: 'comparison_table',
      caption: 'Chiksan sour gas swivel joint ratings by series (TechnipFMC catalogue)',
      columns: ['Series', 'Sizes', 'Ends', 'Pressure'],
      rows: [
        { cells: ['High-pressure sour', '3/8" to 4"', 'Female line pipe thread', '6,000 psi'] },
        { cells: ['Longsweep sour', '3"', 'Weco Fig 1002', '7,500 psi'] },
        { cells: ['Longsweep sour', '1" to 4"', 'Weco Fig 1502', '10,000 psi'] },
        { cells: ['Longsweep sour', '2" and 3"', 'Weco Fig 2202', '15,000 psi'] },
        { cells: ['Longsweep sour', '2"', 'Weco Fig 2002', '20,000 psi'] },
      ],
    },
    {
      type: 'paragraph',
      html: 'TechnipFMC publishes the sour swivel ratings by size and end but does not print separate part numbers for them, so we quote the TechnipFMC part number for the style, size and ends you need. Styles 20 (straight in-line) and 30 (single elbow) are the simple ones; the other styles add elbows and swivels for movement in two or three planes. The listing is <a href="/p/technipfmc-chiksan-sour-gas-swivel-joint-nace">Chiksan sour gas swivel joints</a>, and the style choice is covered in <a href="/blog/chiksan-swivel-joint-styles">the Chiksan swivel joint style guide</a>.',
    },
    { type: 'section_head', number: '/04', title: 'Valves and the rest of the line.', anchor: 'valves' },
    {
      type: 'prose',
      html: '<ul><li><strong>Plug valves.</strong> The 2 inch DR 200 (3234183) is 15,000 psi with Fig 2202 ends. The 3 inch ULT 150 with Fig 2202 ends and a gear operator (P522233) is also 15,000 psi sour. The 1 inch and 3 inch ULT 100 valves with Fig 1502 ends are 10,000 psi sour. See <a href="/blog/weco-ult-plug-valve">the ULT plug valve guide</a>.</li><li><strong>Check valves.</strong> The 2 inch and 3 inch top-entry valves rated 10,000 psi for sour gas have Fig 1502 ends, with their own kits: P537904 and P537905 for 2 inch, P508059 and P508060 for 3 inch. A standard kit does not fit a sour valve. See <a href="/blog/weco-check-valve-selection">the check valve guide</a>.</li><li><strong>Flexible pipe.</strong> TechnipFMC’s Coflexip flexible pipe is designed to API 16C, NACE MR0175 and NORSOK as applicable, documented on each datasheet. Its published H2S and CO2 limits are 10,000 psi at 236 °F (110 °C) with CO2 plus H2S under 50%, 10,000 psi at 266 °F (130 °C) under 30%, and 15,000 psi at 266 °F (130 °C) under 10%.</li><li><strong>Low temperature.</strong> Sour gas builds have their own range: winterized nitrile in alloy steel sour service is given −50 °F (−46 °C) to 240 °F (116 °C). See <a href="/blog/low-temperature-flowline-lt">the -LT guide</a>.</li></ul>',
    },
    { type: 'section_head', number: '/05', title: 'Rules for keeping sour and standard iron apart.', anchor: 'rules' },
    {
      type: 'paragraph',
      html: 'TechnipFMC’s caution is plain: sour gas parts can physically interchange with standard-service products, so users must adopt safe identification, installation, use, maintenance and storage practices. In practice, look for the olive green paint and the stamp on every nut and sub before make-up, store sour parts apart, and never fit a standard part into a sour line even if it threads on. TechnipFMC’s warnings also say never to expose standard-service products to sour gas fluids, never to interchange sour and standard components, and to remove leaking parts from service. Inspect all sour equipment at regularly scheduled intervals to confirm it is safe for continued use. Set the interval with your own procedure and TechnipFMC’s manual, as the catalogue does not give one.',
    },
    {
      type: 'callout',
      tone: 'danger',
      title: 'Never swap a standard part into a sour line',
      body: 'A standard-service part in sour gas service is outside its design basis. If a part is not green and stamped for sour gas, it does not go in the line.',
    },
    {
      type: 'product_embed',
      heading: 'Sour gas unions, swivels and valves',
      skus: ['IH-FMC-UNION-SOUR', 'IH-FMC-UNION-2202', 'IH-FMC-SJ-SOUR', 'IH-FMC-ULT-2', 'IH-FMC-ULT-3', 'IH-FMC-CV-TE'],
    },
    {
      type: 'category_link',
      slug: 'hammer-unions-sour-gas-service',
      label: 'Sour gas hammer unions',
      blurb: 'Weco sour gas unions by figure, with the Fig 2202 union.',
    },
    {
      type: 'category_link',
      slug: 'flow-iron-swivel-joints',
      label: 'Flow iron swivel joints',
      blurb: 'Chiksan swivels including the sour gas series.',
    },
    {
      type: 'faq_block',
      items: [
        {
          question: 'Why are sour ratings lower than standard ratings?',
          answer:
            'Sour gas material is heat treated for controlled hardness to resist sulphide stress cracking, which lowers its strength. TechnipFMC rates each figure accordingly.',
        },
        {
          question: 'Can I use a Fig 2202 union with 2002 iron?',
          answer:
            'No. Fig 2202 and Fig 2002 are different figures and unions of different figure numbers must never be mixed. 2202 is the 15,000 psi sour gas union and 2002 is the 20,000 psi standard-service union.',
        },
        {
          question: 'What do you need to quote sour gas iron?',
          answer:
            'The figure, size, end connection (butt-weld schedule, NPS or thread), the H2S and CO2 content, and the temperature of the service. For swivels, add the style.',
        },
        {
          question: 'Does TechnipFMC guarantee the seals in sour gas?',
          answer:
            'No. TechnipFMC states that it does not warrant the performance of any elastomer for sour gas service, so the seal is confirmed against your fluid and temperature.',
        },
      ],
    },
    {
      type: 'related_articles',
      slugs: ['low-temperature-flowline-lt', 'weco-1502-1505-2002-2202', 'hammer-union-figure-numbers', 'api-16c-choke-and-kill-lines'],
    },
    {
      type: 'cta_block',
      heading: 'Sour gas flowline enquiry?',
      body: 'Send the figures, sizes and ends, the H2S and CO2 content and the temperature. We quote the genuine TechnipFMC sour gas part and confirm the seal against your fluid.',
      quoteLabel: 'Ask for a quotation',
    },
  ],
}

export default ARTICLE
