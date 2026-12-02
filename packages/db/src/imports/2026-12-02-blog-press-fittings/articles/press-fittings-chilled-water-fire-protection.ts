import type { BlogArticleSeed } from '../shared'

/**
 * Carbon steel press fittings for chilled water, heating and wet fire protection.
 * Sources: Viega range pages for Megapress, Megapress S, Prestabo, Prestabo LF, Sanpress Inox and Temponox
 * (viega.com, fetched 2026-12-02, via _scripts/w2_ranges.py); Viega US Catalog 2026 introductions for MegaPress and
 * MegaPress 316 (no pressure or temperature figures printed); Viega Megapress product text on zinc-nickel coating
 * and condensation; Viega Middle East deck quoting a BSRIA time-and-motion study; Smart Connect test pressures.
 */
const ARTICLE: BlogArticleSeed = {
  slug: 'press-fittings-chilled-water-fire-protection',
  title: 'Press fittings for chilled water, heating and fire protection on carbon steel',
  excerpt:
    'Carbon steel press fittings let an MEP contractor join chilled water, heating and wet sprinkler pipework without welding or hot-work permits. This guide covers which Viega system fits which service, what the seals allow, and what a consultant should check before approving the submittal.',
  categorySlug: 'building-services-press-fittings',
  authorSlug: 'ayush-bhatia',
  seoTitle: 'Carbon Steel Press Fittings for HVAC',
  seoDescription:
    'Which Viega carbon steel press fittings suit chilled water, heating and wet fire protection: Megapress, Megapress S, Prestabo, seals, limits and testing.',
  focusKeyword: 'carbon steel press fittings',
  publishedAt: '2026-12-02T17:00:00.000Z',
  bodyBlocks: [
    {
      type: 'direct_answer',
      question: 'Can carbon steel press fittings be used for chilled water, heating and fire protection?',
      answer:
        'Yes, within what the maker lists. Viega lists Megapress for closed cooling and heating systems, compressed air and wet fire-extinguishing systems (DIN 14462), with an EPDM seal, heating up to 105 °C and PN 16 design. Megapress S, with an FKM seal, is listed from −5 °C to +140 °C. The system is for closed circuits; Viega excludes potable water and fuel gas. Fire protection acceptance still rests with the authority and the consultant.',
    },
    {
      type: 'key_takeaways',
      items: [
        'Closed chilled-water and heating circuits are the natural home of carbon steel press systems: Megapress (EPDM), Megapress S (FKM) and the galvanised Prestabo.',
        'Viega lists Megapress for wet fire-extinguishing systems to DIN 14462. Sprinkler use in a UAE building depends on the authority and the consultant, not on the fitting alone.',
        'Seal choice is temperature choice: EPDM to 105 °C, FKM to 140 °C. Never use FKM where the medium is potable water or gas.',
        'A BSRIA time-and-motion study that Viega cites put the same pipework at 6 h 38 min with Megapress against 29 h 59 min welded, with no open flame or hot-work permit.',
        'Smart Connect makes an unpressed joint leak on purpose, so a missed press fails the leakage test instead of reaching the ceiling void.',
      ],
    },
    {
      type: 'lead',
      html: 'Chilled-water risers, plantroom headers and sprinkler branches share one awkward trait: they run through finished or occupied space where welding means hot-work permits, fire watches and drained systems. Press fittings remove most of that. This guide follows <a href="/blog/press-vs-weld-thread-groove-steel-pipe">the comparison of press, weld, thread and groove</a> and goes deeper into the three services a UAE MEP contractor meets most: chilled water, heating hot water and wet fire protection. The system facts are Viega’s own, from its range pages.',
    },
    { type: 'section_head', number: '/01', title: 'Which Viega carbon steel system for which service.', anchor: 'systems' },
    {
      type: 'comparison_table',
      caption: 'Viega carbon steel press systems for closed circuits',
      columns: ['System', 'Fitting and seal', 'Pipe', 'Listed for', 'Stated limits'],
      rows: [
        { cells: ['Megapress', 'Steel 1.0308, zinc-nickel coated; EPDM', 'Steel pipe to EN 10255 / EN 10220', 'Closed cooling and heating, compressed air, wet fire-extinguishing (DIN 14462)', 'Heating up to 105 °C; PN 16 (PN 10 under the PED)'] },
        { cells: ['Megapress S', 'Same steel; FKM', 'Steel pipe to EN 10255 / EN 10220', 'As Megapress, plus district heat inside the building up to DN50', '−5 °C to +140 °C; PN 16 (PN 10 under the PED)'] },
        { cells: ['Prestabo', 'Steel 1.0308, galvanised; EPDM', 'Prestabo system pipe to DIN EN 10305-3', 'Closed cooling and heating, industrial circuits, solar', 'Heating up to 105 °C; PN 16 (PN 10 under the PED)'] },
        { cells: ['MegaPress (inch)', 'Carbon steel, zinc-nickel coated; EPDM', 'ASTM Schedule 5 to 40', 'Hydronic heating, cooling water, compressed air, fire sprinkler (per Viega approvals)', 'None printed on the range page'] },
        { cells: ['MegaPress 316 (inch)', '316 stainless; EPDM', 'Schedule 5 to 40 stainless (IPS)', 'Chilled water, compressed air, marine', 'None printed on the range page'] },
      ],
    },
    {
      type: 'paragraph',
      html: 'Metric Megapress comes in ⅜ to 2" plus DN32, DN40 and DN50, with sealing elements such as the <a href="/p/viega-megapress-sealing-element-4289">Model 4289</a> and flange transitions like the <a href="/p/viega-megapress-flange-transition-4259">Model 4259</a> for equipment connections. Megapress S runs to 4". Prestabo is the galvanised option in d12 to 108.0 mm, with <a href="/p/viega-prestabo-adapter-1111">adapters</a> and <a href="/p/viega-prestabo-flange-transition-1159">flange transitions</a>. Where the drawings are in inches and ASTM pipe, the inch family applies; <a href="/blog/metric-vs-inch-viega-press-systems">the metric and inch comparison</a> explains the split.',
    },
    { type: 'section_head', number: '/02', title: 'Chilled water and the condensation question.', anchor: 'chilled' },
    {
      type: 'paragraph',
      html: 'Chilled pipework sweats. Viega says the zinc-nickel coating protects the Megapress connectors against corrosion when condensation forms in cooling systems, and adds that the pipe itself should be protected with suitable corrosion prevention, following the pipe maker’s information. In practice that means a continuous vapour-barrier insulation, sealed at every press joint, and a clean, dry pipe surface at the joint before the system closes. Viega also says components should be protected against high concentrations of chloride from the medium and from external sources, a point that matters on a coastal plot. Where a cooling circuit is stainless, Megapress Stainless 316 in ½ to 4" takes stainless pipe to DIN EN 10216-5 and 10217-7 with an EPDM seal.',
    },
    { type: 'section_head', number: '/03', title: 'Heating hot water and the 105 °C ceiling.', anchor: 'heating' },
    {
      type: 'paragraph',
      html: 'EPDM-sealed Megapress and Prestabo are listed for heating up to 105 °C, and Viega cites VDI 2035 and DIN EN 12828 for the heating water and the installation. Above that, or where the circuit is district heat or process, Viega moves to FKM: Megapress S is listed from −5 °C to +140 °C. Viega also warns that the higher the temperature, the faster the sealing material ages, and that special conditions such as industrial heat recovery need the appliance maker’s specification compared with the press system’s. Heat recovery loops are therefore a design check, not an assumption.',
    },
    { type: 'section_head', number: '/04', title: 'Wet fire protection: what Viega lists and what it does not.', anchor: 'fire' },
    {
      type: 'paragraph',
      html: 'Viega lists Megapress and Megapress S for wet fire-extinguishing systems to DIN 14462, and the inch MegaPress for fire sprinkler “per Viega approvals”. For stainless sprinkler pipework, Sanpress Inox is listed for sprinkler systems to VdS CEA 4001 when installed with 1.4521 pipe, and its part tables mark the individual fittings that carry a VdS tick. Two cautions follow. First, “wet” means a water-filled system; Viega’s range page says nothing about dry or pre-action pipework, so that needs confirming for the project. Second, we do not describe any press system as approved by the UAE authority. The submittal goes to the consultant and the authority with the Viega documents, and we supply those. For the wider regulatory context, see <a href="/blog/fire-hose-requirements-uae-civil-defence">fire hose requirements in the UAE</a>.',
    },
    {
      type: 'callout',
      tone: 'warning',
      title: 'Check the VdS mark per part number.',
      body: 'In Viega’s Sanpress Inox tables only some part numbers carry the VdS tick. A sprinkler line built from unmarked fittings is not the system the approval describes, so mark the permitted part numbers on the submittal.',
    },
    { type: 'section_head', number: '/05', title: 'Installing, testing and the time saved.', anchor: 'install' },
    {
      type: 'paragraph',
      html: 'Cut the pipe square, deburr inside and outside, mark the insertion depth, check that the sealing element is present and clean, push the fitting to the stop and press. A BSRIA time-and-motion study that Viega cites compared the same pipework by four methods: grooving took 10 h 10 min, threading 16 h 37 min, welding 29 h 59 min and Megapress 6 h 38 min. Viega quotes this as a 78 % saving against welding. The study is Viega’s, so treat it as an indication for estimating rather than a site guarantee. The same sequence applies to pressure testing: Smart Connect lets an unpressed joint leak during the test, which Viega guarantees with water at 1–6.5 bar or with dry air or inert gas at 22 mbar–3 bar. The sequence is covered in <a href="/blog/smart-connect-press-fitting-pressure-test">Smart Connect and pressure testing</a>. Keep sealing elements clean and dry until fitting; <a href="/blog/storing-fittings-and-seals-on-site">storing fittings and seals on site</a> explains how.',
    },
    {
      type: 'product_embed',
      heading: 'Viega carbon steel press fittings',
      skus: ['IH-VGA-4215', 'IH-VGA-4259', 'IH-VGA-4386', 'IH-VGA-1111', 'IH-VGA-1159', 'IH-VGA-2311XL'],
    },
    { type: 'category_link', slug: 'carbon-steel-press-fittings', label: 'Carbon steel press fittings', blurb: 'Megapress, Megapress S, MegaPress, MegaPress FKM and Prestabo.' },
    { type: 'category_link', slug: 'press-tools-jaws-rings', label: 'Press tools, jaws and rings', blurb: 'The tool for each system and size.' },
    {
      type: 'faq_block',
      items: [
        { question: 'Can Megapress be used for sprinkler pipework in Dubai?', answer: 'Viega lists it for wet fire-extinguishing systems to DIN 14462. Whether a UAE project accepts it is decided with the consultant and the authority, and we supply the Viega certificates for that submission.' },
        { question: 'What temperature does the EPDM seal allow?', answer: 'Viega lists heating up to 105 °C for Megapress, Prestabo and Megapress Stainless 316, all with EPDM. Higher temperatures need the FKM Megapress S, listed from −5 °C to +140 °C.' },
        { question: 'Is Prestabo or Megapress better for chilled water?', answer: 'Prestabo is a galvanised system with its own system pipe, d12 to 108.0 mm. Megapress takes standard EN 10255 steel pipe. The choice follows the pipe the project specifies and the sizes needed.' },
        { question: 'Can the same fittings carry potable water?', answer: 'Not Prestabo or Megapress, which Viega excludes. Potable water belongs to systems built for it; see the potable water guide.' },
      ],
    },
    {
      type: 'related_articles',
      slugs: ['press-vs-weld-thread-groove-steel-pipe', 'metric-vs-inch-viega-press-systems', 'smart-connect-press-fitting-pressure-test', 'epdm-hnbr-fkm-press-fitting-seals', 'compressed-air-quality-iso-8573-1'],
    },
    {
      type: 'cta_block',
      heading: 'Pricing a chilled-water or sprinkler package?',
      body: 'Send the pipe sizes, service, pipe standard and quantities. We quote the matching Viega system from Dubai for UAE and GCC delivery and include the Viega certificates for your submittal.',
      quoteLabel: 'Ask for a quotation',
    },
  ],
}

export default ARTICLE
