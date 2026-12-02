import type { BlogArticleSeed } from '../shared'

/**
 * Press, weld, thread or groove: joining steel pipe on a GCC site. Sources (Viega): Viega Middle East
 * presentation of Feb 2025 quoting a BSRIA time-and-motion study (grooving 10 h 10 min, threading
 * 16 h 37 min, welding 29 h 59 min, Megapress 6 h 38 min; 78 %, 60 % and 35 % time savings; no open
 * flame, fire watch, hot-work permit or gas freeing); Viega MegaPress US brochure ("connections in
 * 16 seconds or less"; MegaPressG fuel gas 0 to 125 psi, Schedule 10 to 40 ASTM A53 / A106 pipe);
 * MegaPressG product instructions PI-MP 531441 and the Viega ME deck (pipe preparation: stamped
 * markings, painted and rusty pipe); Viega range pages (Megapress: black, galvanised, industrially
 * painted and powder-coated thick-walled steel pipe, sizes and PN 16 / 105 °C heating limits).
 */
const ARTICLE: BlogArticleSeed = {
  slug: 'press-vs-weld-thread-groove-steel-pipe',
  title: 'Press, weld, thread or groove: joining steel pipe on a GCC site',
  excerpt:
    'Four ways to join steel pipe in a building, compared on time, hot work, pipe preparation and where each still earns its place. With the BSRIA time-and-motion figures Viega cites, and what a press joint needs from the pipe and the crew.',
  categorySlug: 'building-services-press-fittings',
  authorSlug: 'ayush-bhatia',
  seoTitle: 'Press vs Weld, Thread or Groove Steel Pipe',
  seoDescription:
    'Press fittings against welding, threading and grooving on steel pipe: time on site, hot work, pipe preparation and limits, with the BSRIA figures Viega cites.',
  focusKeyword: 'press fittings vs welding',
  publishedAt: '2026-12-02T12:00:00.000Z',
  bodyBlocks: [
    {
      type: 'direct_answer',
      question: 'Is pressing quicker and safer than welding, threading or grooving steel pipe?',
      answer:
        'Pressing is a cold joint: no flame, no hot-work permit, no fire watch. A BSRIA time-and-motion study that Viega cites put the same pipework at 6 h 38 min pressed, 10 h 10 min grooved, 16 h 37 min threaded and 29 h 59 min welded. Welding, threading and grooving still suit work above the press range and where a specification requires them, but for building services pipework up to 4 inch pressing is usually quicker and easier to get through a safety review.',
    },
    {
      type: 'key_takeaways',
      items: [
        'Pressing is a cold joint: no welding, no open flame, no fire watch, no hot-work permit and no gas freeing — Viega’s own list of what it removes from site.',
        'The BSRIA time-and-motion study that Viega cites measured the same pipework at 29 h 59 min welded, 16 h 37 min threaded, 10 h 10 min grooved and 6 h 38 min with Megapress.',
        'Viega expresses that as a 78 % time saving against welding, 60 % against threading and 35 % against grooving. Treat the figures as Viega’s, for one study, not as a promise for your job.',
        'A press joint is only as good as the pipe end: square cut, deburred, marked for insertion depth, clean, and free of stamped markings at the joint.',
        'Press has a size ceiling and a rating. Check the system’s sizes, temperature and pressure against the service before you drop welding from the specification.',
      ],
    },
    {
      type: 'lead',
      html: 'Steel pipe on a GCC building site is joined in four ways: welded, threaded, grooved or pressed. All four are sound when done properly. The difference is what each asks of the site — permits, power, skilled labour, time, and a clear work area — and that is where the programme and the safety plan are won or lost. This article compares them on the points an MEP estimator or site engineer actually has to decide.',
    },

    { type: 'section_head', number: '/01', title: 'How each joint is made.', anchor: 'methods' },
    {
      type: 'prose',
      html: '<ul><li><strong>Welding.</strong> Pipe ends are prepared, aligned and fused by a qualified welder. The joint becomes part of the pipe. It needs a hot-work permit, a fire watch, and, if the line has carried gas or oil, freeing and purging first.</li><li><strong>Threading.</strong> A thread is cut on the pipe end and the fitting is screwed on with sealant. It needs a threading machine, cutting oil and a heavy-wall pipe, because the thread removes steel.</li><li><strong>Grooving.</strong> A groove is cut or rolled near the pipe end, and a housing with a gasket clamps into it. It needs a grooving tool and matching couplings, and the pipe end must be in good condition for the gasket to seal.</li><li><strong>Pressing.</strong> The pipe is cut square, deburred and marked for insertion depth. The fitting, already carrying its sealing element and grip ring, is slid on to the stop and pressed with a battery tool. Nothing is heated, cut into the wall or threaded.</li></ul>',
    },

    { type: 'section_head', number: '/02', title: 'The BSRIA time-and-motion figures.', anchor: 'bsria' },
    {
      type: 'paragraph',
      html: 'Viega’s Middle East presentation quotes a BSRIA time-and-motion study that compared traditional pipework methods with Viega Megapress on the same pipework. BSRIA is a non-profit association serving construction and building-services stakeholders. The figures Viega quotes:',
    },
    {
      type: 'comparison_table',
      caption: 'Same pipework, four joining methods — BSRIA time-and-motion study as cited by Viega',
      columns: ['Method', 'Time for the same pipework', 'Press saves (Viega’s figure)'],
      rows: [
        { cells: ['Welding', '29 h 59 min', '78 %'] },
        { cells: ['Threading', '16 h 37 min', '60 %'] },
        { cells: ['Grooving', '10 h 10 min', '35 %'] },
        { cells: ['Megapress (pressed)', '6 h 38 min', '—'] },
      ],
    },
    {
      type: 'paragraph',
      html: 'Read these as what they are: one study, quoted by the manufacturer, on one set of pipework with Megapress. Your job will differ with pipe size, crew skill and access. The direction is still useful. Welding costs the most time, and part of that time is not welding at all — it is the permit, the fire watch, the screens and the clean-up that go with it. Viega’s US brochure for MegaPressG makes a separate claim of connections in 16 seconds or less once the pipe is prepared.',
    },

    { type: 'section_head', number: '/03', title: 'What the site no longer needs.', anchor: 'site' },
    {
      type: 'paragraph',
      html: 'Viega lists what pressing removes: no open flame, no fire watch, no hot-work permit and no gas freeing. On a live building that matters more than the minutes. In a plant room, a ceiling void or an occupied riser, hot work brings a permit, a trained fire watcher and often a shutdown of detection in the area. Pressing keeps the pipefitter’s work out of that category. It is also the reason press systems suit refurbishment, where an existing line has to be cut into without emptying and purging a whole branch first.',
    },
    {
      type: 'callout',
      tone: 'note',
      title: 'Hot work is a site rule, not only a joint choice.',
      body: 'Removing welding from the joint does not remove the permit system from the project. Cutting, grinding and any remaining welded work still follow the site’s rules. What changes is how much of the pipework falls under them.',
    },

    { type: 'section_head', number: '/04', title: 'Where press needs care.', anchor: 'limits' },
    {
      type: 'paragraph',
      html: 'Pressing is not forgiving of a poorly prepared pipe end. The steps in Viega’s MegaPressG instructions apply to the carbon steel systems generally: cut square, deburr inside and outside, mark the insertion depth, check that the sealing element, separator ring and grip ring are present, clean and undamaged, keep oils and lubricants away, slide the fitting on to the stop, then press. Pipe condition matters too. Viega’s guidance for MegaPressG is that black uncoated and galvanised pipe are acceptable, industrially painted, hand-painted or rusty pipe needs surface preparation at the joint, and pipe with stamped markings where the joint falls must not be used, because the imprint leads to leaks.',
    },
    {
      type: 'paragraph',
      html: 'Then there is the envelope. The Megapress range is designed for heating up to 105 °C at PN 16, and a different seal is needed above that — see <a href="/blog/epdm-hnbr-fkm-press-fitting-seals">choosing the press-fitting seal for the medium</a>. Fuel gas is a separate system altogether: MegaPressG is rated by Viega for fuel gas at 0 to 125 psi on ASTM A53 or A106 pipe, Schedule 10 to 40. And the largest size in these carbon steel systems is 4 inch. Above it, welding or grooving remains the practical choice. For the gas side of the story, including the approval route, see <a href="/blog/lpg-gas-piping-press-fittings-uae">LPG and natural gas piping in UAE buildings</a>.',
    },

    { type: 'section_head', number: '/05', title: 'Which method for which job.', anchor: 'choose' },
    {
      type: 'prose',
      html: '<ul><li><strong>Press</strong> for building services pipework up to 4 inch where the pipe suits the system: heating, chilled water, compressed air, and fuel gas with the gas-rated range. Best where hot work is restricted, access is tight or the programme is short. The <a href="/c/carbon-steel-press-fittings">carbon steel press fittings</a> and <a href="/c/gas-press-fittings">gas press fittings</a> shelves list the systems.</li><li><strong>Weld</strong> above the press range, on high-duty process lines, or where the specification or the authority requires a welded joint.</li><li><strong>Thread</strong> for small-bore connections to equipment and instruments, where a threaded end is the connection the equipment already has. Viega’s own <a href="/p/viega-megapressg-90-elbow-gas-press-fitting">MegaPressG fittings</a> are available with a thread end for exactly that reason.</li><li><strong>Groove</strong> where couplings are specified for vibration or for repeated dismantling, and where a grooved housing is the standard detail on the project.</li></ul>',
    },
    {
      type: 'paragraph',
      html: 'Mixed jobs are normal. A riser may be welded or grooved at large bore and pressed at the branches, with threaded transitions at the valves and equipment. What helps is a drawing or a spool schedule that says which joint goes where, and a tool plan that matches the sizes. Our guide to <a href="/blog/viega-press-tools-jaws-rings-guide">Viega press tools, jaws and rings</a> covers that last part, and <a href="/brands/viega">Viega at Indus Hydraulics</a> lists every system.',
    },

    {
      type: 'faq_block',
      heading: 'Common questions',
      items: [
        { question: 'Is a pressed joint as strong as a welded one?', answer: 'They are different joints. A weld fuses the pipe; a press joint is a mechanical connection with a grip ring and a sealing element, rated by the maker for a stated pressure and temperature. Judge a press system by its published ratings and approvals for the service, not by comparing it with a weld.' },
        { question: 'Does pressing remove the need for a hot-work permit?', answer: 'Viega lists no hot-work permit, no fire watch and no open flame as things a press joint removes. Any other hot work on the project still follows the site’s own permit rules.' },
        { question: 'Can I press painted or galvanised pipe?', answer: 'For MegaPressG, Viega allows black uncoated and galvanised pipe. Industrially painted, hand-painted or rusty pipe needs surface preparation at the joint, and pipe with stamped markings at the joint must not be used.' },
        { question: 'Are the BSRIA time savings guaranteed on my project?', answer: 'No. They come from one BSRIA time-and-motion study that Viega cites, on one set of pipework. Use them to compare methods, not to promise a programme.' },
      ],
    },
    {
      type: 'product_embed',
      heading: 'Viega fittings, valves and tools for pressed steel pipe',
      skus: ['IH-VGA-6616', 'IH-VGA-6626', 'IH-VGA-6615', 'IH-VGA-4216', 'IH-VGA-4275-8', 'IH-VGA-2880-71'],
    },
    { type: 'category_link', slug: 'carbon-steel-press-fittings', label: 'Carbon steel press fittings', blurb: 'Megapress, Megapress S, Prestabo and MegaPress for steel pipe: heating, chilled water, compressed air and fire protection.' },
    { type: 'category_link', slug: 'gas-press-fittings', label: 'Gas press fittings', blurb: 'MegaPressG for fuel gas on carbon steel, with Profipress G and Sanpress Inox G for metric gas systems.' },
    {
      type: 'related_articles',
      slugs: ['lpg-gas-piping-press-fittings-uae', 'megapressg-installation-guide', 'viega-press-tools-jaws-rings-guide', 'smart-connect-press-fitting-pressure-test', 'press-fittings-chilled-water-fire-protection'],
    },
    {
      type: 'cta_block',
      heading: 'Pricing a pipework package?',
      body: 'Send the pipe sizes, the service and your bill of quantities. We quote the Viega fittings, valves and tools from Dubai for UAE and GCC delivery, and send the Viega certificates and data sheets your submittal needs.',
      quoteLabel: 'Request a quote',
    },
  ],
}

export default ARTICLE
