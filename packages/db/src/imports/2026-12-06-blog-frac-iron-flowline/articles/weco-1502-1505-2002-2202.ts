import type { BlogArticleSeed } from '../shared'

/**
 * Weco Fig 1502 / 1505 / 2002 / 2202. Facts: _blog/catalogue-general.md (Original Weco wing unions, wing union figure
 * table and descriptions, sour gas service, flow rates at 40 ft/s, warnings, TPR), _blog/facts/IH-FMC-UNION-1502,
 * UNION-2002, UNION-2202, UNION-1002, PUP-INT-1502, PUP-INT-2002, ULT-3, SJ-TSI-3, SJ-SOUR.json.
 */
const ARTICLE: BlogArticleSeed = {
  slug: 'weco-1502-1505-2002-2202',
  title: '1502, 1505, 2002 or 2202: choosing 15K and 20K frac iron',
  excerpt:
    'Weco Fig 1502, 1505, 2002 and 2202 are the high-pressure figures on TechnipFMC frac and cementing iron. This guide compares their pressures, sizes, seals and ends, shows what a move to 20,000 psi does to bore and flow, and lists the union part numbers.',
  categorySlug: 'frac-iron-flowline',
  authorSlug: 'ayush-bhatia',
  seoTitle: 'Weco 1502 vs 1505, 2002 and 2202',
  seoDescription:
    'Weco Fig 1502, 1505, 2002 and 2202 compared: pressure, test pressure, sizes, sour gas, butt-weld ends, bore and flow, with TechnipFMC union part numbers.',
  focusKeyword: '1502 vs 2002 frac iron',
  publishedAt: '2026-12-06T11:00:00.000Z',
  bodyBlocks: [
    {
      type: 'key_takeaways',
      items: [
        'Fig 1502 is 15,000 psi (test 22,500 psi) in 1 to 4 inch. Fig 1505 is the 3-inch, 15,000 psi frac version of it, backward connectable with 3-inch 1502 iron.',
        'Fig 2002 is 20,000 psi (test 30,000 psi) in 2 and 3 inch, butt-weld ends only. Fig 2202 is the sour-gas union at 15,000 psi, also 2 and 3 inch and butt-weld only.',
        'The step to 20,000 psi costs bore at 2 inch: TechnipFMC gives 2-inch 2002 and 2202 pups a 1.300 inch bore against 1.750 inch for 1502, so 165 gpm instead of 300 gpm at 40 ft/s.',
        'Figures must never be mixed. Some mismatched unions appear to engage but cannot hold the rated pressure.',
        'For sour gas at 1502, TechnipFMC’s rating falls to 10,000 psi and only in butt-weld or non-pressure-seal form.',
      ],
    },
    {
      type: 'lead',
      html: 'Frac, cementing and well-test iron is built around a few Weco® figure numbers, and the high-pressure ones are easily confused. 1502 and 2002 look alike on a rack, 1505 is a 1502 with changes, and 2202 is the sour-gas partner of 2002. This guide sets them side by side using TechnipFMC’s catalogue. For the general rules of reading a figure, start with <a href="/blog/hammer-union-figure-numbers">hammer union figure numbers</a>; for how pressure ratings run through a manifold, see <a href="/blog/manifold-fitting-pressure-ratings">manifold fitting pressure ratings</a>. Weco is a registered trademark of TechnipFMC.',
    },
    { type: 'section_head', number: '/01', title: 'The four figures at a glance.', anchor: 'figures' },
    {
      type: 'comparison_table',
      caption: 'Weco high-pressure wing union figures (TechnipFMC catalogue); 1002 shown for reference',
      columns: ['Figure', 'Cold working', 'Test', 'Sizes', 'Ends and sour gas'],
      rows: [
        { cells: ['1002', '10,000 psi', '15,000 psi', '1 to 6 in', 'Threaded, butt weld, NPS; sour 7,500 psi'] },
        { cells: ['1502', '15,000 psi', '22,500 psi', '1 to 4 in', 'Threaded, butt weld, NPS; sour 10,000 psi (butt weld or NPS only)'] },
        { cells: ['1505', '15,000 psi', '22,500 psi', '3 in only', 'Integral end on equipment; backward connectable with 3 in 1502'] },
        { cells: ['2002', '20,000 psi', '30,000 psi', '2 and 3 in', 'Butt weld only; not offered for sour gas'] },
        { cells: ['2202', '15,000 psi (sour only)', '22,500 psi', '2 and 3 in', 'Butt weld only; sour gas'] },
      ],
    },
    {
      type: 'paragraph',
      html: '<strong>1502</strong> is the workhorse: TechnipFMC recommends it for cementing, fracturing, acidizing, testing and choke-and-kill lines, with a replaceable lip-type seal ring in the female sub as the primary seal, protecting the secondary metal-to-metal seal from abrasion and corrosion. See the <a href="/p/technipfmc-weco-figure-1502-wing-union">Fig 1502 union</a>. <strong>1505</strong> is the 3-inch frac version: improvements in critical areas extend its life, a thread-start marker on the nut avoids cross-threading and shortens make-up, and it connects backward with Weco 3-inch 1502 iron. It is supplied as an integral end on equipment such as the 3-inch pup, tee and swivel, not as a loose union.',
    },
    {
      type: 'paragraph',
      html: '<strong>2002</strong> is the 20,000 psi union for 2 and 3 inch lines, supplied in butt-weld configurations only (see the <a href="/p/technipfmc-weco-figure-2002-wing-union">Fig 2002 union</a>). <strong>2202</strong> is the sour-gas union at 15,000 psi, 2 and 3 inch, again butt-weld only (see the <a href="/p/technipfmc-weco-figure-2202-wing-union">Fig 2202 union</a>). If a specification asks for 15,000 psi sour gas, 2202 is the Weco figure; a 1502 sour build is 10,000 psi. Ratings by figure for sour service are in <a href="/blog/sour-gas-flowline-nace">sour-gas flowline</a>.',
    },
    { type: 'section_head', number: '/02', title: 'What 20,000 psi costs in bore.', anchor: 'bore' },
    {
      type: 'paragraph',
      html: 'The step to 20,000 psi changes the bore, and not always in the direction you would expect. TechnipFMC’s flow tables at a maximum recommended velocity of 40 ft/s show it. The 2-inch integral pup in 602, 1002 and 1502 has a 1.750 inch bore and passes about 300 gpm. The 2-inch 2002 and 2202 pup has a 1.300 inch bore and passes about 165 gpm. At 3 inch the relationship reverses: the 2002 and 2202 pup has a 3.000 inch bore against 2.750 inch for 1502.',
    },
    {
      type: 'comparison_table',
      caption: 'Integral pup joint bore and flow at 40 ft/s by figure (TechnipFMC flow tables)',
      columns: ['Size', 'Figure', 'Bore', 'Flow, gpm', 'Flow, bbl/min'],
      rows: [
        { cells: ['2 in', '602, 1002, 1502', '1.750 in', '300', '7.14'] },
        { cells: ['2 in', '2002, 2202', '1.300 in', '165', '3.94'] },
        { cells: ['3 in', '602, 1002, 1502', '2.750 in', '741', '17.6'] },
        { cells: ['3 in', '2002, 2202', '3.000 in', '881', '21.0'] },
        { cells: ['4 in', '1502', '3.500 in', '1,200', '28.6'] },
      ],
    },
    {
      type: 'paragraph',
      html: 'The plug valves follow the same pattern, with the 2-inch DR200 at 1.300 inch and the 3-inch ULT200 at 3.000 inch against the 3-inch ULT150 at 2.750 inch. For a 2-inch line that must pass rate, this is a reason to look at 3 inch 1502 or 2002 rather than 2 inch 2002. The reasoning is developed in <a href="/blog/flow-iron-velocity-erosion">sizing flow iron for rate</a>.',
    },
    {
      type: 'paragraph',
      html: 'A practical rule follows from the tables. Choose the figure from the working pressure of the job, then check that every item in the run exists in that figure. Fig 2002 and 2202 stop at 3 inch in TechnipFMC’s union range, so a 4-inch line stays at Fig 1502 and 15,000 psi. A 20,000 psi line needs a swivel, pups, fittings, plug valves and check valves that are all 2002, and a single 1502 piece in the run is a mismatch, not a lower-rated section you can live with. Count the parts before you commit to the figure.',
    },
    { type: 'section_head', number: '/03', title: 'Never mix figures.', anchor: 'mixing' },
    {
      type: 'paragraph',
      html: 'TechnipFMC’s warnings are explicit: never mix components, parts or end connections with different pressure ratings, and positively identify every union connection before make-up. Some unions of different figures appear to engage but cannot hold the rated pressure. All Weco nuts and subs carry the Weco name, figure number, size and pressure rating, and sour-gas parts are also stamped “Sour Gas” or “NACE MR-01-75”. Colour helps, but read the stamping, not just the paint. All parts of the same figure, size and pressure rating are interchangeable.',
    },
    {
      type: 'callout',
      tone: 'danger',
      title: 'Sour and standard parts can physically fit each other',
      body: 'A Fig 2202 union is the sour-gas partner of a Fig 2002 in the same sizes, and sour-gas parts can physically interchange with standard-service ones. TechnipFMC says never to expose standard-service products to sour gas fluids and never to interchange the two. Identify every connection before you pressure it.',
    },
    {
      type: 'paragraph',
      html: 'One built-in safeguard: the 2-inch Fig 602 and 1002 female subs are modified so they cannot engage a 2-inch Fig 1502 nut, and TechnipFMC offers a Go No-Go identification ring to tell a 2-inch 602 or 1002 sub from a 1502.',
    },
    { type: 'section_head', number: '/04', title: 'Where each figure appears.', anchor: 'where' },
    {
      type: 'comparison_table',
      caption: 'TechnipFMC listings that carry each figure',
      columns: ['Figure', 'Listings'],
      rows: [
        { cells: ['1502', 'Unions 1 to 4 in; tees and crosses; LS15 swivel; integral and NPS pups; ULT plug valves; dart and top-entry check valves; pressure relief valves'] },
        { cells: ['1505', '3 in tee and longsweep elbow; 3 in integral pup; 3 in ULT; TSi15 Plus swivel'] },
        { cells: ['2002', 'Unions 2 and 3 in; tees and crosses; LS20 swivel; 3 in integral pup; 3 in ULT200; 3 in TSi20 swivel; in-line flapper check valve; 2 in relief valve'] },
        { cells: ['2202', 'Unions 2 and 3 in; sour-gas swivels 2 and 3 in at 15,000 psi; 2 in DR200 and 3 in sour ULT; Coflexip end connections'] },
      ],
    },
    {
      type: 'paragraph',
      html: 'The related listings include the <a href="/p/technipfmc-chiksan-longsweep-swivel-joint-2002-20000-psi">LS20 swivel</a>, the <a href="/p/technipfmc-weco-integral-tee-fig-2002">Fig 2002 tee</a>, the <a href="/p/technipfmc-weco-ult-plug-valve-3-inch">3-inch ULT</a> and the <a href="/p/technipfmc-weco-integral-pup-joint-fig-2002">Fig 2002 integral pup</a>. TechnipFMC’s Temporary Pipe Restraint is sized by figure too: the PM100 restrains 2-inch Fig 2002 and 2202, the PM300 3-inch 2002 and 2202. The wider range is mapped in the <a href="/blog/technipfmc-flowline-guide">TechnipFMC flowline guide</a>.',
    },
    { type: 'section_head', number: '/05', title: 'Union part numbers.', anchor: 'part-numbers' },
    {
      type: 'comparison_table',
      caption: 'Complete wing union part numbers by figure and size (TechnipFMC)',
      columns: ['Size', 'Fig 1502 (line pipe thread)', 'Fig 2002 (butt weld)', 'Fig 2202 sour (butt weld)'],
      rows: [
        { cells: ['1 in', '3254059', '—', '—'] },
        { cells: ['1-1/2 in', '3254057', '—', '—'] },
        { cells: ['2 in', '3201570', '3222761', '3235746'] },
        { cells: ['2-1/2 in', '3203088', '—', '—'] },
        { cells: ['3 in', '3207510', '3245911', '3257994'] },
        { cells: ['4 in', '3252926', '—', '—'] },
      ],
    },
    {
      type: 'paragraph',
      html: 'Send the figure, size and the end you need, with the part number if you have it. Butt-weld unions need the pipe schedule and material, and for sour gas the H2S and CO2 content and temperature. Our shelves hold the <a href="/c/hammer-unions-standard-service">standard-service unions</a> and the <a href="/c/hammer-unions-sour-gas-service">sour-gas unions</a>; pup joints for these figures are compared in <a href="/blog/integral-vs-nps-pup-joints">integral or NPS pup joints</a>.',
    },
    {
      type: 'product_embed',
      heading: 'Fig 1502, 2002 and 2202 unions and related iron',
      skus: ['IH-FMC-UNION-1502', 'IH-FMC-UNION-2002', 'IH-FMC-UNION-2202', 'IH-FMC-FIT-TEE-2002', 'IH-FMC-PUP-INT-2002', 'IH-FMC-SJ-LS20'],
    },
    { type: 'category_link', slug: 'hammer-unions-standard-service', label: 'Hammer unions, standard service', blurb: 'Weco wing unions from Figure 100 to 2002.' },
    { type: 'category_link', slug: 'hammer-unions-sour-gas-service', label: 'Hammer unions, sour gas service', blurb: 'Weco Figure 2202 and the sour builds of other figures.' },
    {
      type: 'faq_block',
      items: [
        { question: 'Can I connect a Fig 1505 to a Fig 1502?', answer: 'In 3 inch, yes. TechnipFMC says Fig 1505 is backward connectable with Weco 3-inch 1502 iron. Fig 1505 exists only in 3 inch, and TechnipFMC supplies it as an integral end on equipment rather than a loose union.' },
        { question: 'Is a threaded Fig 2002 union available?', answer: 'No. TechnipFMC supplies Fig 2002 in butt-weld configurations only, in 2 and 3 inch. Fig 2202 is also butt weld only.' },
        { question: 'Which figure do I use for 15,000 psi sour gas?', answer: 'Fig 2202, in 2 and 3 inch. The sour-gas rating of Fig 1502 is 10,000 psi, in butt-weld or non-pressure-seal form only.' },
        { question: 'Why is a 2-inch 2002 pup rated for less flow than a 1502?', answer: 'TechnipFMC gives the 2-inch 2002 and 2202 pup a 1.300 inch bore against 1.750 inch for 602, 1002 and 1502, so its flow at 40 ft/s is about 165 gpm against 300 gpm.' },
      ],
    },
    {
      type: 'related_articles',
      slugs: ['technipfmc-flowline-guide', 'hammer-union-figure-numbers', 'manifold-fitting-pressure-ratings', 'integral-vs-nps-pup-joints', 'sour-gas-flowline-nace'],
    },
    {
      type: 'cta_block',
      heading: 'Quoting 15K or 20K Weco iron?',
      body: 'Send the figure, size, ends and service, or the TechnipFMC part number. We confirm the genuine Weco part, and the sour-gas or -LT build where the job needs it.',
      quoteLabel: 'Ask for a quotation',
    },
  ],
}

export default ARTICLE
