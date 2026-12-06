import type { BlogArticleSeed } from '../shared'

/**
 * Chiksan swivel joint styles. Facts: _blog/catalogue-general.md (original Chiksan swivel joints, Chiksan swivel joint
 * styles, specifications, flow rates, warnings), _blog/facts/IH-FMC-SJ-LS10, SJ-LS15, SJ-LS20, SJ-HP, SJ-LP, SJ-SOUR,
 * SJ-CT, CC-HOSE.json.
 */
const ARTICLE: BlogArticleSeed = {
  slug: 'chiksan-swivel-joint-styles',
  title: 'Chiksan swivel joint styles 10 to 100: choosing the configuration',
  excerpt:
    'Chiksan swivel joints are built from standard pieces into nine styles: 10, 20, 30, 40, 50, 60, 70, 80 and 100. This guide explains what the style number decides, how it combines with size, pressure and ends, and shows TechnipFMC part numbers by style for the 2-inch Longsweep range.',
  categorySlug: 'frac-iron-flowline',
  authorSlug: 'ayush-bhatia',
  seoTitle: 'Chiksan Swivel Joint Styles Explained',
  seoDescription:
    'Chiksan swivel joint styles 10, 20, 30, 40, 50, 60, 70, 80 and 100: what the style fixes, how to pick one, and TechnipFMC part numbers by style at 2 inch.',
  focusKeyword: 'chiksan swivel joint styles',
  publishedAt: '2026-12-06T09:00:00.000Z',
  bodyBlocks: [
    {
      type: 'direct_answer',
      question: 'How do I choose a Chiksan swivel joint style?',
      answer:
        'Choose the style from TechnipFMC’s drawing for the movement your line needs, then the size, pressure and end connections. Style 20 is a straight in-line swivel and Style 30 a single elbow; the other styles add elbows and swivels for movement in two or three planes. All nine styles give 360° rotation.',
    },
    {
      type: 'key_takeaways',
      items: [
        'Chiksan swivel joints are assembled from two or more standard pieces into nine basic styles: 10, 20, 30, 40, 50, 60, 70, 80 and 100.',
        'The style decides the geometry. Size, cold working pressure and end connection are chosen separately, and each combination has its own TechnipFMC part number.',
        'Not every style is published at every size and rating. At 2 inch, the Longsweep LS15 has numbers for Styles 10, 20, 30, 50, 60, 70, 80 and 100; other combinations are consult-factory.',
        'Weight climbs with the number of pieces: at 2 inch and 15,000 psi, Style 20 is 14.0 kg and Style 100 is 36.0 kg.',
        'A swivel can be rotated under pressure, but TechnipFMC does not recommend it for continuous rotary motion.',
      ],
    },
    {
      type: 'lead',
      html: 'A swivel joint is one of the few pieces of flow iron that is meant to move. On a frac or cementing job it lets a hard line absorb rig-up misalignment and the movement of a pump truck, without a flexible hose. Chiksan® is TechnipFMC’s swivel joint range, and its style system is how a handful of standard pieces becomes a joint that fits a particular line. This guide explains the system, shows how it applies to the <a href="/c/flow-iron-swivel-joints">TechnipFMC swivel joint range</a>, and gives part numbers by style. Chiksan is a registered trademark of TechnipFMC.',
    },
    { type: 'section_head', number: '/01', title: 'What the style number fixes.', anchor: 'styles' },
    {
      type: 'paragraph',
      html: 'TechnipFMC builds Chiksan swivel joints from two or more standard pieces, and the combinations fall into nine basic styles: 10, 20, 30, 40, 50, 60, 70, 80 and 100. They give 360° rotation and movement in one, two or three planes. The two simplest are easy to describe. <strong>Style 20</strong> is a straight in-line swivel: it lets one end of a run turn relative to the other. <strong>Style 30</strong> is a single elbow with a swivel. The other styles add more elbows and swivels, which is what gives movement in a second and third plane. TechnipFMC shows each style as a drawing with dimensions A to D, and the dimensions in our size tables follow those drawings.',
    },
    {
      type: 'paragraph',
      html: 'In practice the style number answers one question: how many planes of movement does this connection need, and how far is the offset between the two ends? Pick the style from the drawing, then confirm size, pressure and ends. If you have a sketch of the run rather than a style number, send the sketch and we match the style. For the wider picture of how swivels, pups and fittings make up a treating line, see <a href="/blog/flow-iron-explained">flow iron explained</a>.',
    },
    { type: 'section_head', number: '/02', title: 'The series: pressure, ends and colour.', anchor: 'series' },
    {
      type: 'paragraph',
      html: 'The style is only the geometry. The series sets the pressure, the end connection and the colour code, and every style is available in the series that fits your iron. A 15,000 psi line in Fig 1502 iron takes an LS15 with Fig 1502 ends; a 20,000 psi line in Fig 2002 takes an LS20. Fig 1502 and Fig 2002 must never be mixed, which is the same rule as for unions (see <a href="/blog/hammer-union-figure-numbers">hammer union figure numbers</a>).',
    },
    {
      type: 'comparison_table',
      caption: 'Chiksan swivel joint series: pressure, ends, colour code and sizes (TechnipFMC catalogue)',
      columns: ['Series', 'Cold working pressure', 'Ends', 'Colour', 'Sizes'],
      rows: [
        { cells: ['High-pressure (HP)', '6,000 psi', 'Female line pipe thread', 'Silver (carbon steel)', '3/8 to 4 in'] },
        { cells: ['Longsweep LS10', '10,000 psi', 'Female line pipe thread', 'Black', '1, 1-1/2, 2 in'] },
        { cells: ['Longsweep LS15', '15,000 psi', 'Weco Fig 1502', 'Red', '1, 1-1/2, 2 in'] },
        { cells: ['Longsweep LS20', '20,000 psi', 'Weco Fig 2002', 'Light blue', '2 in'] },
        { cells: ['TripleStep TSi', '6,000 to 20,000 psi', 'Weco Fig 602 to 2002', 'Silver, black, red, light blue', '3 and 4 in'] },
        { cells: ['Sour gas', '6,000 to 20,000 psi', 'Integral Weco wing union', 'Olive green', '3/8 to 4 in'] },
        { cells: ['Low-pressure, ductile iron', '175 psi flanged; 600 psi threaded', 'Flanged or threaded', 'None', '1/2 to 4 in'] },
        { cells: ['Low-pressure, carbon steel', '275 psi flanged; 1,000 psi threaded or bevelled', 'Flanged, threaded or bevelled', 'None', '2 to 4 in'] },
      ],
    },
    {
      type: 'paragraph',
      html: 'The listings follow the same split: <a href="/p/technipfmc-chiksan-high-pressure-swivel-joint-6000-psi">high-pressure</a>, <a href="/p/technipfmc-chiksan-longsweep-swivel-joint-10000-psi-threaded">LS10</a>, <a href="/p/technipfmc-chiksan-longsweep-swivel-joint-1502-15000-psi">LS15</a>, <a href="/p/technipfmc-chiksan-longsweep-swivel-joint-2002-20000-psi">LS20</a>, <a href="/p/technipfmc-chiksan-low-pressure-swivel-joint">low-pressure</a> and <a href="/p/technipfmc-chiksan-sour-gas-swivel-joint-nace">sour gas</a>. The TripleStep range, and when to prefer it to a Longsweep, is the subject of <a href="/blog/longsweep-vs-triplestep-swivels">Longsweep or TripleStep</a>.',
    },
    { type: 'section_head', number: '/03', title: 'Part numbers by style at 2 inch.', anchor: 'part-numbers' },
    {
      type: 'paragraph',
      html: 'The clearest way to see the style system is to hold the size constant. The table lists TechnipFMC’s published 2-inch Longsweep part numbers by style. A dash means TechnipFMC prints no number for that combination; it may still be built, so ask. LS10 numbers are threaded. LS15 numbers are Fig 1502 M×F, where M is the wing-nut end and F the threaded female sub. LS20 numbers are Fig 2002, with the ends shown.',
    },
    {
      type: 'comparison_table',
      caption: '2-inch Longsweep swivel joints: TechnipFMC part numbers by style, with LS15 weight',
      columns: ['Style', 'LS10 threaded', 'LS15 Fig 1502 M×F', 'LS15 weight', 'LS20 Fig 2002'],
      rows: [
        { cells: ['10', '3139476', '3139905', '29.0 kg', '3144570 (M×F)'] },
        { cells: ['20', '3139888', '3144126', '14.0 kg', 'P524579 (M×M)'] },
        { cells: ['30', '3139889', '3144125', '17.0 kg', '—'] },
        { cells: ['40', '3139890', '—', '—', '—'] },
        { cells: ['50', '3139904', '3139475', '24.0 kg', '3144569 (M×F)'] },
        { cells: ['60', '3144545', '3144630', '22.0 kg', 'P512325 (M×M)'] },
        { cells: ['70', '3139891', 'P505482', '27.0 kg', '—'] },
        { cells: ['80', '3139892', '3139901', '31.0 kg', '—'] },
        { cells: ['100', '—', '3144094', '36.0 kg', '3144572 (M×M)'] },
      ],
    },
    {
      type: 'paragraph',
      html: 'Two things stand out. First, the weight tracks the number of pieces: a straight Style 20 swivel is 14.0 kg, a single-elbow Style 30 is 17.0 kg, and Style 100 is 36.0 kg. Weight is worth knowing when you plan how a joint will be supported. Second, end configuration changes the number. The 2-inch LS15 Style 10 is 3139905 in M×F, 3139477 in M×M and P518960 in F×F, each with its own weight (29.0, 33.0 and 24.0 kg). Always state the ends.',
    },
    {
      type: 'paragraph',
      html: 'At the smaller sizes the published choice is narrower. The 1-inch LS15 has numbers for Styles 10, 30, 50 and 80, and the 1-1/2-inch for Styles 10, 50 and 80. TechnipFMC marks other combinations consult-factory. High-pressure threaded swivels are published from 3/8 to 4 inch in Styles 10 to 80, though TechnipFMC prints a few numbers against two styles, so we confirm the style when we quote.',
    },
    { type: 'section_head', number: '/04', title: 'Choosing in practice.', anchor: 'choosing' },
    {
      type: 'paragraph',
      html: 'Work through four decisions in order. <strong>Pressure and figure:</strong> match the iron the swivel will join, so Fig 1502 ends for 1502 iron and Fig 2002 for 2002. <strong>Size:</strong> match the line bore; TechnipFMC gives the 2-inch LS15 a 1.875 inch bore, which at its maximum recommended velocity of 40 ft/s passes about 344 gpm (8.2 bbl/min). The bore and flow logic is in <a href="/blog/flow-iron-velocity-erosion">sizing flow iron for rate</a>. <strong>Style:</strong> from the drawing, for the planes of movement the connection must give. <strong>Ends:</strong> M×F, M×M or F×F, to suit the parts either side.',
    },
    {
      type: 'callout',
      tone: 'warning',
      title: 'External loads and rotation',
      body: 'A Chiksan joint can be rotated under fluid pressure, but TechnipFMC does not recommend it where continuous rotary motion is needed. TechnipFMC also states that the design rating is valid only without external axial, bending or torsional loads, and that suspending iron can over-stress it. If the swivel will carry load from an overhead hang-off or a long unsupported run, consult the factory through us before ordering.',
    },
    {
      type: 'paragraph',
      html: 'Swivels are field repairable. TechnipFMC supplies repair kits for packing, bearings and ball plugs, though the catalogue prints no kit part numbers, so send the swivel part number and we quote the kit. For what to look for when a joint comes in for inspection, see <a href="/blog/flowline-inspection-gcc">flow iron inspection and recertification</a>. For cold-climate and sour duty, the <a href="/blog/low-temperature-flowline-lt">-LT builds</a> and <a href="/blog/sour-gas-flowline-nace">sour-gas swivels</a> have their own ratings. The <a href="/p/technipfmc-chiksan-coiled-tubing-reel-frac-swivel">coiled tubing reel and frac swivels</a> and the <a href="/p/technipfmc-chiksan-cementing-circulating-hose-loops">cementing and circulating hose loops</a> are separate designs built from the same swivel technology.',
    },
    { type: 'section_head', number: '/05', title: 'What to send for a quotation.', anchor: 'quote' },
    {
      type: 'paragraph',
      html: 'The fastest route is the TechnipFMC part number from the nameplate or your parts list, with the -LT suffix if there is one. Without it, send the series (LS10, LS15, LS20, TSi or high-pressure), size, style number or a sketch of the run, end configuration, and whether the service is standard or sour. We confirm the part and the build. The wider range is mapped in the <a href="/blog/technipfmc-flowline-guide">TechnipFMC flowline guide</a> and on the <a href="/brands/technipfmc">TechnipFMC brand page</a>.',
    },
    {
      type: 'product_embed',
      heading: 'Chiksan swivel joints',
      skus: ['IH-FMC-SJ-LS10', 'IH-FMC-SJ-LS15', 'IH-FMC-SJ-LS20', 'IH-FMC-SJ-HP', 'IH-FMC-SJ-TSI-3', 'IH-FMC-SJ-SOUR'],
    },
    { type: 'category_link', slug: 'flow-iron-swivel-joints', label: 'Flow iron swivel joints', blurb: 'Every Chiksan swivel joint series with size tables by style.' },
    { type: 'category_link', slug: 'flow-iron-flow-line', label: 'Flow iron flow line', blurb: 'Cementing and circulating hose loops, TPR and other flow line equipment.' },
    {
      type: 'faq_block',
      items: [
        { question: 'I only have a sketch of the line. Can you pick the style?', answer: 'Yes. Send the sketch with the size, pressure, end connections and the movement the joint must allow. We match it to the TechnipFMC style drawings and quote the part number.' },
        { question: 'Can I put an LS15 swivel in a Fig 2002 line?', answer: 'No. Fig 1502 and Fig 2002 must never be mixed. A 20,000 psi Fig 2002 line takes the LS20, which has Fig 2002 ends.' },
        { question: 'Is every style available at every size?', answer: 'No. TechnipFMC publishes part numbers for specific combinations and marks others consult-factory. For example, the 2-inch LS15 has numbers for eight of the nine styles, with no Style 40 listed, while the 1-inch has four styles.' },
        { question: 'Does a -LT swivel have a different style?', answer: 'No. The -LT suffix is added to the standard part number and the dimensions are the same. The difference is Charpy testing of the pressure-containing parts at -40 °F and low-temperature seals.' },
      ],
    },
    {
      type: 'related_articles',
      slugs: ['technipfmc-flowline-guide', 'longsweep-vs-triplestep-swivels', 'weco-1502-1505-2002-2202', 'flow-iron-explained', 'integral-vs-nps-pup-joints'],
    },
    {
      type: 'cta_block',
      heading: 'Need a Chiksan swivel joint?',
      body: 'Send the part number, or the series, size, style, ends and service. We confirm the genuine TechnipFMC part and quote it.',
      quoteLabel: 'Ask for a quotation',
    },
  ],
}

export default ARTICLE
