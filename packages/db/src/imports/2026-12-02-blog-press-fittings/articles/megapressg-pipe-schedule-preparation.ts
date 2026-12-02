import type { BlogArticleSeed } from '../shared'

/**
 * Pipe for MegaPressG. Sources: Viega MegaPressG natural fuel gas engineering specification ES-MP 0223
 * (A53 / A106 Schedule 10-40 for fuel gas; A53, A106, A135, A795 Schedule 5-40 for non-gas; Schedule 80
 * limited by the Approved Applications guide; adopted code and local approvals), the Viega Middle East
 * technical presentation (pipe condition: black uncoated, galvanised, painted, rusty, stamped markings;
 * UAE pipe quality checks on wall thickness, ovality, surface quality, mechanical characteristics),
 * MegaPressG product instructions PI-MP 531441 (deburr, insertion depth) and the Viega MegaPressG
 * catalogue and brochure.
 */
const ARTICLE: BlogArticleSeed = {
  slug: 'megapressg-pipe-schedule-preparation',
  title: 'Which pipe works with MegaPressG: schedules, galvanised, painted and stamped pipe',
  excerpt:
    'Viega MegaPressG for gas is made for ASTM A53 or A106 carbon steel pipe, Schedule 10 to 40. This guide covers what that means in practice, how black, galvanised, painted, rusty and stamped pipe differ, and what to ask a pipe supplier before the fittings arrive.',
  categorySlug: 'building-services-press-fittings',
  authorSlug: 'ayush-bhatia',
  seoTitle: 'MegaPressG Pipe: Schedule and Condition',
  seoDescription:
    'Which carbon steel pipe suits Viega MegaPressG gas fittings: ASTM A53 and A106, Schedule 10 to 40, and how painted, rusty or stamped pipe is handled.',
  focusKeyword: 'megapressg pipe',
  publishedAt: '2026-12-02T10:00:00.000Z',
  bodyBlocks: [
    {
      type: 'direct_answer',
      question: 'What pipe do you use with MegaPressG for gas?',
      answer:
        'ASTM A53 or A106 carbon steel pipe in Schedule 10 to 40, per Viega\'s engineering specification for fuel gas. Black uncoated and galvanised pipe are fine. Painted or rusty pipe needs surface preparation before pressing, and pipe with stamped markings at the joint must not be used, because the imprints lead to leaks. The pipe must be free from dirt, smooth, firm, even and undamaged where the fitting seals.',
    },
    {
      type: 'key_takeaways',
      items: [
        'For fuel gas, Viega specifies ASTM A53 and A106 carbon steel, Schedule 10 to 40. The wider range of A135, A795 and Schedule 5 applies to non-gas use only.',
        'Schedule 80 pipe may be used, but operating pressure is then limited by Viega\'s Approved Applications guide. Do not assume a thicker wall gives a higher gas rating.',
        'Black and galvanised pipe are both usable. Industrial paint, hand paint and rust must be removed from the insertion area first.',
        'Stamped markings at the joint make the pipe unusable with MegaPressG, because the imprint can leak past the seal.',
        'Adopted code versions, standards compliance and local approvals must be considered when choosing the schedule and type for a project.',
      ],
    },
    {
      type: 'lead',
      html: 'A MegaPressG joint seals on the outside surface of the pipe, through an HNBR sealing element, and grips it with a stainless steel ring. So the pipe is a part of the joint, not just something the joint is fitted to. A pipe supplier who ships "black steel pipe" without saying which standard, which schedule and what the surface is like can ruin a gas run that was otherwise specified correctly. This article sets out what Viega requires, and what to put in the pipe order. For the system as a whole, see the <a href="/blog/lpg-gas-piping-press-fittings-uae">gas press fitting hub</a>.',
    },

    { type: 'section_head', number: '/01', title: 'Standard and schedule.', anchor: 'standard' },
    {
      type: 'paragraph',
      html: 'Viega\'s engineering specification ES-MP 0223 states that fuel gas applications shall conform to ASTM A53 and A106 Schedule 10 to 40 carbon steel pipe. It describes MegaPressG as a cold press mechanical joint system made for use with A53 and A106 pipe in natural gas applications. The pipe wall thickness shall conform to the standard referenced dimensions for Schedule 10 or Schedule 40.',
    },
    {
      type: 'comparison_table',
      caption: 'MegaPressG pipe by application, per Viega ES-MP 0223',
      columns: ['Application', 'Pipe standard', 'Schedule'],
      rows: [
        { cells: ['Fuel gas (natural gas, LPG)', 'ASTM A53 and A106 carbon steel', 'Schedule 10 to 40'], highlight: true },
        { cells: ['Non-fuel-gas applications', 'ASTM A53, A106, A135 and A795 carbon steel', 'Schedule 5 to 40'] },
        { cells: ['Schedule 80, any application', 'Carbon steel to the standards above', 'Operating pressure limited by Viega\'s Approved Applications guide'] },
      ],
    },
    {
      type: 'paragraph',
      html: 'A schedule number is a wall thickness class. For a given nominal pipe size, a higher schedule means a thicker wall and a smaller bore, so Schedule 10 and Schedule 40 pipe of the same size are not the same pipe. MegaPressG is designed around the standard dimensions of those two schedules, which is why the specification refers to Schedule 10 or Schedule 40 dimensions and not to generic steel pipe. A pipe supplier must therefore state the schedule on the order and on the mill certificate.',
    },
    {
      type: 'paragraph',
      html: 'Some Viega literature mentions Schedule 5 and higher pressures. Those entries are for non-gas applications such as compressed air and are not for gas. For gas on this system the numbers to use are Schedule 10 to 40 and 0 to 125 psi, and Viega adds that adopted code versions, standards compliance and local approvals should be considered when choosing the pipe.',
    },

    { type: 'section_head', number: '/02', title: 'The condition of the pipe.', anchor: 'condition' },
    {
      type: 'paragraph',
      html: 'Viega Middle East\'s MegaPressG presentation sorts site pipe into six conditions. It applies one test throughout: the prepared pipe must be free from dirt, smooth, firm, even and undamaged.',
    },
    {
      type: 'comparison_table',
      caption: 'Pipe condition and what to do, per the Viega Middle East presentation',
      columns: ['Pipe condition', 'Usable with MegaPressG?', 'Action'],
      rows: [
        { cells: ['Black, uncoated', 'Yes', 'Deburr and mark as normal'] },
        { cells: ['Galvanised', 'Yes', 'Deburr and mark as normal'] },
        { cells: ['Industrially painted', 'With preparation', 'Surface preparation before pressing'] },
        { cells: ['Painted by hand', 'With preparation', 'Surface preparation before pressing'] },
        { cells: ['Rusty', 'With preparation', 'Surface preparation before pressing'] },
        { cells: ['Stamped markings at the joint', 'No', 'Do not press on it; choose pipe without a stamp at the joint'], highlight: true },
      ],
    },
    {
      type: 'callout',
      tone: 'danger',
      title: 'Stamped pipe leaks.',
      body: 'Viega is explicit that pipe with stamped markings at the joint is not usable with MegaPressG, because the imprints lead to leaks. Check each cut length at the end zone, where the fitting will sit, before you mark the insertion depth.',
    },
    {
      type: 'paragraph',
      html: 'The insertion depth, from 27 mm on ½ inch to 80 mm on 4 inch, defines how much of the pipe end must be clean and smooth. Everything the fitting covers must be in good condition, not only the first few millimetres. Deburr inside and outside, as Viega\'s instructions require, and follow the cutting and marking steps in the <a href="/blog/megapressg-installation-guide">installation guide</a>.',
    },

    { type: 'section_head', number: '/03', title: 'What Viega says about UAE pipe.', anchor: 'uae-pipe' },
    {
      type: 'paragraph',
      html: 'Viega Middle East reports that it collected pipe samples from the UAE market and tested them for conformity to the product standards. It measured wall thickness and ovality, checked the surface quality and the mechanical characteristics, and then carried out the system test to ANSI LC 4 at IMQ using pipe bought in the UAE. The result is useful evidence that locally available pipe can meet the requirements. It does not replace checking the pipe on your own project. A mill certificate and a dimensional check on delivery do. The approval background is covered in <a href="/blog/ansi-lc4-csa-632-gas-press-fittings">ANSI LC 4 / CSA 6.32 explained</a>.',
    },

    { type: 'section_head', number: '/04', title: 'What to put in the pipe order.', anchor: 'order' },
    {
      type: 'prose',
      html: '<ul><li><strong>Standard:</strong> ASTM A53 or A106, stated on the order and shown on the mill certificate.</li><li><strong>Schedule:</strong> 10 to 40 for gas, matching the project specification.</li><li><strong>Finish:</strong> black or galvanised. State it, and ask for no paint on the pipe that will be pressed.</li><li><strong>Marking:</strong> ask the supplier to keep stamping away from the pipe ends, or deliver lengths that can be cut clear of it.</li><li><strong>Condition:</strong> clean, undamaged and rust-free. Storing pipe off the ground and out of the weather keeps it that way; Viega\'s specification says to protect stored product from moisture and dirt and elevate it above grade. See <a href="/blog/storing-fittings-and-seals-on-site">storing fittings and seals on site</a>.</li></ul>',
    },
    {
      type: 'paragraph',
      html: 'Welded and threaded alternatives set their own pipe requirements. The <a href="/blog/press-vs-weld-thread-groove-steel-pipe">comparison of press, weld, thread and groove</a> shows where they differ from pressing.',
    },
    {
      type: 'faq_block',
      heading: 'Common questions',
      items: [
        { question: 'Can I use galvanised pipe with MegaPressG for gas?', answer: 'Yes. Viega\'s Middle East presentation lists black uncoated and galvanised pipe as usable, subject to the usual requirement that the pipe is clean, smooth, firm, even and undamaged.' },
        { question: 'Is Schedule 80 pipe allowed?', answer: 'Viega\'s specification says Schedule 80 may be used, but operating pressures are limited to its Approved Applications guide. For fuel gas, the specified range is Schedule 10 to 40.' },
        { question: 'Can I press over painted pipe?', answer: 'Not without preparation. Industrially painted and hand-painted pipe both need the surface prepared. Rusty pipe needs the same.' },
        { question: 'Why can stamped pipe not be used?', answer: 'Viega states that stamped markings at the joint are not usable because the imprints lead to leaks. The seal needs a smooth, even surface.' },
      ],
    },
    {
      type: 'product_embed',
      heading: 'MegaPressG fittings for Schedule 10 to 40 pipe',
      skus: ['IH-VGA-6615', 'IH-VGA-6615-5', 'IH-VGA-6616', 'IH-VGA-6626', 'IH-VGA-6618', 'IH-VGA-6656'],
    },
    { type: 'category_link', slug: 'gas-press-fittings', label: 'Gas press fittings', blurb: 'MegaPressG fittings, ½ to 4 inch, for Sch 10 to 40 carbon steel pipe.' },
    {
      type: 'related_articles',
      slugs: ['lpg-gas-piping-press-fittings-uae', 'megapressg-installation-guide', 'ansi-lc4-csa-632-gas-press-fittings', 'press-vs-weld-thread-groove-steel-pipe'],
    },
    {
      type: 'cta_block',
      heading: 'Specifying pipe and fittings together?',
      body: 'Send the pipe standard, schedule and size list for the gas run. We quote the MegaPressG fittings and press tools from Dubai for UAE and GCC delivery and send the Viega certificates.',
      quoteLabel: 'Request a quote',
    },
  ],
}

export default ARTICLE
