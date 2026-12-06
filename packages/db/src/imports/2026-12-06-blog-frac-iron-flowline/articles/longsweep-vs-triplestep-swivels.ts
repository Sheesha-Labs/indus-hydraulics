import type { BlogArticleSeed } from '../shared'

/**
 * Longsweep vs TripleStep. Facts: _blog/catalogue-general.md (original Chiksan swivel joints, TripleStep swivel joints
 * TSi and TSi+, flow rates at 40 ft/s, manifold trailers, warnings), _blog/facts/IH-FMC-SJ-LS10, SJ-LS15, SJ-LS20,
 * SJ-TSI-3, SJ-TSI-4.json.
 */
const ARTICLE: BlogArticleSeed = {
  slug: 'longsweep-vs-triplestep-swivels',
  title: 'Longsweep or TripleStep (TSi and TSi+)? Swivels for abrasive frac service',
  excerpt:
    'TechnipFMC’s Chiksan Longsweep and TripleStep swivel joints both use long-radius elbows for abrasive service, but they differ in ball-race design, seals, sizes and ratings. This guide compares them, with part numbers for the 3-inch TripleStep, flow rates and what to check on the nameplate.',
  categorySlug: 'frac-iron-flowline',
  authorSlug: 'ayush-bhatia',
  seoTitle: 'Longsweep vs TripleStep Swivel Joints',
  seoDescription:
    'Chiksan Longsweep vs TripleStep (TSi and TSi+) swivel joints: sizes, ratings, seals, wear and part numbers for abrasive frac and cementing service.',
  focusKeyword: 'chiksan triplestep swivel',
  publishedAt: '2026-12-06T10:00:00.000Z',
  bodyBlocks: [
    {
      type: 'direct_answer',
      question: 'What is the difference between a Chiksan Longsweep and a TripleStep swivel?',
      answer:
        'Both use extra-long-radius elbows for abrasive fluid. The TripleStep adds a patented three-step ball race, so wear shows in the elbows rather than the ball races, and TechnipFMC claims 1.7 to 5 times the life of competitive swivels. In the catalogue the Longsweep covers 1 to 2 inch and the TripleStep 3 and 4 inch.',
    },
    {
      type: 'key_takeaways',
      items: [
        'Longsweep swivels are listed in 1, 1-1/2 and 2 inch at 10,000, 15,000 and 20,000 psi. TripleStep swivels are listed in 3 and 4 inch, so size usually decides which one you can buy.',
        'The TripleStep’s three-step ball race puts more material under the male race. Wear moves to the elbows, which can be inspected without disassembly.',
        'TSi+ adds a second seal. TechnipFMC says customers have seen over a year of intensive use without disassembly. TSi and TSi+ are not cross-assembled.',
        'At 3 inch, the 15,000 psi choice is the TSi with Fig 1502 ends or the TSi+ (TSi15 Plus) with Fig 1505 ends. Fig 1505 connects backward with 3-inch 1502 iron.',
        'Check the rating of each part number: the 3-inch TSi15 threaded swivel is 7,500 psi, not 15,000 psi.',
      ],
    },
    {
      type: 'lead',
      html: 'Abrasive fluid is what kills swivel joints. Sand at frac rates wears the elbows and the ball races that carry the load, and a swivel that seizes or leaks ties up a line. TechnipFMC’s answer comes in two families. The Longsweep covers the smaller sizes; the TripleStep, sold as TSi and TSi+, covers 3 and 4 inch. This article sets them side by side and shows what to specify. Chiksan® and TripleStep™ belong to TechnipFMC, and we supply the genuine <a href="/c/flow-iron-swivel-joints">Chiksan swivel joints</a>.',
    },
    { type: 'section_head', number: '/01', title: 'What the two designs share.', anchor: 'shared' },
    {
      type: 'paragraph',
      html: 'Both families are forged alloy steel with hardened ball races, and both use extra-long-radius elbows. The gentler bend improves flow and extends ball-race life with abrasives at very high pressure, which is why the name is Longsweep. Both have packing with an integral anti-extrusion ring that acts as retainer and bearing, and both are field repairable with kits for packing, bearings and ball plugs. Standard-service builds with nitrile packing are rated -20 °F to 240 °F, and -LT versions are Charpy tested to -40 °F. The nine styles apply to both; see <a href="/blog/chiksan-swivel-joint-styles">Chiksan swivel joint styles</a> for how they work.',
    },
    { type: 'section_head', number: '/02', title: 'Where the TripleStep differs.', anchor: 'design' },
    {
      type: 'paragraph',
      html: 'TechnipFMC describes the TripleStep as built for abrasive, high-pressure well servicing. Its patented three-step ball-race design gives a greater erosion allowance without increasing size or weight, with more wall thickness under the male races, which TechnipFMC identifies as a high-erosion area from computational fluid dynamics and field testing. The practical result, in TechnipFMC’s words, is that TripleStep swivels wear in the elbows, which can be inspected without disassembly, rather than in the ball races. An improved environmental seal and high-performance grease at assembly virtually eliminate periodic greasing.',
    },
    {
      type: 'paragraph',
      html: 'TechnipFMC states the TripleStep lasts 1.7 to 5 times longer than competitive swivels, from accelerated wear testing at 40 ft/s with 6 ppa 20/40 sand, flow-loop tests witnessed by customers and field use. That is the maker’s claim, not a figure we have tested, but it explains why the AFAM manifold trailer arms carry Longsweep TripleStep swivels (see the <a href="/p/technipfmc-frac-manifold-trailers-skids-afam">manifold trailer listing</a>).',
    },
    {
      type: 'comparison_table',
      caption: 'Longsweep, TripleStep TSi and TSi+ compared (TechnipFMC catalogue)',
      columns: ['Feature', 'Longsweep', 'TripleStep TSi', 'TripleStep TSi+'],
      rows: [
        { cells: ['Sizes listed', '1, 1-1/2, 2 in (LS10, LS15); 2 in (LS20)', '3 and 4 in', '3 in'] },
        { cells: ['Cold working pressure', '10,000, 15,000, 20,000 psi', '6,000 psi (3 in); 10,000 and 15,000 psi (3 and 4 in); 20,000 psi (3 in)', '6,000, 10,000 and 15,000 psi'] },
        { cells: ['Elbows', 'Extra-long radius', 'Extra-long radius', 'Extra-long radius'] },
        { cells: ['Ball race', 'Hardened ball races', 'Three-step race', 'Three-step race'] },
        { cells: ['Seals', 'Packing with anti-extrusion ring', 'Improved environmental seal', 'Second seal added'] },
        { cells: ['Colour code', 'LS10 black, LS15 red, LS20 light blue', 'Silver 6K, black 10K, red 15K, light blue 20K', 'Red, 15K Fig 1505'] },
        { cells: ['Identification marks', 'None specified', '3 marks on the bell end', '2 on bell front, 2 on male, 3 on bell end'] },
      ],
    },
    {
      type: 'paragraph',
      html: 'TSi and TSi+ will not be cross assembled, so never fit a part from one into the other. TechnipFMC gives the marks above for telling them apart. TechnipFMC recommends the TSi+ for the most extreme abrasive high-pressure points in fracturing, choke-and-kill, cementing or acidizing.',
    },
    { type: 'section_head', number: '/03', title: 'Bore and flow.', anchor: 'flow' },
    {
      type: 'paragraph',
      html: 'Rate is the other half of the abrasion question. TechnipFMC tabulates flow at a maximum recommended velocity of 40 ft/s, and the bore sets the figure. The 2-inch LS15 has a 1.875 inch bore, against 1.3 inch for the 1-1/2-inch. The 3-inch TripleStep has a bigger bore again. We confirm the bore of the 2-inch LS20 at quotation rather than quoting it here. For the wider logic of velocity and erosion see <a href="/blog/flow-iron-velocity-erosion">sizing flow iron for rate</a>.',
    },
    {
      type: 'comparison_table',
      caption: 'Swivel bore and flow at TechnipFMC’s maximum recommended velocity of 40 ft/s',
      columns: ['Swivel', 'Bore', 'Flow, gpm', 'Flow, bbl/min'],
      rows: [
        { cells: ['1-1/2 in LS-15', '1.300 in', '165', '3.94'] },
        { cells: ['2 in LS-15', '1.875 in', '344', '8.20'] },
        { cells: ['3 in TSi-15, TSi-10, TSi-6', '2.750 in', '741', '17.6'] },
        { cells: ['3 in TSi-20', '3.000 in', '881', '21.0'] },
        { cells: ['4 in TSi-15', '3.500 in', '1,200', '28.6'] },
      ],
    },
    { type: 'section_head', number: '/04', title: '3-inch TripleStep part numbers.', anchor: 'part-numbers' },
    {
      type: 'paragraph',
      html: 'The 3-inch <a href="/p/technipfmc-chiksan-triplestep-swivel-joint-3-inch">TripleStep listing</a> carries TSi17 swivels with Fig 1502 ends and TSi15 Plus swivels with Fig 1505 ends. Note that the TSi17 numbers are F×M (or M×M) and the TSi15 Plus numbers are M×F, so check the ends before comparing weights.',
    },
    {
      type: 'comparison_table',
      caption: '3-inch TripleStep swivel joints, 15,000 psi: TechnipFMC part numbers by style',
      columns: ['Style', 'TSi17, Fig 1502', 'Weight', 'TSi15 Plus, Fig 1505', 'Weight'],
      rows: [
        { cells: ['10', 'P505325 (F×M); P505326 (M×M)', '58.7 kg; 64.8 kg', '—', '—'] },
        { cells: ['20', 'P505417 (F×M)', '23.8 kg', '—', '—'] },
        { cells: ['30', 'P505416 (F×M)', '31.0 kg', '—', '—'] },
        { cells: ['50', 'P505327 (F×M)', '48.4 kg', 'P563781 (M×F)', '52.0 kg'] },
        { cells: ['60', 'P505420 (F×M)', '41.3 kg', '—', '—'] },
        { cells: ['80', 'P505409 (F×M)', '65.9 kg', '—', '—'] },
        { cells: ['100', 'P505410 (F×M); P505411 (M×M)', '76.1 kg; 82.2 kg', 'P562241 (M×F)', '90.0 kg'] },
      ],
    },
    {
      type: 'paragraph',
      html: 'At 20,000 psi the 3-inch listing has the TSi20 with Fig 2002 ends, for example P527340 in Style 50 at 131.0 kg, and the 3-inch TSi15 threaded Style 10 swivel, P524218, is rated by TechnipFMC at 7,500 psi. The 4-inch range, on the <a href="/p/technipfmc-chiksan-triplestep-swivel-joint-4-inch">4-inch listing</a>, has TSi10 with Fig 1002 ends at 10,000 psi and TSi15 with Fig 1502 ends; we confirm the rating of each 4-inch part number before quoting. The 20,000 psi figures are explained in <a href="/blog/weco-1502-1505-2002-2202">1502, 1505, 2002 or 2202</a>.',
    },
    { type: 'section_head', number: '/05', title: 'How to choose.', anchor: 'choose' },
    {
      type: 'paragraph',
      html: 'In the TechnipFMC catalogue the decision is mostly made by size. A 1 to 2 inch line at 10,000 to 20,000 psi takes a Longsweep (<a href="/p/technipfmc-chiksan-longsweep-swivel-joint-10000-psi-threaded">LS10</a>, <a href="/p/technipfmc-chiksan-longsweep-swivel-joint-1502-15000-psi">LS15</a> or <a href="/p/technipfmc-chiksan-longsweep-swivel-joint-2002-20000-psi">LS20</a>). A 3 or 4 inch line takes a TripleStep. Within the TripleStep, the TSi+ is the choice for the hardest-working connections, and the TSi where the extra seal is not needed.',
    },
    {
      type: 'paragraph',
      html: 'Match the figure to the iron around it. A Fig 1502 swivel joins Fig 1502 iron, a Fig 1505 swivel is backward connectable with 3-inch 1502 iron, and Fig 2002 must only meet Fig 2002. Never mix figures or pressure ratings. For sour service, use the sour-gas swivel with its olive green paint and NACE stamping, never a standard one; see <a href="/blog/sour-gas-flowline-nace">sour-gas flowline</a>. When swivels come in for service, the elbows of a TripleStep are where wear shows; <a href="/blog/flowline-inspection-gcc">flow iron inspection</a> covers what to measure.',
    },
    {
      type: 'callout',
      tone: 'note',
      title: 'Match the name to the nameplate',
      body: 'TechnipFMC’s series names run TSi10, TSi15, TSi17, TSi20 and TSi15 Plus, and the rating belongs to the part number, not the series. Send the full part number, with the -LT suffix if present, and the ends.',
    },
    {
      type: 'product_embed',
      heading: 'Longsweep and TripleStep swivel joints',
      skus: ['IH-FMC-SJ-LS10', 'IH-FMC-SJ-LS15', 'IH-FMC-SJ-LS20', 'IH-FMC-SJ-TSI-3', 'IH-FMC-SJ-TSI-4'],
    },
    { type: 'category_link', slug: 'flow-iron-swivel-joints', label: 'Flow iron swivel joints', blurb: 'Longsweep, TripleStep, high-pressure, low-pressure and sour-gas swivel joints.' },
    {
      type: 'faq_block',
      items: [
        { question: 'Is a TripleStep a different thing from a Longsweep?', answer: 'They are different designs from the same family. Both have extra-long-radius elbows; the TripleStep adds a three-step ball race, and the TSi+ a second seal. The catalogue lists Longsweeps at 1 to 2 inch and TripleSteps at 3 and 4 inch.' },
        { question: 'How do I tell a TSi from a TSi+?', answer: 'By the marks. TechnipFMC says the TSi+ has 2 marks on the bell front, 2 on the male and 3 on the bell end, while the TSi has 3 marks on the bell end. The two must not be cross assembled.' },
        { question: 'What is Fig 1505?', answer: 'TechnipFMC’s 3-inch, 15,000 psi frac connection with longer-life design changes and a thread-start marker on the nut. It is backward connectable with Weco 3-inch 1502 iron. The TSi15 Plus swivel has Fig 1505 ends.' },
        { question: 'Do TripleStep swivels need greasing?', answer: 'TechnipFMC says the improved environmental seal and the high-performance grease fitted at assembly virtually eliminate periodic greasing. Inspect and service as the operating manual directs.' },
      ],
    },
    {
      type: 'related_articles',
      slugs: ['chiksan-swivel-joint-styles', 'technipfmc-flowline-guide', 'weco-1502-1505-2002-2202', 'flow-iron-velocity-erosion', 'flowline-inspection-gcc'],
    },
    {
      type: 'cta_block',
      heading: 'Specifying a Chiksan swivel for abrasive service?',
      body: 'Send the size, figure, pressure, style, ends and fluid, or the part number from the nameplate. We confirm the genuine TechnipFMC swivel and quote it.',
      quoteLabel: 'Ask for a quotation',
    },
  ],
}

export default ARTICLE
