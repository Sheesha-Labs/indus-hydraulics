import type { BlogArticleSeed } from '../shared'

/**
 * Hub article: gas press fittings for LPG and natural gas piping in UAE buildings. Figures from Viega
 * sources only: MegaPressG product instructions PI-MP 531441 (0-125 psi, installation), engineering
 * specification ES-MP 0223 (A53 / A106 Sch 10-40, A420 / B16.3, ANSI LC 4 / CSA 6.32, ASTM F3226, HNBR,
 * Smart Connect), CSA certificate of compliance 2492156 (issued 2026-04-20, class 3305, rated pressure
 * 125 psi), UL MH65252, IAPMO 5318, ICC-ES ESL-1443, the Viega Middle East Civil Defence presentation
 * (Feb 2025: ANSI LC 4 testing by IMQ with UAE pipe; BSRIA time-and-motion figures), the Viega Middle East
 * 2026 MegaPressG and Tools catalogue (36 models, 213 part numbers), and the Profipress G / Sanpress Inox G
 * range pages (HNBR, max 5 bar, DVGW approvals).
 */
const ARTICLE: BlogArticleSeed = {
  slug: 'lpg-gas-piping-press-fittings-uae',
  title: 'LPG and natural gas piping in UAE buildings: where press fittings fit',
  excerpt:
    'Press fittings now join carbon steel pipe for fuel gas without welding. What Viega MegaPressG is rated for, what its approvals say, what Viega states about UAE testing, and what an MEP contractor should check with the authority before ordering.',
  categorySlug: 'building-services-press-fittings',
  authorSlug: 'ayush-bhatia',
  seoTitle: 'LPG Press Fittings in UAE Buildings',
  seoDescription:
    'Where press fittings fit in LPG and natural gas piping in UAE buildings: Viega MegaPressG ratings, ANSI LC 4 / CSA 6.32, and what to confirm before ordering.',
  focusKeyword: 'lpg press fittings uae',
  publishedAt: '2026-12-02T08:00:00.000Z',
  bodyBlocks: [
    {
      type: 'direct_answer',
      question: 'Can press fittings be used for LPG and natural gas piping in UAE buildings?',
      answer:
        'Yes, where the authority and the consultant on the project accept the system. Viega MegaPressG joins ASTM A53 or A106 carbon steel pipe, Schedule 10 to 40, for fuel gas at 0 to 125 psi, with an HNBR seal. It meets ANSI LC 4 / CSA 6.32 under CSA certificate 2492156, and Viega Middle East had it tested to ANSI LC 4 by IMQ, a Civil-Defence-recognised laboratory, using pipe supplied in the UAE. The approval route for your building is confirmed with the authority and the consultant. We supply the certificates.',
    },
    {
      type: 'key_takeaways',
      items: [
        'MegaPressG is a cold-press system for gas on carbon steel pipe, ½ to 4 inch. Viega rates it for fuel gases at 0 to 125 psi, with an HNBR sealing element and a zinc-nickel coated carbon steel body.',
        'Its performance standard is ANSI LC 4 / CSA 6.32, certified under CSA certificate 2492156. The pipe is ASTM A53 or A106, Schedule 10 to 40.',
        'Viega states that the system was tested to ANSI LC 4 by IMQ using UAE-supplied pipe. That is test evidence, not a project approval. Confirm the route with the authority and the consultant.',
        'The metric gas systems, Profipress G (copper) and Sanpress Inox G (stainless), are limited to 5 bar. They suit a different pipe and a different specification.',
        'A pressed joint needs no open flame. Viega cites a BSRIA study that put the same pipework at 6 h 38 min pressed against 29 h 59 min welded.',
      ],
    },
    {
      type: 'lead',
      html: 'Gas piping inside a building has traditionally meant welded or threaded steel. Both depend on the skill of the person making each joint, and welding brings hot work into a building. A press fitting moves the joint into a machine. This article sets out where the Viega gas press systems fit on a UAE project, what their ratings and approvals actually say, and what to settle with the authority before anything is ordered.',
    },

    { type: 'section_head', number: '/01', title: 'What a gas press fitting is.', anchor: 'what-it-is' },
    {
      type: 'paragraph',
      html: 'A MegaPressG fitting is a carbon steel body with a zinc-nickel coating. Inside each press end sit three parts: an HNBR sealing element, a 420 stainless steel grip ring and a separator ring that protects the seal from the grip ring (304 stainless for ½ to 2 inch, graphite for 2½ to 4 inch). The pipe slides in to a stop and a battery press tool crimps the joint. Yellow marking identifies the HNBR gas fitting. See the full <a href="/c/gas-press-fittings">gas press fitting range</a> and, for the steps on site, the <a href="/blog/megapressg-installation-guide">MegaPressG installation guide</a>.',
    },
    {
      type: 'paragraph',
      html: 'Each press end carries Smart Connect technology. A joint that has not been pressed leaks on purpose when the line is tested, so a missed connection shows itself before gas goes in. Viega quotes detection with air from 2.2 kPa (0.022 bar) up to 300 kPa (3 bar). It is a safeguard for the installer, not a replacement for the pressure test the code requires; the <a href="/blog/smart-connect-press-fitting-pressure-test">Smart Connect pressure testing article</a> covers the two together.',
    },

    { type: 'section_head', number: '/02', title: 'What the approvals say.', anchor: 'approvals' },
    {
      type: 'paragraph',
      html: 'The performance benchmark for press-connect metallic fittings in fuel gas systems is ANSI LC 4 / CSA 6.32. Viega\'s fittings carry CSA certificate 2492156, class 3305, issued on 2026-04-20, with a rated pressure of 125 psi. Other listings Viega lists for the system are UL MH65252 (UL 180), IAPMO 5318 and ICC-ES ESL-1443. How to read these is covered in <a href="/blog/ansi-lc4-csa-632-gas-press-fittings">ANSI LC 4 / CSA 6.32 explained</a>.',
    },
    {
      type: 'paragraph',
      html: 'For the UAE, Viega Middle East presented the system to the General Headquarters of Civil Defence in February 2025. Its presentation says MegaPressG was tested to ANSI LC 4 by IMQ, a laboratory Civil Defence recognises, using pipe bought in the UAE, and that the pipe was first checked for wall thickness, ovality and surface quality. That is what Viega states. It is not a statement that any authority has approved the system for your building.',
    },
    {
      type: 'callout',
      tone: 'warning',
      title: 'Confirm the route before you order.',
      body: 'Gas installations are accepted by the authority having jurisdiction, working with the project consultant. Ask what they require for press-connect fittings, show them the CSA certificate and the test evidence, and get the answer in writing. We supply the Viega certificates with the quotation. For other Civil Defence requirements on site, see <a href="/blog/fire-hose-requirements-uae-civil-defence">fire hose requirements and Civil Defence</a>.',
    },

    { type: 'section_head', number: '/03', title: 'Which Viega gas system.', anchor: 'systems' },
    {
      type: 'paragraph',
      html: 'Viega makes two families of gas press system. The inch-sized MegaPressG is the one in Viega Middle East\'s 2026 UAE catalogue, which lists 36 models and 213 part numbers. The metric systems follow European practice. <a href="/blog/metric-vs-inch-viega-press-systems">Metric or inch</a> explains how to choose between families on a GCC job.',
    },
    {
      type: 'comparison_table',
      caption: 'Viega press systems for gas',
      columns: ['Feature', 'MegaPressG', 'Profipress G', 'Sanpress Inox G'],
      rows: [
        { cells: ['Pipe', 'Carbon steel, ASTM A53 / A106, Sch 10–40', 'Copper, DIN EN 1057 / DVGW GW 392', 'Stainless steel 1.4401 fittings'] },
        { cells: ['Sizes', '½ to 4 inch', 'd12 to d64.0', 'd15 to d108.0'] },
        { cells: ['Seal', 'HNBR, yellow', 'HNBR, yellow', 'HNBR'] },
        { cells: ['Gas limit', '0 to 125 psi', 'Max 5 bar', 'Max 5 bar'] },
        { cells: ['Standard / approval', 'ANSI LC 4 / CSA 6.32, ASTM F3226', 'DVGW DG 4550AU0070', 'DVGW DG-8531BR0333'] },
        { cells: ['Typical use', 'Distribution on steel pipe, natural gas, LPG, fuel oil', 'Gas and LPG in copper', 'Gas and LPG in stainless'] },
      ],
    },

    { type: 'section_head', number: '/04', title: 'Why press instead of weld or thread.', anchor: 'why-press' },
    {
      type: 'paragraph',
      html: 'Viega\'s case rests on a BSRIA time-and-motion study that Viega cites in its Middle East presentation. For the same pipework it records 29 h 59 min for welding, 16 h 37 min for threading, 10 h 10 min for grooving and 6 h 38 min for pressing with Megapress. Viega turns that into savings of 78 % against welding, 60 % against threading and 35 % against grooving. These are Viega\'s figures for its own Megapress system, not a measurement of your site.',
    },
    {
      type: 'paragraph',
      html: 'Viega also points to what a cold press removes: the open flame, the fire watch, the hot-work permit and the need to free the pipe of gas before working on it. In an occupied building or a plant room that is often the stronger argument than the hours. The wider comparison, including where welding or threading still win, is in <a href="/blog/press-vs-weld-thread-groove-steel-pipe">press, weld, thread or groove</a>.',
    },

    { type: 'section_head', number: '/05', title: 'What else the job needs.', anchor: 'system' },
    {
      type: 'prose',
      html: '<ul><li><strong>The right pipe.</strong> Fuel gas applications use ASTM A53 or A106, Schedule 10 to 40. Painted, rusty or stamped pipe needs attention: see <a href="/blog/megapressg-pipe-schedule-preparation">which pipe works with MegaPressG</a>.</li><li><strong>The right tools.</strong> ½ to 1 inch uses press jaws, 1¼ to 2 inch uses rings and a V2 actuator, and 2½ to 4 inch uses XL rings with the XL PressBooster or a Z3 actuator. The <a href="/blog/viega-press-tools-jaws-rings-guide">press tools guide</a> and the <a href="/c/press-tools-jaws-rings">tools range</a> cover the options.</li><li><strong>The right seal.</strong> HNBR is Viega\'s seal for gas, LPG, heating oil and diesel. EPDM is not for gas or fuel, and Viega says never to use FKM in a gas installation. See <a href="/blog/epdm-hnbr-fkm-press-fitting-seals">choosing the press-fitting seal</a>.</li><li><strong>Valves and the rest.</strong> Viega\'s engineering specification calls for gas valves to LC 4 and ASME B16.33, and for shut-off valves and regulators that are FM and UL listed.</li><li><strong>Storage on site.</strong> Keep fittings and seals clean and dry; see <a href="/blog/storing-fittings-and-seals-on-site">storing fittings and seals on site</a>.</li></ul>',
    },
    {
      type: 'paragraph',
      html: 'LPG transfer hoses and their couplings are a separate subject, covered in <a href="/blog/lpg-dry-gas-couplings-and-acme">LPG dry gas couplings and ACME</a>. The Viega range here is for fixed piping in the building. For the rest of the range, see the <a href="/brands/viega">Viega brand page</a>.',
    },

    { type: 'section_head', number: '/06', title: 'What to send for a quote.', anchor: 'quote' },
    {
      type: 'prose',
      html: '<ul><li>The gas: natural gas or LPG, and the working pressure at each section.</li><li>A bill of quantities by fitting type and size, ½ to 4 inch.</li><li>The pipe: ASTM grade and schedule, and whether it is black, galvanised or painted.</li><li>Press tools already on site, so we can quote only the jaws and rings you lack.</li><li>The approval route the consultant has asked for, so we send the matching Viega certificates.</li></ul>',
    },
    {
      type: 'faq_block',
      heading: 'Common questions',
      items: [
        { question: 'Is MegaPressG Civil Defence approved?', answer: 'We do not make that claim. Viega states that MegaPressG meets ANSI LC 4 / CSA 6.32 (CSA certificate 2492156) and that Viega Middle East had it tested to ANSI LC 4 by IMQ, a Civil-Defence-recognised laboratory, using UAE-supplied pipe. Acceptance on a project is confirmed with the authority and the consultant.' },
        { question: 'What pressure is MegaPressG rated for in gas service?', answer: 'Viega rates the fittings for fuel gases at 0 to 125 psi. The CSA certificate states the same rated pressure.' },
        { question: 'Can I use MegaPressG for potable water?', answer: 'No. Viega states that MegaPressG is not approved for potable water. Its HNBR seal and carbon steel body are for fuel gas, fuel oil, compressed air and similar uses.' },
        { question: 'Does a press joint still need a pressure test?', answer: 'Yes. Smart Connect makes an unpressed joint leak so it is found, but the system must still be tested, inspected and purged to the local code, or in its absence to the codes Viega lists, such as NFPA 54.' },
      ],
    },
    {
      type: 'product_embed',
      heading: 'MegaPressG fittings and tools',
      skus: ['IH-VGA-6615', 'IH-VGA-6616', 'IH-VGA-6618', 'IH-VGA-6675', 'IH-VGA-2880-71', 'IH-VGA-4896-2XL', 'IH-VGA-2295-3'],
    },
    { type: 'category_link', slug: 'gas-press-fittings', label: 'Gas press fittings', blurb: 'MegaPressG, Profipress G, Sanpress Inox G and gas valves.' },
    { type: 'category_link', slug: 'press-tools-jaws-rings', label: 'Press tools, jaws and rings', blurb: 'Press jaws, rings, actuators and Pressgun battery tools.' },
    {
      type: 'related_articles',
      slugs: ['megapressg-installation-guide', 'megapressg-pipe-schedule-preparation', 'ansi-lc4-csa-632-gas-press-fittings', 'smart-connect-press-fitting-pressure-test', 'metric-vs-inch-viega-press-systems', 'press-vs-weld-thread-groove-steel-pipe'],
    },
    {
      type: 'cta_block',
      heading: 'Piping a building for gas?',
      body: 'Send the gas, the pressure, the pipe size list and the approval route your consultant has asked for. We quote from Dubai for UAE and GCC delivery and send the Viega certificates with the quotation.',
      quoteLabel: 'Request a quote',
    },
  ],
}

export default ARTICLE
