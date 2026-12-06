import type { BlogArticleSeed } from '../shared'

/**
 * Integral vs NPS pup joints. Facts: _blog/catalogue-general.md (Original Weco wing unions, Weco fittings and pup
 * joints overview, Weco pup joints part numbers, flow rates at 40 ft/s, warnings), _blog/facts/IH-FMC-PUP-INT-1502,
 * PUP-INT-2002, PUP-NPS-1502, PUP-NPS-602-1002.json.
 */
const ARTICLE: BlogArticleSeed = {
  slug: 'integral-vs-nps-pup-joints',
  title: 'Integral or NPS pup joints: detachable nuts, retention shoulders and lengths',
  excerpt:
    'Weco pup joints come in integral and non-pressure-seal (NPS) designs, with optional detachable nuts and retention shoulders. This guide compares them by construction, pressure, bore, weight and lengths, with TechnipFMC part numbers for like-for-like 2 and 3 inch Fig 1502 pups.',
  categorySlug: 'frac-iron-flowline',
  authorSlug: 'ayush-bhatia',
  seoTitle: 'Integral vs NPS Weco Pup Joints',
  seoDescription:
    'Integral or NPS Weco pup joints compared: construction, detachable nut, retention shoulder, pressure, bore, weight and lengths, with TechnipFMC part numbers.',
  focusKeyword: 'integral vs npst pup joint',
  publishedAt: '2026-12-06T12:00:00.000Z',
  bodyBlocks: [
    {
      type: 'direct_answer',
      question: 'What is the difference between an integral and an NPS pup joint?',
      answer:
        'An integral Weco pup is machined as one piece with its union ends, so there is no assembled or welded joint in the pressure boundary. An NPS (non-pressure seal) pup has union ends shop-assembled to a pipe or tube and secured with epoxy thread compound. Integral pups have a detachable nut and retention shoulder as standard; on NPS pups they are options.',
    },
    {
      type: 'key_takeaways',
      items: [
        'Integral pups are one forging with their Weco ends. NPS (NPST) pups have the ends shop-assembled to the tube and locked with epoxy thread compound, for abrasive high-pressure service where welded connections are not wanted.',
        'The detachable wing nut and the patented retention shoulder, which stops the nut sliding down the pup, are standard on integral pups and optional on NPS.',
        'Integral pups carry more bore: at 4 inch Fig 1502, 3.500 inch against 3.000 inch for NPS, which is 1,200 gpm against 881 gpm at 40 ft/s.',
        'The 4-inch Fig 1502 NPS pup with a non-detachable nut is rated 10,000 psi. With a detachable nut and shoulder it is 15,000 psi.',
        'Lengths run 2, 3, 4, 5, 6, 8, 10, 12 and 20 ft depending on size and figure; 20 ft is often consult-factory.',
      ],
    },
    {
      type: 'lead',
      html: 'Pup joints look like the simplest pieces of flow iron: a length of pipe with a union at each end. They are also the pieces most often handled by hand, rigged up and down, and dropped, so the details of how the nut is held matter. Weco® pups come in two constructions and several nut options, and the choice changes the pressure rating, the bore and the weight. This guide sorts them out, using TechnipFMC’s catalogue. Weco is a registered trademark of TechnipFMC; the <a href="/c/flow-iron-pup-joints">pup joint shelf</a> holds the genuine TechnipFMC pups.',
    },
    { type: 'section_head', number: '/01', title: 'Two constructions.', anchor: 'construction' },
    {
      type: 'paragraph',
      html: 'The <strong>integral</strong> pup is machined from one piece with its Weco union ends. There is no weld and no assembled joint in the pressure boundary. The <strong>NPS</strong> pup, also written NPST, takes its name from the non-pressure-seal union end: the end is shop-assembled onto the pipe or tube and secured with an epoxy thread compound, not welded. TechnipFMC describes the NPS option for abrasive high-pressure service where welded connections are undesirable. The NPS option exists on Figures 602, 1002 and 1502.',
    },
    {
      type: 'comparison_table',
      caption: 'Integral and NPS Weco pup joints compared (TechnipFMC catalogue)',
      columns: ['Feature', 'Integral', 'NPS (NPST)'],
      rows: [
        { cells: ['Construction', 'One piece with union ends', 'Union ends shop-assembled, epoxy thread compound'] },
        { cells: ['Detachable wing nut', 'Standard', 'Optional'] },
        { cells: ['Retention shoulder', 'Standard', 'Optional'] },
        { cells: ['Figures in our listings', '1502, 1505, 2002', '602, 1002, 1502'] },
        { cells: ['Sizes', '1 to 4 in (1502); 2 and 3 in (2002)', '1 to 4 in (1502); 2 to 4 in (602, 1002)'] },
        { cells: ['Cold working pressure', '15,000 psi (1502, 1505); 20,000 psi (2002)', '15,000 psi (1502); 6,000 or 10,000 psi (602, 1002)'] },
        { cells: ['Lengths', '2 to 20 ft', '2 to 20 ft'] },
      ],
    },
    {
      type: 'paragraph',
      html: 'In the TechnipFMC listings the figure largely decides the design. The 602 and 1002 pups are NPS. The 1505 and 2002 pups are integral. Only Fig 1502 is offered both ways: see the <a href="/p/technipfmc-weco-integral-pup-joint-fig-1502">integral Fig 1502 pup</a> (which also carries the 3-inch Fig 1505) and the <a href="/p/technipfmc-weco-pup-joint-nps-fig-1502">NPS Fig 1502 pup</a>. The other two are the <a href="/p/technipfmc-weco-integral-pup-joint-fig-2002">integral Fig 2002 pup</a> and the <a href="/p/technipfmc-weco-pup-joint-nps-fig-602-1002">NPS Fig 602 and 1002 pup</a>. What the figures mean is in <a href="/blog/weco-1502-1505-2002-2202">1502, 1505, 2002 or 2202</a>.',
    },
    { type: 'section_head', number: '/02', title: 'Nuts, shoulders and the way they are held.', anchor: 'nuts' },
    {
      type: 'paragraph',
      html: 'TechnipFMC lists five designs: NPS with a non-detachable nut; NPS with a detachable nut (20 ft consult-factory); NPS with a detachable nut and retention shoulder; integral; and integral with retention shoulder. The nut matters because it is the part that wears and gets hit. A detachable nut can be removed for field repair instead of the whole pup going out of service. TechnipFMC’s warnings say never to strike a wing union nut that has severely flattened and extruded ears: grind off the extruded material or remove the nut from service. With a non-detachable nut, the nut stays on the pup.',
    },
    {
      type: 'paragraph',
      html: 'The <strong>retention shoulder</strong> is a patented feature that stops the wing nut sliding down the pup. TechnipFMC gives its purpose as decreasing injury risk. On integral pups the shoulder is standard. In our integral Fig 1502 listing it is on every pup from 2 inch up, and the plain integral design without shoulder is listed in 1 inch Fig 1502 and in two 3-inch Fig 2002 lengths.',
    },
    { type: 'section_head', number: '/03', title: 'Pressure, bore and weight.', anchor: 'bore' },
    {
      type: 'paragraph',
      html: 'TechnipFMC lists the integral pup with the larger bore at the same figure. At 3 inch Fig 1502 the integral pup has a 2.750 inch bore and passes about 741 gpm at TechnipFMC’s maximum recommended velocity of 40 ft/s; the NPS pup has 2.625 inch and about 675 gpm. At 4 inch the gap is wider. The velocity logic is in <a href="/blog/flow-iron-velocity-erosion">sizing flow iron for rate</a>.',
    },
    {
      type: 'comparison_table',
      caption: 'Pup joint bore and flow at 40 ft/s, integral and NPST (TechnipFMC flow tables)',
      columns: ['Size and figure', 'Integral bore', 'Integral gpm', 'NPST bore', 'NPST gpm'],
      rows: [
        { cells: ['2 in, 602 / 1002 / 1502', '1.750 in', '300', '1.750 in', '300'] },
        { cells: ['3 in, 602 / 1002 / 1502', '2.750 in', '741', '2.625 in', '675'] },
        { cells: ['4 in, 602 / 1002', '3.875 in', '1,470', '3.500 in', '1,200'] },
        { cells: ['4 in, 1502', '3.500 in', '1,200', '3.000 in', '881'] },
      ],
    },
    {
      type: 'paragraph',
      html: 'Pressure needs care at 4 inch. TechnipFMC rates the 4-inch Fig 1502 NPS pup with a non-detachable nut at 10,000 psi, for example the 4 ft part 3265771 at 52.0 kg. The detachable-nut pup with retention shoulder in the same figure and length, P520520, is 15,000 psi at 84.0 kg. Check the pressure printed against each part number rather than assuming the figure gives it. The integral design costs some weight; the table compares like for like at 6 ft in Fig 1502.',
    },
    {
      type: 'comparison_table',
      caption: '6 ft Fig 1502 pup joints by design: TechnipFMC part number and weight',
      columns: ['Design', '2 in, 6 ft', '3 in, 6 ft'],
      rows: [
        { cells: ['NPS, non-detachable nut', '3255524 (26.8 kg)', '3255379 (50.8 kg)'] },
        { cells: ['NPS, detachable nut', 'P511842 (26.8 kg)', 'P513301 (51.3 kg)'] },
        { cells: ['NPS, detachable nut with retention shoulder', 'P508593 (27.2 kg)', 'P508604 (51.3 kg)'] },
        { cells: ['Integral with retention shoulder', 'P516820 (30.4 kg)', 'P517672 (58.0 kg)'] },
      ],
    },
    { type: 'section_head', number: '/04', title: 'Lengths and 20,000 psi.', anchor: 'lengths' },
    {
      type: 'paragraph',
      html: 'TechnipFMC lists pups in 2, 3, 4, 5, 6, 8, 10, 12 and 20 ft, depending on size and figure, and 20 ft is often consult-factory. Combinations are not uniform: the integral Fig 1502 listing runs to 10 ft at 1, 3 and 4 inch and to 12 ft at 2 inch, while the NPS Fig 1502 listing has 20 ft pups in 2, 3 and 4 inch. For the 20,000 psi figure, the 3-inch integral Fig 2002 pup with retention shoulder is listed from 3 ft to 12 ft: P525539 at 3 ft and P525798 at 12 ft, at 90.0 kg and 291.0 kg.',
    },
    {
      type: 'callout',
      tone: 'warning',
      title: 'Check the part number, not just the picture',
      body: 'TechnipFMC prints one part number against two lengths in places (P525541 for both the 4 ft and 5 ft 3-inch integral 2002 pup), and a few pup weights in the catalogue are misprinted. We list each number once and confirm the length and weight when we quote, so always send the nameplate part number.',
    },
    { type: 'section_head', number: '/05', title: 'Choosing and ordering.', anchor: 'choose' },
    {
      type: 'paragraph',
      html: 'Start with the figure of the line and the size, then the length you need. Where Fig 1502 is the figure, decide between the two constructions: integral if you want the larger bore and the one-piece body, NPS where the shop-assembled end suits the application. For either, specify the nut design: detachable, with or without retention shoulder. Add the end configuration (the catalogue shows M×F for these pups), whether you need the -LT version for cold service (<a href="/blog/low-temperature-flowline-lt">-LT flowline</a>) and, for sour gas, say so, because TechnipFMC builds sour pups to order. Never mix figures in one connection. For what to inspect on pups in service, see <a href="/blog/flowline-inspection-gcc">flow iron inspection</a>, and for the whole range the <a href="/blog/technipfmc-flowline-guide">TechnipFMC flowline guide</a>.',
    },
    {
      type: 'product_embed',
      heading: 'TechnipFMC Weco pup joints',
      skus: ['IH-FMC-PUP-INT-1502', 'IH-FMC-PUP-INT-2002', 'IH-FMC-PUP-NPS-1502', 'IH-FMC-PUP-NPS-602-1002'],
    },
    { type: 'category_link', slug: 'flow-iron-pup-joints', label: 'Flow iron pup joints', blurb: 'Weco integral and NPS pup joints, 1 to 4 inch, 2 to 20 ft.' },
    { type: 'category_link', slug: 'flow-iron-fittings-suppliers-uae', label: 'Flow iron fittings', blurb: 'Weco integral elbows, tees, crosses, laterals and wyes to match.' },
    {
      type: 'faq_block',
      items: [
        { question: 'Can a pup nut be replaced in the field?', answer: 'TechnipFMC says the wing union nut detaches for field repair, standard on integral pups and optional on NPS. On a pup with a non-detachable nut the nut stays with the pup.' },
        { question: 'What does NPS or NPST stand for?', answer: 'Non-pressure seal. The union end is not the pressure seal in the way an integral end is: it is shop-assembled to the pipe or tube and locked with epoxy thread compound. TechnipFMC offers it on Figures 602, 1002 and 1502.' },
        { question: 'Which 4-inch Fig 1502 pup is rated 15,000 psi?', answer: 'The NPS pups with a detachable nut and retention shoulder, and the integral pups with a retention shoulder, are listed at 15,000 psi. The NPS pup with a non-detachable nut is listed at 10,000 psi.' },
        { question: 'Are 20 ft pups available?', answer: 'TechnipFMC lists 20 ft pups in some NPS sizes and marks 20 ft consult-factory on others. Send the figure, size and design and we confirm the length.' },
      ],
    },
    {
      type: 'related_articles',
      slugs: ['technipfmc-flowline-guide', 'weco-1502-1505-2002-2202', 'chiksan-swivel-joint-styles', 'flow-iron-explained', 'hammer-union-figure-numbers'],
    },
    {
      type: 'cta_block',
      heading: 'Need Weco pup joints?',
      body: 'Send the figure, size, length, nut design and service, or the TechnipFMC part number. We confirm the genuine pup and quote it, with the -LT version where needed.',
      quoteLabel: 'Ask for a quotation',
    },
  ],
}

export default ARTICLE
