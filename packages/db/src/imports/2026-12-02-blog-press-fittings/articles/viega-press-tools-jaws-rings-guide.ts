import type { BlogArticleSeed } from '../shared'

/**
 * Viega press tools for MegaPress and MegaPressG: which jaw, ring or actuator for which size. Sources
 * (Viega): MegaPressG product instructions PI-MP 531441 (tool by size: ½–1" press jaws; 1¼–2" rings with the
 * V2 actuator; 2½–4" XL rings with the XL PressBooster or Z3 actuator; PressBooster needs two trigger
 * presses, a third may reset the rollers); Viega listings for Model 2880.71 (jaw and ring set), Model
 * 4896.2XL (XL PressBooster kit with 2½" ring), Model 4896.5XL (3" and 4" XL ring set), Model 4898.5XL / .6XL
 * (Z3 actuator), Pressgun 6 Plus Model 2295.3 (18 V, 32 kN, PT2 interface, service display after 40,000
 * pressings, safety shutdown after a further 2,000 pressings or 4 years) and Pressgun Picco 6 Plus
 * Model 2489.4 (24 kN, Picco interface); press-tools shelf guidance (Viega approves its own jaws and rings);
 * minimum insertion depths and pipe-preparation steps from PI-MP 531441.
 */
const ARTICLE: BlogArticleSeed = {
  slug: 'viega-press-tools-jaws-rings-guide',
  title: 'Viega press tools: jaws, rings, the XL PressBooster and the Pressgun 6 Plus',
  excerpt:
    'Which Viega jaw, ring or actuator presses which size of MegaPress and MegaPressG, what the PressBooster and the Pressgun 6 Plus do, how the tool service interval works, and what to put on a tool list when you ask for a quote.',
  categorySlug: 'building-services-press-fittings',
  authorSlug: 'ayush-bhatia',
  seoTitle: 'Viega Press Tools: Jaws, Rings, Booster',
  seoDescription:
    'Which Viega press jaw, ring or actuator suits each size of MegaPress and MegaPressG, how the XL PressBooster works and the Pressgun 6 Plus service interval.',
  focusKeyword: 'viega press tools',
  publishedAt: '2026-12-02T13:00:00.000Z',
  bodyBlocks: [
    {
      type: 'direct_answer',
      question: 'Which Viega press tool do I need for MegaPress and MegaPressG?',
      answer:
        'A Viega battery press tool, such as the Pressgun 6 Plus, plus the jaw or ring for the size. Fittings of ½–1" use MegaPress press jaws; 1¼–2" use MegaPress rings closed by the V2 actuator; 2½–4" use MegaPress XL rings with the XL PressBooster or the Z3 actuator. Viega approves its own jaws and rings for its fittings.',
    },
    {
      type: 'key_takeaways',
      items: [
        'Three size bands, three tool set-ups: ½–1" jaws, 1¼–2" rings plus the V2 actuator, and 2½–4" XL rings plus the XL PressBooster or Z3 actuator.',
        'The Pressgun 6 Plus (Model 2295.3) is an 18 V tool with 32 kN of pressing force and the PT2 interface. It also drives the PressBooster.',
        'The PressBooster needs two trigger presses to complete a joint, and a third may be needed to reset its rollers. Do not stop after the first.',
        'Viega tools count presses and ask for service: a display message after 40,000 pressings on the Pressgun 6 Plus, then safety shutdown after a further 2,000 pressings, or after 4 years, whichever comes first.',
        'Use the Viega jaw or ring for the system and size you are pressing. A wrong ring is a leak you will not see until the test.',
      ],
    },
    {
      type: 'lead',
      html: 'A press fitting is only as good as the tool that closes it. On a gas or building-services job the tool list is short, but it is easy to get wrong: a jaw that does not match the size, an XL ring with no PressBooster, a battery that is flat on the one day the inspector is on site. This guide goes through the Viega tools used with MegaPress and MegaPressG carbon steel fittings, ½ to 4 inch, and what each one does.',
    },

    { type: 'section_head', number: '/01', title: 'Three size bands.', anchor: 'bands' },
    {
      type: 'paragraph',
      html: 'Viega’s instructions for MegaPressG divide the range into three bands, and the same split applies to the MegaPress water, heating and air range. Small fittings are pressed directly with a jaw. Mid sizes need a ring, because a jaw is too small to wrap the bead. The largest sizes need the PressBooster or Z3 actuator to deliver the force an XL ring needs.',
    },
    {
      type: 'comparison_table',
      caption: 'Which Viega tool for which MegaPress and MegaPressG size',
      columns: ['Fitting size', 'Tool', 'Viega model', 'Notes'],
      rows: [
        { cells: ['½", ¾", 1"', 'MegaPress press jaws', 'Set 2880.71', 'Pressed directly with the jaw on a Viega press tool.'] },
        { cells: ['1¼", 1½", 2"', 'MegaPress rings + V2 actuator', 'Set 2880.71', 'Ring closes on the fitting bead; the actuator closes the ring.'] },
        { cells: ['2½"', 'MegaPress XL ring + XL PressBooster, or Z3 actuator', 'Kit 4896.2XL; Z3 4898.6XL', 'The 2½" ring comes in the PressBooster kit.'] },
        { cells: ['3", 4"', 'MegaPress XL rings + XL PressBooster, or Z3 actuator', 'Ring set 4896.5XL', 'Bought separately from the PressBooster kit.'] },
      ],
    },
    {
      type: 'paragraph',
      html: 'The <a href="/p/viega-megapress-press-jaw-and-ring-set-1-2-to-2-inch">jaw and ring set 2880.71</a> covers the first two rows: jaws for ½", ¾" and 1", rings for 1¼", 1½" and 2", the V2 actuator and a soft-sided case. For the top of the range, the <a href="/p/viega-megapress-xl-pressbooster-2-1-2-to-4-inch">XL PressBooster kit 4896.2XL</a> holds the PressBooster, the 2½" ring, a shoulder strap and a hard case, and the <a href="/p/viega-megapress-xl-press-ring-set-3-4-inch">XL ring set 4896.5XL</a> adds the 3" and 4" rings. The <a href="/p/viega-megapress-z3-actuator-4898-5xl">Z3 actuator</a> is Viega’s other route to the XL sizes.',
    },

    { type: 'section_head', number: '/02', title: 'The tool itself: Pressgun 6 Plus.', anchor: 'pressgun' },
    {
      type: 'paragraph',
      html: 'The <a href="/p/viega-pressgun-6-plus-press-tool">Pressgun 6 Plus</a> (Model 2295.3) is Viega’s 18 V battery press tool, with a pressing force of 32 kN. It takes every Viega system press jaw, ring, chain and hinged adapter jaw that has the PT2 interface, including the PressBooster, and has a jaw fixture that rotates through 360°. A Bluetooth link connects it to the Viega Tool Services app. The kit includes the system case and inlays, an 18 V 2.5 Ah lithium-ion battery, a charger for 110–250 V, 50–60 Hz, and mains and 12 V vehicle cables.',
    },
    {
      type: 'paragraph',
      html: 'Viega also makes a smaller Pressgun Picco 6 Plus (Model 2489.4, 24 kN) with its own Picco interface. The interface is the point to check: a jaw or ring has to match the tool it is used on. When you ask for a quote, give the sizes, the system and the tool you already own, and we will match the jaws and rings to it.',
    },

    { type: 'section_head', number: '/03', title: 'How the PressBooster presses.', anchor: 'pressbooster' },
    {
      type: 'prose',
      html: '<ol><li>Slide the PressBooster into the press tool’s jaw fixture and lock it with the retaining bolt.</li><li>Close the XL ring on the fitting bead.</li><li>Hook the PressBooster’s hinged adapter jaw into the ring.</li><li>Hold the trigger. The PressBooster takes two trigger presses to complete the joint, and a third may be needed to reset its rollers.</li><li>Open the hinged adapter jaw and remove the ring.</li></ol>',
    },
    {
      type: 'callout',
      tone: 'warning',
      title: 'Check the insertion mark before every press.',
      body: 'Before closing a ring, confirm the pipe is still at its marked insertion depth. Viega’s minimum for a 4 inch MegaPressG joint is 3-1/8 inches (80 mm); smaller sizes need less. A fitting that has slid back off its mark is not a joint.',
    },

    { type: 'section_head', number: '/04', title: 'Service, batteries and records.', anchor: 'service' },
    {
      type: 'paragraph',
      html: 'Viega tools count their presses. On the Pressgun 6 Plus, the service interval is available at any time in the Viega Tool Services app or on the display after 40,000 pressings. The tool then makes a safety shutdown after a further 2,000 pressings — or after 4 years at the latest, whichever comes first. A tool that shuts down mid-shift is a programme problem, so read the counter at the start of a package rather than when the tool stops, and hold a spare battery (Model <a href="/p/viega-press-tool-battery-2998-63">2998.63</a>, 18 V, 2.5 Ah, for Pressgun 6 tools) per crew.',
    },
    {
      type: 'paragraph',
      html: 'For gas work, keep a note of each tool’s press count and service status in the project file, so you can show the joints were made with a tool within its service interval. The test that follows pressing is covered in <a href="/blog/smart-connect-press-fitting-pressure-test">Smart Connect and pressure testing a press system</a>.',
    },

    { type: 'section_head', number: '/05', title: 'What goes on the tool list.', anchor: 'list' },
    {
      type: 'prose',
      html: '<ul><li><strong>Press tool:</strong> a Viega battery tool per crew, with a spare battery and charger.</li><li><strong>Jaws and rings for each size band</strong> on the job: the 2880.71 set covers ½–2"; the 4896.2XL kit and 4896.5XL ring set cover 2½–4".</li><li><strong>Pipe preparation:</strong> a pipe cutter that gives a square cut and a deburring tool for the inside and outside of the pipe, plus a marker for the insertion depth.</li><li><strong>Spare sealing elements</strong> where fittings may be damaged on site. Check before you press that the sealing element, separator ring and grip ring are present, clean and undamaged, and that no oil or lubricant has reached them.</li><li><strong>Case and storage:</strong> a case per tool set. Tools kept clean last longer; see <a href="/blog/storing-fittings-and-seals-on-site">storing fittings and seals on site</a> for the fittings themselves.</li></ul>',
    },

    {
      type: 'faq_block',
      heading: 'Common questions',
      items: [
        { question: 'Can I use another maker’s jaws on Viega fittings?', answer: 'Viega approves its own jaws and rings for its fittings. Use the Viega jaw or ring for the system and size you are pressing.' },
        { question: 'Which tool presses 3 inch and 4 inch MegaPressG?', answer: 'MegaPress XL rings with the XL PressBooster or the Z3 actuator, on a Viega press tool such as the Pressgun 6 Plus. The 2½" ring is in the PressBooster kit; the 3" and 4" rings are in a separate ring set.' },
        { question: 'How many trigger presses does the PressBooster need?', answer: 'Two to complete the joint. A third may be needed to reset the rollers.' },
        { question: 'When does the Pressgun 6 Plus need service?', answer: 'Viega sets the service interval at 40,000 pressings, shown in the Tool Services app or on the display. A safety shutdown follows after a further 2,000 pressings, or after 4 years at the latest, whichever comes first.' },
        { question: 'Do you supply the tools with the fittings?', answer: 'Yes. Indus Hydraulics is an authorised Viega distributor and supplies press tools, jaws and rings with the fittings, so the whole system comes from one source.' },
      ],
    },
    {
      type: 'product_embed',
      heading: 'Viega press tools, jaws and rings',
      skus: ['IH-VGA-2295-3', 'IH-VGA-2880-71', 'IH-VGA-4896-2XL', 'IH-VGA-4896-5XL', 'IH-VGA-4898-5XL', 'IH-VGA-2998-63', 'IH-VGA-2489-4'],
    },
    { type: 'category_link', slug: 'press-tools-jaws-rings', label: 'Press tools, jaws and rings', blurb: 'Pressgun battery tools, MegaPress jaws and rings, the XL PressBooster and actuators.' },
    { type: 'category_link', slug: 'gas-press-fittings', label: 'Gas press fittings', blurb: 'MegaPressG ½–4" for natural gas and LPG on carbon steel pipe.' },
    {
      type: 'related_articles',
      slugs: ['megapressg-installation-guide', 'smart-connect-press-fitting-pressure-test', 'press-vs-weld-thread-groove-steel-pipe', 'megapressg-pipe-schedule-preparation', 'storing-fittings-and-seals-on-site'],
    },
    {
      type: 'cta_block',
      heading: 'Need a tool list for the package?',
      body: 'Send the sizes you will press and the tool you already have. We quote the matching Viega jaws, rings, PressBooster and batteries with the fittings from Dubai, for UAE and GCC delivery, and send the Viega documents with them.',
      quoteLabel: 'Request a quote',
    },
  ],
}

export default ARTICLE
