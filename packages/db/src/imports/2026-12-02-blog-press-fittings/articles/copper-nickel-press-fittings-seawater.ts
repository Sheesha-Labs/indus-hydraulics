import type { BlogArticleSeed } from '../shared'

/**
 * Copper-nickel press fittings for seawater: Viega Seapress (CuNiFe, metric) and MegaPress CuNi (90:10, inch).
 * Sources: Viega Seapress range page (viega.com, fetched 2026-12-02) and Viega US Catalog 2026 introduction for
 * MegaPress CuNi, via _scripts/w2_ranges.py; Viega listing text for models 0318, 0359.3, 0511 to 0560 (components,
 * XL tool note). Viega prints no pressure or temperature figure for either system, so none is quoted.
 */
const ARTICLE: BlogArticleSeed = {
  slug: 'copper-nickel-press-fittings-seawater',
  title: 'Copper-nickel press fittings for seawater: Seapress and MegaPress CuNi',
  excerpt:
    'Seawater destroys ordinary press fittings, so Viega makes two copper-nickel systems: Seapress in CuNiFe with class approvals, and MegaPress CuNi in 90:10 copper-nickel to inch pipe. This guide shows how they differ, what pipe each takes and what to specify.',
  categorySlug: 'building-services-press-fittings',
  authorSlug: 'ayush-bhatia',
  seoTitle: 'Copper Nickel Press Fittings for Seawater',
  seoDescription:
    'Viega Seapress and MegaPress CuNi compared for seawater cooling, desalination and sprinkler lines: alloy, pipe, seals, approvals and how to order.',
  focusKeyword: 'copper nickel press fittings',
  publishedAt: '2026-12-02T19:00:00.000Z',
  bodyBlocks: [
    {
      type: 'direct_answer',
      question: 'Which press fittings can be used on seawater piping?',
      answer:
        'Viega’s two copper-nickel systems. Seapress is a CuNiFe (copper-nickel-iron) metric system, d15 to 54 and 76.1 to 108.0 mm, with EPDM seals and approvals from Lloyd’s Register, DNV, RINA, Bureau Veritas, ABS, Class NK, CCS and IRClass. MegaPress CuNi is 90:10 copper-nickel in ½ to 4", NAVSEA approved, for Schedule 40 and Class 200 CuNi pipe, with an FKM seal and an EPDM version available.',
    },
    {
      type: 'key_takeaways',
      items: [
        'Seapress and MegaPress CuNi are two different systems: metric CuNiFe with EPDM, and inch 90:10 CuNi with FKM (EPDM available).',
        'Viega lists Seapress for shipbuilding, fire-extinguishing and sprinkler systems, seawater cooling, bilge and ballast systems, and seawater desalination.',
        'MegaPress CuNi is listed for seawater cooling, fuel, fire sprinkler and marine and naval systems, on Schedule 40 or Class 200 copper-nickel pipe.',
        'Match alloy to pipe: a copper-nickel fitting belongs on copper-nickel pipe. Carbon steel and potable-water press systems are not substitutes.',
        'Viega prints no pressure or temperature figure for either system, so take the working limits from the tech data sheet for the project.',
      ],
    },
    {
      type: 'lead',
      html: 'On a UAE coastal site, seawater is a design fact: cooling water, desalination feed, ballast, bilge and the sprinkler loop of a marine yard all carry it. Ordinary carbon steel and galvanised press fittings are not built for it, and the usual answer is copper-nickel. The reasoning for the metal is in <a href="/blog/copper-nickel-vs-admiralty-brass-seawater-tubes">copper-nickel against admiralty brass in seawater tubes</a>; this article is about the press fittings that join it. The range sits on our <a href="/c/copper-nickel-press-fittings">copper-nickel press fittings</a> shelf.',
    },
    { type: 'section_head', number: '/01', title: 'Two systems, two worlds.', anchor: 'two-systems' },
    {
      type: 'comparison_table',
      caption: 'Viega copper-nickel press systems, as Viega states them',
      columns: ['Item', 'Seapress', 'MegaPress CuNi'],
      rows: [
        { cells: ['Family', 'Metric (international)', 'Inch (North American)'] },
        { cells: ['Fitting alloy', 'CuNiFe (copper-nickel-iron)', 'CuNi 90:10 (UNS C70600, DIN 86019)'] },
        { cells: ['Seal', 'EPDM, black, factory fitted', 'FKM (EPDM version available)'] },
        { cells: ['Sizes', 'd15–54 and 76.1–108.0 mm', '½–4"'] },
        { cells: ['Pipe', 'CuNiFe pipe', 'Schedule 40 and Class 200 90/10 CuNi pipe (ASTM B466, MIL-T-16420K)'] },
        { cells: ['Listed applications', 'Shipbuilding; fire-extinguishing and sprinkler; seawater cooling; bilge and ballast; seawater desalination', 'Seawater cooling; fuel; fire sprinkler; marine and naval systems'] },
        { cells: ['Approvals', 'Lloyd’s Register, DNV, RINA, Bureau Veritas, ABS, Class NK, CCS, IRClass', 'NAVSEA approval; DIN 86019'] },
        { cells: ['Pressure / temperature', 'None on the range page', 'None on the range page'] },
      ],
    },
    {
      type: 'paragraph',
      html: 'Both replace a welded or brazed joint with a pressed one, so no hot work is needed on the line. Seapress is represented in the catalogue by items such as the <a href="/p/viega-seapress-t-piece-0318">T-piece, Model 0318</a> and the <a href="/p/viega-seapress-flange-0359-3">flange, Model 0359.3</a>. MegaPress CuNi runs from adapters to unions: <a href="/p/viega-megapress-cuni-coupling-0515">couplings</a>, <a href="/p/viega-megapress-cuni-90-elbow-0516">90° elbows</a>, <a href="/p/viega-megapress-cuni-tee-0518">tees</a> and <a href="/p/viega-megapress-cuni-flange-0559">flanges</a> in ½ to 4".',
    },
    { type: 'section_head', number: '/02', title: 'Choosing between Seapress and MegaPress CuNi.', anchor: 'choose' },
    {
      type: 'prose',
      html: '<ul><li><strong>Follow the pipe and the unit system.</strong> Seapress is built for CuNiFe pipe in millimetres. MegaPress CuNi is built for Schedule 40 or Class 200 90/10 pipe in inches. The pipe on the drawing decides.</li><li><strong>Follow the approval the client names.</strong> A shipyard, classification-society survey or marine contract points to Seapress with its class approvals. A project written to NAVSEA or ASTM and MIL pipe standards points to MegaPress CuNi.</li><li><strong>Follow the seal.</strong> Seapress is EPDM. MegaPress CuNi is FKM, with EPDM on request. Viega pairs FKM with higher temperatures and chemicals, and says never to use it in potable water or gas, so keep these fittings out of drinking-water and fuel-gas lines.</li><li><strong>Follow the size.</strong> Seapress covers d15 to 54 and d76.1 to 108.0 mm, with no sizes between. MegaPress CuNi is continuous from ½ to 4".</li></ul>',
    },
    {
      type: 'callout',
      tone: 'warning',
      title: 'Do not substitute a different alloy.',
      body: 'Copper-nickel press fittings are for copper-nickel pipe. A carbon steel or stainless press system on seawater is a different corrosion problem, and bronze potable-water fittings are not made for seawater duty. If a drawing says “press fittings” on a seawater line without naming the alloy, ask the consultant before pricing.',
    },
    { type: 'section_head', number: '/03', title: 'Installing copper-nickel press joints.', anchor: 'install' },
    {
      type: 'paragraph',
      html: 'The sequence is the one Viega gives for its press systems: cut the pipe square, deburr inside and outside, mark the insertion depth, check that the sealing element and, on MegaPress CuNi, the grip ring and separator ring are present, clean and undamaged, push on to the stop and press. MegaPress CuNi uses Smart Connect, so an unpressed joint is caught during the leakage test. The XL models of MegaPress CuNi, in the larger sizes, must be installed with MegaPress XL rings and a PressBooster or Z3 actuator; the smaller sizes use jaws or rings by size. The <a href="/blog/viega-press-tools-jaws-rings-guide">press tools guide</a> covers the match, and <a href="/blog/smart-connect-press-fitting-pressure-test">Smart Connect and pressure testing</a> covers the test. Viega notes that sealing materials age thermally, faster as the medium temperature rises, and that unusual duties such as industrial heat recovery need the appliance maker’s specification compared with the press system’s. A seawater cooling circuit that rejects heat from a process is one of those, so state the real temperature range when you enquire. Keep sealing elements clean and protected until they are pressed: <a href="/blog/storing-fittings-and-seals-on-site">storing fittings and seals on site</a> explains how.',
    },
    { type: 'section_head', number: '/04', title: 'Where each one is used, and where it is not.', anchor: 'uses' },
    {
      type: 'paragraph',
      html: 'Seapress, with its class approvals, is the system for vessels and marine structures: ballast, bilge, seawater cooling and the fire-extinguishing lines that classification societies survey. The same alloy suits desalination plant pipework on shore. MegaPress CuNi is listed for fuel as well as seawater cooling and sprinklers, which suits naval and industrial service where one pipe family covers several fluids; where it carries fuel, confirm the seal and the approval for that fluid with us before ordering. Neither system is a drinking-water or fuel-gas system, and neither replaces the stainless or copper systems in the <a href="/blog/potable-water-press-systems-stainless-copper-multilayer">potable water guide</a>. For cooling circuits that stay inside the building on carbon steel, the right page is <a href="/blog/press-fittings-chilled-water-fire-protection">chilled water, heating and fire protection</a>.',
    },
    { type: 'section_head', number: '/05', title: 'What to specify and send for a quote.', anchor: 'quote' },
    {
      type: 'prose',
      html: '<ul><li>The system: Seapress, MegaPress CuNi, or “to be confirmed against the pipe”.</li><li>The pipe: CuNiFe in mm, or Schedule 40 or Class 200 90/10 in inches, with the standard.</li><li>The application: seawater cooling, desalination, sprinkler, ballast and so on, and the seal you want (EPDM or FKM on MegaPress CuNi).</li><li>Sizes and quantities by Viega model, and the working pressure and temperature, which we check against Viega’s tech data sheet.</li><li>Any approval the client or classification society requires, so we send the matching Viega certificates with the offer.</li></ul>',
    },
    {
      type: 'product_embed',
      heading: 'Viega copper-nickel press fittings',
      skus: ['IH-VGA-0318', 'IH-VGA-0359-3', 'IH-VGA-0515', 'IH-VGA-0516', 'IH-VGA-0518', 'IH-VGA-0559'],
    },
    { type: 'category_link', slug: 'copper-nickel-press-fittings', label: 'Copper-nickel press fittings', blurb: 'Seapress and MegaPress CuNi for seawater and marine piping.' },
    { type: 'category_link', slug: 'press-tools-jaws-rings', label: 'Press tools, jaws and rings', blurb: 'Jaws, rings and actuators by system and size.' },
    {
      type: 'faq_block',
      items: [
        { question: 'What is Seapress made of?', answer: 'Viega makes Seapress from CuNiFe, a copper-nickel-iron alloy, with a black EPDM sealing element fitted at the factory.' },
        { question: 'Is MegaPress CuNi approved for naval use?', answer: 'Viega lists NAVSEA approval and DIN 86019 for the system. We send the Viega certificate with the offer; the project confirms what its own authority or client requires.' },
        { question: 'Can I use Seapress on fire sprinkler lines?', answer: 'Viega lists fire-extinguishing and sprinkler systems among the Seapress applications, alongside shipbuilding and seawater cooling. Confirm acceptance with the consultant and the authority.' },
        { question: 'What pressure and temperature does it handle?', answer: 'Viega’s range pages give no figure for either system. We take the limits from the tech data sheet for the model and size in your quotation.' },
      ],
    },
    {
      type: 'related_articles',
      slugs: ['copper-nickel-vs-admiralty-brass-seawater-tubes', 'epdm-hnbr-fkm-press-fitting-seals', 'viega-press-tools-jaws-rings-guide', 'metric-vs-inch-viega-press-systems', 'press-fittings-chilled-water-fire-protection'],
    },
    {
      type: 'cta_block',
      heading: 'Seawater line to price?',
      body: 'Send the pipe alloy and standard, sizes, application and seal preference. We quote the Viega system from Dubai for UAE and GCC delivery and send the Viega certificates with the offer.',
      quoteLabel: 'Ask for a quotation',
    },
  ],
}

export default ARTICLE
