import type { BlogArticleSeed } from '../shared'

/**
 * Smart Connect (SC-Contur) and pressure testing a press system. Sources (Viega): MegaPressG product
 * instructions PI-MP 531441, section 4.8 Pressure Testing (water 15 to 85 psi / 1 to 6 bar; air ½ psi to 45 psi /
 * 22 mbar to 3 bar; air testing of gas systems at a minimum of ½ psi; testing per local codes or, absent those,
 * NFPA 54 or NFPA 58; Smart Connect testing is not a replacement for code testing; approved leak-detect
 * solution with compressed air; if an unpressed connector is found, check full insertion before pressing);
 * Viega Middle East MegaPressG deck of Feb 2025 (Smart Connect shows an unpressed joint with air at 2.2 kPa
 * (0.022 bar) to 300 kPa (3 bar)); Viega international range pages (water 1 to 6.5 bar, dry air or inert gas
 * 22 mbar to 3 bar); MegaPressG fuel gas rating 0 to 125 psi (PI-MP 531441); metric gas systems max. 5 bar
 * (Profipress G, Sanpress Inox G); Viega listing for Prestabo Model 2259.1 plastic cap (not suitable for
 * leakage and pressure test); MegaPressG listing text (Smart Connect press ends leak on purpose until pressed).
 */
const ARTICLE: BlogArticleSeed = {
  slug: 'smart-connect-press-fitting-pressure-test',
  title: 'Smart Connect and pressure testing a press system: what the test finds and what it does not',
  excerpt:
    'Viega Smart Connect makes an unpressed press joint leak on purpose during the leakage test. The pressure ranges Viega gives for water and for air, how that fits with the code test the project still has to pass, and a practical sequence for finding and fixing a missed joint.',
  categorySlug: 'building-services-press-fittings',
  authorSlug: 'ayush-bhatia',
  seoTitle: 'Smart Connect: Press Fitting Pressure Test',
  seoDescription:
    'How Viega Smart Connect reveals an unpressed joint during a leak test, the water and air pressure ranges Viega gives, and why the code test still applies.',
  focusKeyword: 'press fitting pressure test',
  publishedAt: '2026-12-02T14:00:00.000Z',
  bodyBlocks: [
    {
      type: 'direct_answer',
      question: 'What is Smart Connect on a Viega press fitting?',
      answer:
        'Smart Connect (SC-Contur) is a feature of Viega press ends: until a joint is pressed it leaks on purpose, so a missed press shows itself during the leakage test instead of in service. For MegaPressG, Viega says the leak shows with air from 22 mbar (2.2 kPa) up to 3 bar, and with water from 1 to 6 bar in its US instructions. It does not replace the pressure test the local code requires.',
    },
    {
      type: 'key_takeaways',
      items: [
        'Smart Connect finds joints that were never pressed. It is a test of the press, not a certificate of the system.',
        'Viega gives two ranges for MegaPressG: dry air from 22 mbar (2.2 kPa) to 3 bar (300 kPa), and water from 1 to 6 bar in the US instructions (1 to 6.5 bar on Viega’s international range pages).',
        'Viega states that testing with Smart Connect is not a replacement for the pressure testing that local codes and standards require. Test the system to the code the project follows.',
        'When testing with compressed air, use an approved leak-detect solution, and keep within the air range — air at high pressure can be dangerous.',
        'If an unpressed joint turns up, make sure the pipe is fully inserted to its mark before you complete the press, then retest.',
      ],
    },
    {
      type: 'lead',
      html: 'Every press joint depends on an operator doing one thing: closing the tool. On a long run there are hundreds of joints, and one missed press is enough to put gas or water where it should not be. Smart Connect is Viega’s answer — a design feature that turns a missed joint into a visible leak during a test the installer was going to run anyway. This article explains what it detects, the pressure ranges Viega gives, and where it sits beside the formal test the project has to pass.',
    },

    { type: 'section_head', number: '/01', title: 'How Smart Connect works.', anchor: 'how' },
    {
      type: 'paragraph',
      html: 'On a Viega press fitting with Smart Connect, an unpressed joint is deliberately not sealed. The pipe can be pushed in and the joint looks assembled, but when the line is pressurised the joint leaks. Once the press tool closes the joint, the seal makes. In Viega’s terms an unpressed connection is detected during the leakage test, and Viega guarantees that detection inside stated pressure ranges. Smart Connect appears across the range: on MegaPressG fittings (see the <a href="/p/viega-megapressg-90-elbow-gas-press-fitting">MegaPressG 90° elbow</a> and the <a href="/p/viega-megapressg-coupling-with-stop-gas">coupling with stop</a>), and on Megapress and MegaPress carbon steel fittings and valves such as the <a href="/p/viega-megapress-coupling-4815">MegaPress coupling</a>.',
    },

    { type: 'section_head', number: '/02', title: 'The pressure ranges Viega gives.', anchor: 'ranges' },
    {
      type: 'comparison_table',
      caption: 'Pressure ranges in which Viega states an unpressed joint shows up',
      columns: ['Test medium', 'Range', 'Where Viega states it'],
      rows: [
        { cells: ['Dry air (MegaPressG)', '22 mbar (2.2 kPa) to 3 bar (300 kPa)', 'Viega Middle East MegaPressG presentation; MegaPressG instructions'] },
        { cells: ['Air, US units', '½ psi to 45 psi', 'MegaPressG instructions (22 mbar to 3 bar)'] },
        { cells: ['Water, US instructions', '15 to 85 psi (1 to 6 bar)', 'MegaPressG instructions'] },
        { cells: ['Water, international pages', '1 to 6.5 bar', 'Viega range pages for metric systems'] },
      ],
    },
    {
      type: 'paragraph',
      html: 'Two things stand out. First, the air range is wide at the bottom: 22 mbar is a very low pressure, so a missed joint can be shown up with a gentle air test. Viega recommends air testing of gas systems at a minimum of ½ psi (22 mbar). Second, the top of the air range is 3 bar. Viega gives the range as the limit for detecting unpressed joints; it is not a licence to test at any pressure up to the fitting’s rating.',
    },
    {
      type: 'callout',
      tone: 'warning',
      title: 'Air stores energy.',
      body: 'Viega’s instructions warn that testing with air can be dangerous at high pressures, and require an approved leak-detect solution when testing with compressed air. Keep air tests inside the range above and follow the project’s test procedure.',
    },

    { type: 'section_head', number: '/03', title: 'What the Smart Connect test does not do.', anchor: 'limits' },
    {
      type: 'paragraph',
      html: 'Viega is explicit: testing for unpressed connections with Smart Connect is not a replacement for the pressure testing requirements of local codes and standards. The fitting is rated by Viega for fuel gas at 0 to 125 psi, but that is a service rating, not a test pressure. The test pressure, its duration, the medium and the witness are set by the code the installation follows and by the authority and consultant on the project. Viega’s instructions say to test the installed pipe in accordance with local codes or, where there are none, with NFPA 54 or NFPA 58, and to carry out installation, inspection, testing and purging of a fuel gas system under local codes.',
    },
    {
      type: 'paragraph',
      html: 'For gas work in the UAE, the approval route and the test procedure are confirmed with the authority and the consultant before work starts. We supply the Viega certificates and instructions for that submission; the approval itself is not ours to claim. See <a href="/blog/ansi-lc4-csa-632-gas-press-fittings">ANSI LC 4 / CSA 6.32 explained</a> for what the gas approval documents say, and <a href="/blog/lpg-gas-piping-press-fittings-uae">LPG and natural gas piping in UAE buildings</a> for where press fittings fit.',
    },
    {
      type: 'paragraph',
      html: 'Metric gas systems have a different envelope. Viega’s Profipress G and Sanpress Inox G are limited to 5 bar for gas and LPG, and Viega’s test guidance for them is air or inert gas. Do not read the MegaPressG figures across to a metric system.',
    },

    { type: 'section_head', number: '/04', title: 'A practical test sequence.', anchor: 'sequence' },
    {
      type: 'prose',
      html: '<ol><li><strong>Check the marks.</strong> Before pressing, confirm each pipe end sits at its marked insertion depth. A fitting that has slid off its mark is not a made joint.</li><li><strong>Press every joint</strong> with the right Viega jaw or ring (see <a href="/blog/viega-press-tools-jaws-rings-guide">Viega press tools, jaws and rings</a>).</li><li><strong>Close the ends properly.</strong> Use proper test caps or plugs. Viega notes that its plastic protective cap for Prestabo pipe ends (Model 2259.1) is not suitable for leakage and pressure test, so a transport cap is not a test closure.</li><li><strong>Apply the leakage test</strong> with air or water inside Viega’s Smart Connect range, using an approved leak-detect solution with air.</li><li><strong>Mark and fix.</strong> Where a joint leaks, check that the pipe is fully inserted, then complete the press. Retest.</li><li><strong>Run the code test</strong> to the test pressure, duration and witness the project requires, and record it.</li></ol>',
    },
    {
      type: 'paragraph',
      html: 'Keep the records. A tidy record of what was tested, at what pressure, by whom and when is part of the submittal the consultant reviews, and it is cheap to produce at the time.',
    },

    {
      type: 'faq_block',
      heading: 'Common questions',
      items: [
        { question: 'Does a joint that passes the Smart Connect test count as a passed pressure test?', answer: 'No. Viega states that Smart Connect testing does not replace the pressure testing local codes and standards require. It finds unpressed joints; the code test proves the system.' },
        { question: 'What air pressure does Smart Connect work at?', answer: 'Viega gives 22 mbar (2.2 kPa) to 3 bar (300 kPa) for MegaPressG, and recommends air testing of gas systems at a minimum of ½ psi (22 mbar).' },
        { question: 'What if a joint leaks during the test?', answer: 'Make sure the pipe is fully inserted to its mark, complete the press with the correct jaw or ring, and retest.' },
        { question: 'Can I test MegaPressG at its full 125 psi rating with Smart Connect?', answer: 'The 125 psi figure is Viega’s fuel-gas service rating. The test pressure for the installation comes from the code and the authority, and the Smart Connect ranges are separate from it.' },
        { question: 'Where can I get the Viega instructions and certificates?', answer: 'Send us the article numbers or the bill of quantities. As an authorised Viega distributor, we supply the Viega instructions and certificates with the quotation.' },
      ],
    },
    {
      type: 'product_embed',
      heading: 'Viega press fittings with Smart Connect',
      skus: ['IH-VGA-6616', 'IH-VGA-6615', 'IH-VGA-6626', 'IH-VGA-4815', 'IH-VGA-4275-8', 'IH-VGA-2295-3'],
    },
    { type: 'category_link', slug: 'gas-press-fittings', label: 'Gas press fittings', blurb: 'MegaPressG ½–4" with Smart Connect for natural gas and LPG on carbon steel pipe.' },
    { type: 'category_link', slug: 'carbon-steel-press-fittings', label: 'Carbon steel press fittings', blurb: 'Megapress and MegaPress with Smart Connect for heating, chilled water, air and fire protection.' },
    {
      type: 'related_articles',
      slugs: ['megapressg-installation-guide', 'ansi-lc4-csa-632-gas-press-fittings', 'lpg-gas-piping-press-fittings-uae', 'viega-press-tools-jaws-rings-guide', 'press-vs-weld-thread-groove-steel-pipe'],
    },
    {
      type: 'cta_block',
      heading: 'Preparing a gas or pipework submittal?',
      body: 'Send the sizes, the service and the system you are specifying. We quote the Viega fittings and tools from Dubai for UAE and GCC delivery, and send the Viega instructions and certificates with the quotation.',
      quoteLabel: 'Request a quote',
    },
  ],
}

export default ARTICLE
