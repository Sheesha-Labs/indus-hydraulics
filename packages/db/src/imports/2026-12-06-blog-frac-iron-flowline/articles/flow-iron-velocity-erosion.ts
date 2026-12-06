import type { BlogArticleSeed } from '../shared'

/**
 * 40 ft/s: sizing flow iron for rate and erosion, with TechnipFMC's bore and flow tables for swivels, pups,
 * plug valves and swing check valves.
 * Facts used (research folder TechnipFMC/_blog): catalogue-general.md (Flow rates at maximum recommended
 * velocity of 40 FPS for swivel joints, pup joints, plug valves and swing check valves; Manifold trailers and
 * skids; Inspection services; Warnings and cautions); facts/IH-FMC-SJ-LS15.json (bores, 2-inch LS15 FAQ).
 * The flow-rate formula in section 1 is the standard pipe-flow conversion and reproduces the catalogue figures.
 * Weco, Chiksan and Coflexip are registered trademarks of TechnipFMC.
 */
const ARTICLE: BlogArticleSeed = {
  slug: 'flow-iron-velocity-erosion',
  title: '40 ft/s: sizing flow iron for rate and erosion with TechnipFMC’s bore and flow tables',
  excerpt:
    'TechnipFMC publishes the flow each swivel joint, pup joint, plug valve and check valve can pass at its maximum recommended velocity of 40 ft/s. This guide shows how to use those tables to size a frac line for rate, why a higher pressure rating can mean a smaller bore, and where the limit is set.',
  categorySlug: 'frac-iron-flowline',
  authorSlug: 'ayush-bhatia',
  seoTitle: 'Frac Iron Flow Rate: 40 ft/s Bore Tables',
  seoDescription:
    'Size frac iron for rate with TechnipFMC’s 40 ft/s limit: gpm and bbl/min by bore for swivels, pup joints, plug valves and check valves, with worked examples.',
  focusKeyword: 'frac iron flow rate',
  publishedAt: '2026-12-06T17:00:00.000Z',
  bodyBlocks: [
    {
      type: 'direct_answer',
      question: 'What is the maximum recommended velocity in TechnipFMC flow iron?',
      answer:
        'TechnipFMC tabulates flow rates at a maximum recommended velocity of 40 ft/s for its swivel joints, pup joints, plug valves and swing check valves, by bore. A 3 inch Fig 1502 line with a 2.750 inch bore passes about 741 gpm (17.6 bbl/min) at that velocity, and a 4 inch Fig 1502 integral pup with a 3.500 inch bore about 1,200 gpm (28.6 bbl/min).',
    },
    {
      type: 'key_takeaways',
      items: [
        'The 40 ft/s figure is TechnipFMC’s maximum recommended velocity. It is a ceiling for the iron, not a target, and the catalogue ties each flow rate to the bore.',
        'Bore, not nominal size, sets the capacity. A 2 inch Fig 2002 or 2202 pup joint has a 1.300 inch bore and passes 165 gpm; a 2 inch 1502 pup has a 1.750 inch bore and passes 300 gpm.',
        'The smallest bore in the line governs. A line is only as fast as its swivel, valve or pup with the least flow area.',
        'Rate and erosion are two sides of the same limit: sand-laden fluid wears the iron faster as velocity rises, and TechnipFMC’s warnings say never to use severely worn, eroded or corroded products.',
        'For a rate beyond one line, split it across parallel lines. TechnipFMC rates its standard manifold trailers up to 107 BPM for that reason.',
      ],
    },
    {
      type: 'lead',
      html: 'Frac iron is sold by size and pressure, but a job is planned by rate. Moving from one to the other means working out the flow a line can pass at a sensible velocity. TechnipFMC does this work for its own iron in the flow-rate tables of its catalogue, using one limit: 40 ft/s. This guide reproduces the tables that matter, shows how to use them, and explains why the bore on the nameplate row matters more than the nominal size. For the fundamentals of frac and flow iron, see <a href="/blog/flow-iron-explained">flow iron explained</a>. The swivels, pups and valves discussed are on the <a href="/brands/technipfmc">TechnipFMC brand page</a>. Weco, Chiksan and Coflexip are registered trademarks of TechnipFMC.',
    },
    { type: 'section_head', number: '/01', title: 'How the 40 ft/s table is built.', anchor: 'table' },
    {
      type: 'paragraph',
      html: 'The flow at a given velocity is the bore area multiplied by the velocity. In field units that is flow in gpm = 2.448 × velocity in ft/s × bore in inches squared, which is the standard pipe-flow conversion. For a 2.750 inch bore at 40 ft/s, the result is about 741 gpm, which is what TechnipFMC prints for the 3 inch ULT 150 plug valve, the 3 inch 1502 integral pup joint and the 3 inch TSi-15 swivel. Divide gpm by 42 for barrels per minute: 741 gpm is 17.6 bbl/min. You can check any row of the catalogue table this way.',
    },
    {
      type: 'paragraph',
      html: 'The same table covers swivel joints, pup joints, plug valves and swing check valves. It is a limit per component, not per line, so you read the row for each component and take the lowest.',
    },
    { type: 'section_head', number: '/02', title: 'Swivel joints: bore by model.', anchor: 'swivels' },
    {
      type: 'comparison_table',
      caption: 'Chiksan swivel joint bore and flow at 40 ft/s (TechnipFMC catalogue; selected rows)',
      columns: ['Swivel model', 'Bore (in)', 'Flow, gpm', 'Flow, bbl/min'],
      rows: [
        { cells: ['3/8" and 1/2" high pressure', '0.547', '29', '0.70'] },
        { cells: ['3/4" and 1" low and high pressure', '1.000', '98', '2.33'] },
        { cells: ['1-1/2" LS-15, 2" LSG-15 and LS-20', '1.300', '165', '3.94'] },
        { cells: ['2" LS-15', '1.875', '344', '8.20'] },
        { cells: ['2" low and high pressure', '2.000', '392', '9.33'] },
        { cells: ['3" TSi-15, TSi-10 and TSi-6', '2.750', '741', '17.6'] },
        { cells: ['3" LS-20, LSG-15 and TSi-20', '3.000', '881', '21.0'] },
        { cells: ['4" TSi-15 and HPTL', '3.500', '1,200', '28.6'] },
        { cells: ['4" TSi-10', '3.750', '1,377', '32.8'] },
        { cells: ['4" LS-10', '3.875', '1,470', '35.0'] },
        { cells: ['4" high pressure', '4.000', '1,567', '37.3'] },
      ],
    },
    {
      type: 'paragraph',
      html: 'The 2 inch LS-15 on <a href="/p/technipfmc-chiksan-longsweep-swivel-joint-1502-15000-psi">the LS15 listing</a> has a 1.875 inch bore and passes 344 gpm (8.2 bbl/min) at 40 ft/s, while the 2 inch LS-20 has a 1.300 inch bore and passes 165 gpm. The 3 inch TSi swivels are on <a href="/p/technipfmc-chiksan-triplestep-swivel-joint-3-inch">the TripleStep 3 inch listing</a> and the 4 inch on <a href="/p/technipfmc-chiksan-triplestep-swivel-joint-4-inch">the 4 inch listing</a>. Which swivel suits which duty is covered in the swivel guides to <a href="/blog/chiksan-swivel-joint-styles">Chiksan styles</a> and <a href="/blog/longsweep-vs-triplestep-swivels">Longsweep against TripleStep</a>.',
    },
    { type: 'section_head', number: '/03', title: 'Pup joints, valves and checks.', anchor: 'pups-valves' },
    {
      type: 'comparison_table',
      caption: 'Pup joint, plug valve and swing check valve bore and flow at 40 ft/s (TechnipFMC catalogue; selected rows)',
      columns: ['Component', 'Bore (in)', 'Flow, gpm', 'Flow, bbl/min'],
      rows: [
        { cells: ['2" 602, 1002, 1502 integral pup', '1.750', '300', '7.14'] },
        { cells: ['2" 2002, 2202 integral pup', '1.300', '165', '3.94'] },
        { cells: ['3" 602, 1002, 1502 integral pup', '2.750', '741', '17.6'] },
        { cells: ['3" 1502 NPST pup', '2.625', '675', '16.1'] },
        { cells: ['3" 2002, 2202 integral pup', '3.000', '881', '21.0'] },
        { cells: ['4" 1502 integral pup', '3.500', '1,200', '28.6'] },
        { cells: ['4" 1502 NPST pup', '3.000', '881', '21.0'] },
        { cells: ['4" 602, 1002 integral pup', '3.875', '1,470', '35.0'] },
        { cells: ['3" ULT 150 plug valve', '2.750', '741', '17.6'] },
        { cells: ['3" ULT 200 plug valve', '3.000', '881', '21.0'] },
        { cells: ['4" ULT 150 plug valve', '3.500', '1,200', '28.6'] },
        { cells: ['4" 1502 swing check valve', '3.500', '1,200', '28.6'] },
      ],
    },
    {
      type: 'paragraph',
      html: 'Two patterns show up. In 2 inch, the 20,000 psi and 15,000 psi sour (2002 and 2202) components have a smaller bore than the 1502 ones, so a higher rating costs flow. In 3 inch it is the other way round: the 2002 and 2202 bore is 3.000 inch against 2.750 inch. And in 4 inch, an NPST (non-pressure seal) 1502 pup has a smaller bore than the integral 1502 pup, 3.000 inch against 3.500 inch, so the choice of build changes the flow. The build difference between integral and NPS pups is the subject of <a href="/blog/integral-vs-nps-pup-joints">integral or NPS pup joints</a>, and the figure differences are in <a href="/blog/weco-1502-1505-2002-2202">1502, 1505, 2002 or 2202</a>. The valves are on the <a href="/c/oilfield-plug-valves">plug valve shelf</a>.',
    },
    { type: 'section_head', number: '/04', title: 'A worked example.', anchor: 'example' },
    {
      type: 'paragraph',
      html: 'Say a treatment is planned at 40 bbl/min through 15,000 psi Fig 1502 iron. One 3 inch line passes 17.6 bbl/min at the limit, so it takes three lines (52.8 bbl/min of capacity). One 4 inch line with a 3.500 inch bore passes 28.6 bbl/min, so two lines (57.2 bbl/min) do it. If a 4 inch line has an NPST pup in it, the pup limits that line to 21.0 bbl/min, and the two-line plan has only 42.0 bbl/min of capacity against the 40 bbl/min target, which is barely any margin. This is arithmetic from the tables above, not a design: a real line is also sized for the pressure, the fluid and the manifold layout, and the planning belongs to your engineers.',
    },
    {
      type: 'paragraph',
      html: 'TechnipFMC’s manifold trailers use the same logic. The standard manifold trailer and the articulating frac arm manifold are each rated up to 15,000 psi standard service and flow up to 107 BPM, and the ground-level frac missile is capable of 120 BPM. The catalogue prints no model or part numbers for them, so we quote those to your specification. Our listing is <a href="/p/technipfmc-weco-integral-tee-fig-1502">the Fig 1502 integral tee</a> for the branches, and the manifold range is on the <a href="/c/flow-iron-manifolds">flow iron manifolds</a> shelf.',
    },
    { type: 'section_head', number: '/05', title: 'Erosion in practice.', anchor: 'erosion' },
    {
      type: 'paragraph',
      html: 'Sand and proppant wear flow iron at places where the stream is forced to change direction or slows down: elbows, tees, crosses, the inlet of a valve and the seat. The higher the velocity, the faster the wear, and no catalogue turns that into a replacement date. What TechnipFMC does say is that the user must not use severely worn, eroded or corroded products, must remove leaking parts from service, and must inspect equipment at regular intervals. It also offers inspection services, with thickness testing and asset tracking.',
    },
    {
      type: 'paragraph',
      html: 'The practical steps are to keep each line under the 40 ft/s ceiling with a margin, to know the smallest bore in every line, to record the rate and volume pumped through each component, and to inspect the high-wear places first. The inspection guide for flow iron, with what to check and when to scrap, is <a href="/blog/flowline-inspection-gcc">flow iron inspection and recertification</a>. For the fitting ratings behind each line, read <a href="/blog/manifold-fitting-pressure-ratings">manifold fitting pressure ratings</a>.',
    },
    {
      type: 'product_embed',
      heading: 'Swivels, pups and valves from the tables',
      skus: ['IH-FMC-SJ-LS15', 'IH-FMC-SJ-TSI-3', 'IH-FMC-SJ-TSI-4', 'IH-FMC-PUP-INT-1502', 'IH-FMC-PUP-NPS-1502', 'IH-FMC-ULT-3'],
    },
    {
      type: 'category_link',
      slug: 'flow-iron-pup-joints',
      label: 'Flow iron pup joints',
      blurb: 'Integral and NPS pup joints in 602, 1002, 1502 and 2002 figures.',
    },
    {
      type: 'category_link',
      slug: 'flow-iron-swivel-joints',
      label: 'Flow iron swivel joints',
      blurb: 'Chiksan Longsweep, TripleStep and high-pressure swivels.',
    },
    {
      type: 'faq_block',
      items: [
        {
          question: 'Is 40 ft/s a limit or a recommendation?',
          answer:
            'TechnipFMC calls it the maximum recommended velocity. It is the figure its flow table is built on. Lower velocity gives more margin for wear, particularly in sand service.',
        },
        {
          question: 'Why does a higher-pressure iron sometimes pass less flow?',
          answer:
            'In some sizes the catalogue gives the higher-rated figure a smaller bore. A 2 inch 2002 or 2202 component has a 1.300 inch bore against 1.750 inch for 2 inch 1502. In 3 inch the 2002 and 2202 bore is larger, so read the table, not the rating.',
        },
        {
          question: 'Which bore governs a mixed line?',
          answer:
            'The smallest one. Take the flow from the table for every swivel, valve, check and pup in the line, and use the lowest.',
        },
        {
          question: 'Do the tables include fittings such as tees and elbows?',
          answer:
            'The catalogue’s flow table covers swivel joints, pup joints, plug valves and swing check valves. For fittings, send us the figure and size and we confirm the bore from the part number.',
        },
      ],
    },
    {
      type: 'related_articles',
      slugs: ['integral-vs-nps-pup-joints', 'weco-1502-1505-2002-2202', 'flowline-inspection-gcc', 'manifold-fitting-pressure-ratings'],
    },
    {
      type: 'cta_block',
      heading: 'Sizing a frac line?',
      body: 'Send the target rate, the figure and pressure, and the components in the line. We confirm the TechnipFMC part numbers and the bore of each.',
      quoteLabel: 'Ask for a quotation',
    },
  ],
}

export default ARTICLE
