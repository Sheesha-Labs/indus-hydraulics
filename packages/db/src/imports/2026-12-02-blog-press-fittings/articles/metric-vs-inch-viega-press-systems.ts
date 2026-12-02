import type { BlogArticleSeed } from '../shared'

/**
 * Metric (Megapress, Profipress G, Sanpress Inox G) against inch (MegaPress, MegaPressG) Viega press systems.
 * Sources: Viega international range pages (viega.com, fetched 2026-12-02) and Viega US Catalog 2026 system
 * introductions as summarised in _scripts/w2_ranges.py; Viega product instructions PI-MP 531441 and engineering
 * specification ES-MP 0223 (MegaPressG); CSA certificate 2492156; Viega Middle East 2026 UAE catalogue and
 * Civil Defence presentation (Feb 2025) for the UAE gas wording. Where Viega prints no pressure or temperature on
 * a US range page, none is quoted here.
 */
const ARTICLE: BlogArticleSeed = {
  slug: 'metric-vs-inch-viega-press-systems',
  title: 'Megapress or MegaPress? Metric and inch Viega press systems on GCC projects',
  excerpt:
    'Viega sells two families of press fittings under near-identical names: metric systems built to EN and DVGW rules, and inch systems built to ASTM and ANSI. This guide shows how Megapress differs from MegaPress, and Profipress G from MegaPressG, so the right one reaches the site.',
  categorySlug: 'building-services-press-fittings',
  authorSlug: 'ayush-bhatia',
  seoTitle: 'Megapress vs MegaPressG: Metric vs Inch',
  seoDescription:
    'Megapress and MegaPress, Profipress G and MegaPressG: how Viega’s metric (EN, DVGW) and inch (ASTM, ANSI) press systems differ on pipe, gas limits and tools.',
  focusKeyword: 'megapress vs megapressg',
  publishedAt: '2026-12-02T16:00:00.000Z',
  bodyBlocks: [
    {
      type: 'direct_answer',
      question: 'What is the difference between Megapress and MegaPress?',
      answer:
        'They belong to different Viega families. Megapress (lower-case p) is the international, metric-standard system for EN 10255 and EN 10220 steel pipe, with an EPDM seal, heating to 105 °C and a stated exclusion of fuel gas. MegaPress is the North American system for ASTM Schedule 5 to 40 carbon steel pipe. Only MegaPressG, the inch gas version, is Viega’s carbon steel press system for fuel gas, at 0 to 125 psi.',
    },
    {
      type: 'key_takeaways',
      items: [
        'Viega runs two product families: metric (EN, DVGW; sizes in mm or inch) and North American (ASTM, ANSI; inch, five-digit part numbers). Names differ by one capital letter.',
        'Pipe decides the family. Megapress takes EN 10255 / EN 10220 steel pipe; MegaPress and MegaPressG take ASTM Schedule pipe.',
        'For gas the families diverge: Profipress G and Sanpress Inox G are copper and stainless systems with a maximum of 5 bar; MegaPressG is carbon steel for 0 to 125 psi.',
        'Viega prints no pressure or temperature figure on its US range pages for MegaPress, so those limits must come from the tech data sheet for the project.',
        'Never mix families in one joint: seals, pipe, rings and approvals are per system.',
      ],
    },
    {
      type: 'lead',
      html: 'GCC projects pull specifications from three directions: European consultants write EN and DVGW, American contractors write ASTM and ANSI, and the Dubai authority reads whatever the gas installer submits. Viega serves all three, and a bill of quantities that says only “Viega press fittings, carbon steel” can be priced two ways. This article lays the two families side by side. For the gas application itself, start with <a href="/blog/lpg-gas-piping-press-fittings-uae">LPG and natural gas piping in UAE buildings</a>.',
    },
    { type: 'section_head', number: '/01', title: 'Two families, one press idea.', anchor: 'two-families' },
    {
      type: 'paragraph',
      html: 'Both families join pipe with a sealing element in the fitting and a press tool, and both use the Smart Connect feature, which Viega calls SC-Contur on the metric side: an unpressed joint leaks on purpose during the leakage test, so a missed press shows up before the system is in service. The difference lies in what surrounds the fitting. The metric family follows EN pipe standards and DVGW approvals and gives sizes as d (pipe outside diameter in mm), with inch sizes for Megapress. The North American family follows ASTM pipe and ANSI or UL listings and gives sizes in inches. Viega Middle East’s 2026 UAE catalogue lists only MegaPressG and its press tools; our <a href="/brands/viega">Viega range</a> carries both families.',
    },
    { type: 'section_head', number: '/02', title: 'Carbon steel: Megapress against MegaPress.', anchor: 'carbon-steel' },
    {
      type: 'comparison_table',
      caption: 'Viega carbon steel press systems, as Viega states them',
      columns: ['Item', 'Megapress (metric)', 'Megapress S (metric)', 'MegaPress (inch)', 'MegaPress FKM (inch)'],
      rows: [
        { cells: ['Seal', 'EPDM, black', 'FKM, matt black', 'EPDM', 'FKM'] },
        { cells: ['Pipe', 'Steel pipe to EN 10255 and EN 10220', 'Steel pipe to EN 10255 and EN 10220', 'ASTM Schedule 5 to 40 carbon steel', 'ASTM Schedule 5 to 40 carbon steel'] },
        { cells: ['Sizes', '⅜–2" plus DN32, DN40, DN50', '⅜–4"', '½–2" (XL 2½–4" per model)', '½–4"'] },
        { cells: ['Limits stated', 'Heating to 105 °C; PN 16 (PN 10 under the PED)', '−5 °C to +140 °C; PN 16 (PN 10 under the PED)', 'None on the range page', 'None on the range page'] },
        { cells: ['Not for', 'Fuel gas, potable water, open systems*', 'Fuel gas, potable water, open systems', 'Potable water, fuel gas, fuel oil', 'Potable water'] },
        { cells: ['Fire protection', 'Wet systems (DIN 14462)', 'Wet systems (DIN 14462)', 'Fire sprinkler (per Viega approvals)', 'Not listed'] },
      ],
    },
    {
      type: 'paragraph',
      html: '*Viega makes an exception for Models 4211.4, 4212.4 and 4213.2 of the metric Megapress, which are approved for potable water. Sealing elements are sold separately: see the <a href="/p/viega-megapress-sealing-element-4289">Megapress sealing element, Model 4289</a>. The inch family is covered by <a href="/p/viega-megapress-coupling-4815">MegaPress couplings</a>, with <a href="/p/viega-megapress-fkm-adapter-4811xl">FKM adapters</a> where the higher-temperature seal is needed.',
    },
    {
      type: 'callout',
      tone: 'warning',
      title: 'The seal letter is part of the part number.',
      body: 'EPDM suits water, heating, cooling and compressed air. FKM suits higher temperatures and chemicals, but Viega says never to use it in potable water or gas. HNBR, the yellow seal, is the gas and fuel seal. Check the seal on every fitting delivered, not only the system name.',
    },
    { type: 'section_head', number: '/03', title: 'Gas: Profipress G and Sanpress Inox G against MegaPressG.', anchor: 'gas' },
    {
      type: 'comparison_table',
      caption: 'Viega gas press systems compared',
      columns: ['Item', 'Profipress G', 'Sanpress Inox G', 'MegaPressG'],
      rows: [
        { cells: ['Family', 'Metric', 'Metric', 'Inch'] },
        { cells: ['Fitting material', 'Copper, gunmetal or silicon bronze', 'Stainless steel 1.4401', 'Carbon steel, zinc-nickel coated'] },
        { cells: ['Pipe', 'Copper to DIN EN 1057, DVGW GW 392', 'Stainless 1.4401 to DIN EN 10088, DVGW GW 541', 'ASTM A53 / A106, Schedule 10 to 40'] },
        { cells: ['Sizes', 'd12–64.0 mm', 'd15–108.0 mm', '½–4"'] },
        { cells: ['Seal', 'HNBR, yellow', 'HNBR, yellow', 'HNBR, yellow dot'] },
        { cells: ['Gas limits', 'Gas and LPG −20 °C to +70 °C, max. 5 bar', 'Same as Profipress G', '0 to 125 psi (UL 180: 861 kPa); −40 °F to 180 °F'] },
        { cells: ['Approval basis', 'DVGW DG 4550AU0070; DVGW-TRGI 2018', 'DVGW DG-8531BR0333; DVGW-TRGI 2018', 'ANSI LC 4 / CSA 6.32; CSA certificate 2492156'] },
      ],
    },
    {
      type: 'paragraph',
      html: 'The practical consequence is that a steel gas riser and a copper or stainless one are not interchangeable choices; they follow the gas standard the project names. A specification written to ANSI LC 4 and CSA 6.32 points to MegaPressG. One written to DVGW-TRGI points to the metric gas systems. Viega also lists <a href="/p/viega-megapressg-coupling-with-stop-gas">MegaPressG fittings</a> in the range. On UAE approval, Viega states that Viega Middle East had MegaPressG tested to ANSI LC 4 by IMQ, a Civil-Defence-recognised laboratory, using UAE-supplied pipe. The project still confirms the approval route with the authority and its consultant, and we supply the certificates for that conversation. For the standard itself, see <a href="/blog/ansi-lc4-csa-632-gas-press-fittings">ANSI LC 4 and CSA 6.32 explained</a>.',
    },
    { type: 'section_head', number: '/04', title: 'Pipe, tools and what does not cross over.', anchor: 'pipe-and-tools' },
    {
      type: 'prose',
      html: '<ul><li><strong>Pipe.</strong> Metric Megapress is built for EN 10255 steel pipe. MegaPress and MegaPressG are built for ASTM Schedule pipe; MegaPressG for fuel gas takes A53 or A106 in Schedule 10 to 40. Pipe wall and outside diameter differ between the two worlds, so confirm which pipe the supplier has actually delivered. <a href="/blog/megapressg-pipe-schedule-preparation">Pipe preparation for MegaPressG</a> covers painted, galvanised and stamped pipe.</li><li><strong>Tools.</strong> Press jaws, rings and actuators are chosen by system and size, not by name. For MegaPressG, ½ to 1" uses press jaws, 1¼ to 2" uses rings with the V2 actuator, and 2½ to 4" uses XL rings with the XL PressBooster or Z3 actuator. See the <a href="/blog/viega-press-tools-jaws-rings-guide">press tools guide</a>.</li><li><strong>Seals.</strong> Each system carries its own sealing element. Do not swap an EPDM element into a gas fitting or the reverse.</li><li><strong>Documents.</strong> A DVGW certificate does not cover an inch system, and a CSA certificate does not cover a metric one. Ask for the document that matches the system on the drawing.</li></ul>',
    },
    { type: 'section_head', number: '/05', title: 'What to send for a quote.', anchor: 'quote' },
    {
      type: 'paragraph',
      html: 'Give us the governing standard (EN or DVGW against ASTM or ANSI), the medium, the pipe material and schedule or wall, and the sizes with quantities. If a consultant has written “Megapress” without saying which, tell us the pipe standard on the drawings and we confirm the family before pricing. As an authorised Viega distributor we quote from Dubai for UAE and GCC delivery and send the Viega certificates with the offer.',
    },
    {
      type: 'product_embed',
      heading: 'Viega metric and inch press fittings',
      skus: ['IH-VGA-4215', 'IH-VGA-4815', 'IH-VGA-4811XL', 'IH-VGA-6615', 'IH-VGA-6616'],
    },
    { type: 'category_link', slug: 'carbon-steel-press-fittings', label: 'Carbon steel press fittings', blurb: 'Megapress, Megapress S, MegaPress, MegaPress FKM and Prestabo.' },
    { type: 'category_link', slug: 'gas-press-fittings', label: 'Gas press fittings', blurb: 'MegaPressG, Profipress G, Sanpress Inox G and gas valves.' },
    {
      type: 'faq_block',
      items: [
        { question: 'Can I use MegaPress on potable water?', answer: 'Viega lists MegaPress and MegaPress FKM as not for potable water. The 316 stainless MegaPress, with an EPDM seal, carries an NSF-61 potable water rating on its range page.' },
        { question: 'What is the pressure limit for MegaPressG?', answer: 'Viega gives 0 to 125 psi for fuel gases in its product instructions. The brochure’s other figures belong to non-gas service and are not used for gas.' },
        { question: 'Is Profipress G a substitute for MegaPressG?', answer: 'Not by default. It is a copper system for pipe to DIN EN 1057 with a maximum of 5 bar, built around DVGW approvals. Which gas system a project can use depends on the standard in its specification.' },
        { question: 'Do both families use the same press jaws?', answer: 'Do not assume so. Jaws and rings are specified per system and size on the Viega tool pages, so give us the system and sizes and we match the tool.' },
      ],
    },
    {
      type: 'related_articles',
      slugs: ['lpg-gas-piping-press-fittings-uae', 'ansi-lc4-csa-632-gas-press-fittings', 'epdm-hnbr-fkm-press-fitting-seals', 'viega-press-tools-jaws-rings-guide'],
    },
    {
      type: 'cta_block',
      heading: 'Not sure which Viega family your drawings mean?',
      body: 'Send the pipe standard, medium and size list. We confirm the system, quote from Dubai for UAE and GCC delivery and include the Viega certificates.',
      quoteLabel: 'Ask for a quotation',
    },
  ],
}

export default ARTICLE
