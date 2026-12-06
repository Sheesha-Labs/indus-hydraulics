import type { BlogArticleSeed } from '../shared'

/**
 * TechnipFMC flowline hub. Facts: _blog/catalogue-general.md (company introduction, wing unions, fittings and pups,
 * TPR, manifold trailers, low temperature, sour gas, warnings), _blog/facts/IH-FMC-*.json for the listing ranges,
 * _blog/catalogue-index.json for SKUs and shelves.
 */
const ARTICLE: BlogArticleSeed = {
  slug: 'technipfmc-flowline-guide',
  title: 'TechnipFMC flowline: Weco, Chiksan and Coflexip — what each line covers',
  excerpt:
    'TechnipFMC’s flowline catalogue runs from Chiksan swivel joints and Weco wing unions to plug, check and butterfly valves, Coflexip flexible pipe, pipe restraint and frac manifold trailers. This guide maps the whole range and links to a detailed article and shelf for each part.',
  categorySlug: 'frac-iron-flowline',
  authorSlug: 'ayush-bhatia',
  seoTitle: 'TechnipFMC Flowline Products Guide',
  seoDescription:
    'A map of TechnipFMC flowline equipment: Weco unions, fittings and valves, Chiksan swivel joints, Coflexip pipe, TPR and manifold trailers, with ratings.',
  focusKeyword: 'technipfmc flowline products',
  publishedAt: '2026-12-06T08:00:00.000Z',
  bodyBlocks: [
    {
      type: 'key_takeaways',
      items: [
        'TechnipFMC’s flowline catalogue covers Chiksan swivels, Weco unions, fittings, pups and valves, Coflexip flexible pipe, Temporary Pipe Restraint and frac manifold trailers. We list 57 of its product groups, all genuine TechnipFMC.',
        'The Weco figure number sets the pressure: Fig 602 is 6,000 psi, 1002 is 10,000 psi, 1502 is 15,000 psi, 2002 is 20,000 psi, and the sour-gas Fig 2202 is 15,000 psi. Never mix figures in one connection.',
        'Standard-service alloy steel iron with nitrile seals is rated -20 °F to 240 °F. A -LT suffix on the part number means Charpy tested to -40 °F with low-temperature seals.',
        'Sour-gas equipment is stamped and painted olive green and made to the NACE and API standards TechnipFMC names. It can physically fit standard iron, so identify every part before make-up.',
        'To quote quickly, send the TechnipFMC part number from the nameplate or the figure, size, pressure, end configuration and service.',
      ],
    },
    {
      type: 'lead',
      html: 'Weco®, Chiksan® and Coflexip® are the three names on TechnipFMC’s flowline catalogue, and together they cover most of what sits between the pump truck and the wellhead: swivel joints, wing unions, fittings, pup joints, valves, flexible pipe and the trailers that tie it all together. We supply genuine TechnipFMC equipment from Dubai. This guide maps the range, explains how the pieces fit, and points to a deeper article and a shelf for each. The full list is on the <a href="/brands/technipfmc">TechnipFMC brand page</a>. Weco, Chiksan and Coflexip are registered trademarks of TechnipFMC.',
    },
    { type: 'section_head', number: '/01', title: 'What is in the range.', anchor: 'range' },
    {
      type: 'comparison_table',
      caption: 'TechnipFMC flowline products by group, as published in the 2018 catalogue',
      columns: ['Group', 'What it is', 'Sizes and ratings (TechnipFMC)'],
      rows: [
        { cells: ['Chiksan swivel joints', 'Nine styles, 360° rotation in one, two or three planes', 'Longsweep 1–2 in to 20,000 psi; TripleStep 3–4 in; high-pressure 3/8–4 in 6,000 psi; low-pressure 175–1,000 psi'] },
        { cells: ['Weco wing unions', 'Hammer unions, Figures 100 to 2202', '1–12 in, cold working pressure up to 20,000 psi'] },
        { cells: ['Integral fittings', 'Elbows, longsweep elbows, tees, crosses, laterals, wyes', '1–4 in, up to 20,000 psi'] },
        { cells: ['Pup joints', 'Integral and NPS designs, detachable nuts', '1–4 in, lengths to 20 ft, up to 20,000 psi'] },
        { cells: ['ULT and DR plug valves', 'Quarter-turn floating-plug valves, dual seals', '1–4 in, up to 20,000 psi'] },
        { cells: ['Check valves', 'Top-entry, in-line flapper, dart (N2 and CO2)', 'Top-entry 2, 3 and 4 in, Fig 602 to 1505; flapper and dart 1–3 in'] },
        { cells: ['Relief valves', 'Spring-stack and electronic (ePRV)', 'PRV 2 and 3 in; ePRV 3 in, 15,000 psi'] },
        { cells: ['Butterfly valves', 'Models 12, 12N, 22, 22L, with operators and actuators', '2–24 in, 175 psi (150 psi for Model 12 at 14 and 16 in)'] },
        { cells: ['Cementing and circulating hose', 'Hose loops of pipe and Chiksan swivels', '1–3 in, 6,000 to 15,000 psi'] },
        { cells: ['Coflexip flexible pipe', 'Six-layer flexible pipe for well testing', '2 and 3 in at 15,000 psi, 4 in at 10,000 psi'] },
        { cells: ['TPR and manifold trailers', 'Pipe restraint; AFAM, missile and standard trailers', 'TPR restrains 2–6 in iron; trailers 15,000 psi'] },
      ],
    },
    {
      type: 'paragraph',
      html: 'The range is organised on our site by shelf: <a href="/c/flow-iron-swivel-joints">swivel joints</a>, <a href="/c/hammer-unions-standard-service">standard-service unions</a>, <a href="/c/hammer-unions-sour-gas-service">sour-gas unions</a>, <a href="/c/flow-iron-fittings-suppliers-uae">fittings</a>, <a href="/c/flow-iron-pup-joints">pup joints</a>, <a href="/c/flow-iron-flow-line">flow line</a> and <a href="/c/flow-iron-manifolds">manifolds</a>. For how these parts fit together on a job, start with <a href="/blog/flow-iron-explained">flow iron explained</a>.',
    },
    { type: 'section_head', number: '/02', title: 'Start with the figure number.', anchor: 'figures' },
    {
      type: 'paragraph',
      html: 'Every Weco union, and every fitting, pup, valve and swivel with Weco ends, is defined by its figure number. The figure fixes the thread, the seal and the pressure, and parts of different figures can look alike while holding very different pressures. The reading rules are in <a href="/blog/hammer-union-figure-numbers">hammer union figure numbers</a>; the 15K and 20K figures that frac crews argue about are in <a href="/blog/weco-1502-1505-2002-2202">1502, 1505, 2002 or 2202</a>.',
    },
    {
      type: 'comparison_table',
      caption: 'Main Weco figures: cold working pressure, test pressure and nominal sizes (TechnipFMC catalogue)',
      columns: ['Figure', 'Cold working pressure', 'Test pressure', 'Nominal sizes'],
      rows: [
        { cells: ['602', '6,000 psi', '9,000 psi', '1 to 4 in'] },
        { cells: ['1002', '10,000 psi (7,500 psi at 5 and 6 in)', '15,000 psi', '1 to 6 in'] },
        { cells: ['1502', '15,000 psi', '22,500 psi', '1 to 4 in'] },
        { cells: ['1505', '15,000 psi', '22,500 psi', '3 in only'] },
        { cells: ['2002', '20,000 psi', '30,000 psi', '2 and 3 in'] },
        { cells: ['2202 (sour gas)', '15,000 psi', '22,500 psi', '2 and 3 in'] },
      ],
    },
    {
      type: 'callout',
      tone: 'warning',
      title: 'Never mix figures or pressure ratings',
      body: 'TechnipFMC’s warnings are explicit: never mix components or end connections of different pressure ratings, never strike or tighten a pressurised connection, and never use non-TechnipFMC parts in its pressure-containing products. A 2-inch Fig 602 or 1002 female sub is modified so it cannot engage a 2-inch Fig 1502 nut, and a Go No-Go ring is available to tell them apart.',
    },
    { type: 'section_head', number: '/03', title: 'Swivels and pup joints.', anchor: 'swivels-pups' },
    {
      type: 'paragraph',
      html: 'Chiksan swivel joints are built from standard pieces into nine styles, 10, 20, 30, 40, 50, 60, 70, 80 and 100, so the same parts can be arranged to take movement in one, two or three planes. The style system, with part numbers by style, is in <a href="/blog/chiksan-swivel-joint-styles">Chiksan swivel joint styles</a>. Where the line sees abrasive frac fluid, the choice is between the Longsweep, as on the <a href="/p/technipfmc-chiksan-longsweep-swivel-joint-1502-15000-psi">LS15</a>, and the TripleStep, as on the <a href="/p/technipfmc-chiksan-triplestep-swivel-joint-3-inch">3-inch TSi and TSi+</a>; <a href="/blog/longsweep-vs-triplestep-swivels">Longsweep or TripleStep</a> sets them side by side.',
    },
    {
      type: 'paragraph',
      html: 'Pup joints are the straight spacers between them. TechnipFMC makes them in integral and non-pressure-seal (NPS) designs, with a detachable nut and a retention shoulder on the integral design as standard. <a href="/blog/integral-vs-nps-pup-joints">Integral or NPS pup joints</a> compares the two, and the <a href="/p/technipfmc-weco-integral-pup-joint-fig-1502">integral Fig 1502 pup</a> and <a href="/p/technipfmc-weco-pup-joint-nps-fig-1502">NPS Fig 1502 pup</a> listings carry every length. Bore matters for erosion; TechnipFMC tabulates flow at a maximum recommended velocity of 40 ft/s, which is the basis of <a href="/blog/flow-iron-velocity-erosion">sizing flow iron for rate</a>.',
    },
    { type: 'section_head', number: '/04', title: 'Valves and flexible pipe.', anchor: 'valves' },
    {
      type: 'paragraph',
      html: 'The Weco ULT is TechnipFMC’s quarter-turn plug valve for slick water, sand, proppant, gel, energised fluids, inhibited acids and cement, in 1 to 4 inch up to 20,000 psi. See <a href="/blog/weco-ult-plug-valve">Weco ULT plug valves</a> and the <a href="/p/technipfmc-weco-ult-plug-valve-3-inch">3-inch ULT</a>. For non-return duty there are three designs: <a href="/p/technipfmc-weco-top-entry-check-valve-2-3-4-inch">top-entry</a>, <a href="/p/technipfmc-weco-in-line-flapper-check-valve-2002">in-line flapper</a> and <a href="/p/technipfmc-weco-dart-check-valve-1502">dart</a>, each with its own repair kits; <a href="/blog/weco-check-valve-selection">Weco check valve selection</a> and the general <a href="/blog/oilfield-check-valves-explained">check valves explained</a> cover the choice. Over-pressure protection is a family of <a href="/c/oilfield-pressure-relief-valves">relief valves</a> including the 3-inch electronic ePRV.',
    },
    {
      type: 'paragraph',
      html: 'Outside the iron itself, Weco butterfly valves (Models 12, 12N, 22 and 22L) serve mud, water, suction and frac-tank lines at 175 psi; see <a href="/blog/weco-butterfly-valves-tanks">Weco butterfly valves for tanks</a> and the <a href="/c/butterfly-valves">butterfly valve shelf</a>. Coflexip flexible pipe, in 2 and 3 inch at 15,000 psi and 4 inch at 10,000 psi, is TechnipFMC’s answer for well-test hookups where hard iron is awkward; <a href="/blog/coflexip-flexible-pipe-well-testing">Coflexip flexible pipe for well testing</a> compares it with iron and hose, and the <a href="/c/well-service-hoses">well-service hose shelf</a> holds it.',
    },
    { type: 'section_head', number: '/05', title: 'Pipe restraint and manifold trailers.', anchor: 'tpr-manifolds' },
    {
      type: 'paragraph',
      html: 'The <a href="/p/technipfmc-temporary-pipe-restraint-tpr">Temporary Pipe Restraint (TPR)</a> is a textile restraint for high-pressure temporary flowlines. Properly applied, TechnipFMC says it adds a level of protection for people and equipment by limiting sudden movement of the iron if a connection or component fails. It is installed with R-Links and C-Links, and the R-Links can be untied at any point to re-install after a leaking connection is repaired. The catalogue sizes each model by iron size and figure.',
    },
    {
      type: 'comparison_table',
      caption: 'TPR models: size, colour and temperature range (TechnipFMC catalogue)',
      columns: ['Model', 'Range', 'Colour', 'Temperature', 'Restrains (examples)'],
      rows: [
        { cells: ['PM100', 'Premium', 'Yellow', '-75 to 250 °F', '2 in at 20,000 psi (Fig 2002, 2202)'] },
        { cells: ['PM200', 'Premium', 'Green', '-75 to 250 °F', '3 in Fig 1502, 1002, 602; 4 in Fig 1002, 602'] },
        { cells: ['PM300', 'Premium', 'Blue', '-75 to 250 °F', '3 in Fig 2002, 2202; 4 in Fig 1502; 5 in Fig 1002'] },
        { cells: ['S100', 'Standard', 'Tan', '-50 to 180 °F', '2 in Fig 2002; 2 in and under Fig 1502, 1002, 602'] },
        { cells: ['S200', 'Standard', 'Red', '-50 to 180 °F', '3 in Fig 1502, 1002, 602; 4 in Fig 602'] },
        { cells: ['S300', 'Standard', 'Orange', '-50 to 180 °F', '4 in Fig 1002'] },
      ],
    },
    {
      type: 'paragraph',
      html: 'For the pump side of the job, TechnipFMC builds three <a href="/p/technipfmc-frac-manifold-trailers-skids-afam">frac manifold systems</a>, all at 15,000 psi: the Articulating Frac Arm Manifold (AFAM) trailer with 10 or 12 stations and arms fitted with Chiksan Longsweep TripleStep swivels, rated to 107 BPM; a ground-level frac missile with 16 to 24 pump inlets and 120 BPM capability; and a standard manifold trailer, also 107 BPM. TechnipFMC states that the AFAM needs about 1 man-hour to hook up against about 20 for a traditional manifold. Model and part numbers are quoted on enquiry.',
    },
    { type: 'section_head', number: '/06', title: 'Conditions, inspection and ordering.', anchor: 'conditions' },
    {
      type: 'paragraph',
      html: 'Three service questions decide the build. <strong>Temperature:</strong> standard alloy steel iron with nitrile seals is rated -20 °F to 240 °F, and the -LT version, Charpy tested to -40 °F, covers colder duty; see <a href="/blog/low-temperature-flowline-lt">-LT flowline</a>. <strong>Sour gas:</strong> TechnipFMC’s sour equipment is stamped “Sour Gas” or “NACE MR-01-75” and painted olive green; <a href="/blog/sour-gas-flowline-nace">sour-gas flowline</a> sets out the ratings by figure. <strong>Condition:</strong> TechnipFMC says all equipment should be inspected at regular intervals, and never to use severely worn, eroded or corroded products; <a href="/blog/flowline-inspection-gcc">flow iron inspection</a> covers what to check. To decode a part number or its -LT suffix, see <a href="/blog/weco-part-number-decode">reading TechnipFMC part numbers</a>.',
    },
    {
      type: 'product_embed',
      heading: 'Where to start in the TechnipFMC range',
      skus: [
        'IH-FMC-SJ-LS15',
        'IH-FMC-SJ-TSI-3',
        'IH-FMC-UNION-1502',
        'IH-FMC-PUP-INT-1502',
        'IH-FMC-ULT-3',
        'IH-FMC-CV-TE',
        'IH-FMC-TPR',
        'IH-FMC-MANIFOLD-TRAILERS',
      ],
    },
    { type: 'category_link', slug: 'flow-iron-swivel-joints', label: 'Flow iron swivel joints', blurb: 'Chiksan Longsweep, TripleStep, high-pressure, low-pressure and sour-gas swivel joints.' },
    { type: 'category_link', slug: 'flow-iron-pup-joints', label: 'Flow iron pup joints', blurb: 'Weco integral and NPS pup joints in 1 to 4 inch, 2 to 20 ft.' },
    { type: 'category_link', slug: 'oilfield-plug-valves', label: 'Oilfield plug valves', blurb: 'Weco ULT and DR plug valves in 1 to 4 inch.' },
    {
      type: 'faq_block',
      items: [
        { question: 'Are Weco, Chiksan and Coflexip all TechnipFMC products?', answer: 'Yes. TechnipFMC describes its flowline range as running from the original Chiksan and Weco products to current designs, and Coflexip is its flexible pipe. All three names are registered trademarks of TechnipFMC, and we supply the genuine product.' },
        { question: 'What should I send for a quotation?', answer: 'The TechnipFMC part number from the nameplate or parts list is best, with or without the -LT suffix. Without it, send the size, figure number, pressure, end configuration (M×F, M×M or F×F), length for pups and the service, including H2S content for sour gas.' },
        { question: 'What does the -LT suffix mean?', answer: 'TechnipFMC adds -LT to the standard part number for low-temperature builds. The pressure-containing metal parts are Charpy impact tested at -40 °F and the assembly uses low-temperature seals. TechnipFMC marks some -LT numbers consult-factory, so we confirm availability at quotation.' },
        { question: 'Can sour-gas and standard parts be mixed?', answer: 'No. Sour-gas parts can physically interchange with standard-service parts, which is the danger. TechnipFMC says never to expose standard-service products to sour gas fluids and never to interchange the two.' },
      ],
    },
    {
      type: 'related_articles',
      slugs: ['chiksan-swivel-joint-styles', 'weco-1502-1505-2002-2202', 'integral-vs-nps-pup-joints', 'hammer-union-figure-numbers', 'flow-iron-explained', 'manifold-fitting-pressure-ratings'],
    },
    {
      type: 'cta_block',
      heading: 'Looking for a TechnipFMC part?',
      body: 'Send the part number, or the figure, size, pressure, ends and service. We confirm the genuine TechnipFMC part and quote it, with the -LT version where the duty needs it.',
      quoteLabel: 'Ask for a quotation',
    },
  ],
}

export default ARTICLE
