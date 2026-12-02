import type { BlogArticleSeed } from '../shared'

/**
 * Installing MegaPressG. Sources: Viega MegaPressG 1/2" to 4" product instructions PI-MP 531441 0725
 * (steps, minimum insertion depth and minimum distance charts, tool pairing, PressBooster two-press note),
 * MegaPressG natural fuel gas engineering specification ES-MP 0223 (reaming, scale removal, hangers to
 * MSS-SP58, drips, fire-stopping, test and purge), the Viega Middle East technical presentation
 * (Smart Connect air pressure 2.2 kPa to 300 kPa; cut, deburr, mark, press, leakage-test chapters) and
 * the Pressgun 6 Plus and tool listings (32 kN, service after 40,000 presses).
 */
const ARTICLE: BlogArticleSeed = {
  slug: 'megapressg-installation-guide',
  title: 'Installing MegaPressG: cut, deburr, mark, press and test, size by size',
  excerpt:
    'The Viega MegaPressG installation sequence for gas pipework, with the minimum insertion depth and fitting spacing for every size from ½ to 4 inch, the tool that goes with each size, and what to check before the system is tested.',
  categorySlug: 'building-services-press-fittings',
  authorSlug: 'ayush-bhatia',
  seoTitle: 'MegaPressG Installation Guide, ½ to 4"',
  seoDescription:
    'How to install Viega MegaPressG gas press fittings: cut, deburr, mark insertion depth, press with the right tool for each size, and test before gas goes in.',
  focusKeyword: 'megapressg installation',
  publishedAt: '2026-12-02T09:00:00.000Z',
  bodyBlocks: [
    {
      type: 'direct_answer',
      question: 'How do you install MegaPressG fittings?',
      answer:
        'Cut the pipe square, deburr it inside and outside, check that the sealing element, separator ring and grip ring are present, clean and undamaged, mark the insertion depth, slide the fitting on to the stop and press. Use jaws for ½ to 1 inch, rings and a V2 actuator for 1¼ to 2 inch, and XL rings with an XL PressBooster or Z3 actuator for 2½ to 4 inch. Do not use oil or lubricant on the fitting.',
    },
    {
      type: 'key_takeaways',
      items: [
        'The sequence is the same for every size: cut, deburr, check the fitting, mark, push on to the stop, press. Only the insertion depth and the tool change with size.',
        'Mark the insertion depth on the pipe and keep it visible on the finished joint. Viega recommends it so that every joint can be checked after pressing.',
        'Keep fittings apart: ¼ in (6 mm) minimum for ½ to 1 inch, ½ in (13 mm) for 1¼ to 4 inch. Too little space can give an improper seal.',
        'Never oil or lubricate the fitting. The seal is HNBR and is fitted at the factory.',
        'Smart Connect makes an unpressed joint leak during the test, but the system still needs testing, inspection and purging to the local code before gas is turned on.',
      ],
    },
    {
      type: 'lead',
      html: 'A press joint is only as good as the preparation behind it. The press itself takes seconds, so almost every leak traced to a pressed joint starts earlier: a burr that cut the seal, a fitting pushed on short, a joint made without checking the pipe. This guide follows Viega\'s product instructions for <a href="/c/gas-press-fittings">MegaPressG gas fittings</a> step by step, with the numbers for each size. For the wider picture on gas piping, start with the <a href="/blog/lpg-gas-piping-press-fittings-uae">hub article on LPG and natural gas press fittings</a>.',
    },

    { type: 'section_head', number: '/01', title: 'Before you start.', anchor: 'before' },
    {
      type: 'paragraph',
      html: 'Viega designs its products to be installed by licensed and trained plumbing and mechanical contractors who know the product and the press tools, and the installation must comply with the building, permit and inspection codes that apply. The fittings are for fuel gases at 0 to 125 psi. Viega adds a caution that the fuel gas system must not be used as a grounding electrode for an electrical system. Check that the pipe is suitable before cutting: see <a href="/blog/megapressg-pipe-schedule-preparation">which pipe works with MegaPressG</a>.',
    },

    { type: 'section_head', number: '/02', title: 'The six steps.', anchor: 'steps' },
    {
      type: 'prose',
      html: '<ol><li><strong>Cut the pipe square.</strong> Do not deform the pipe while cutting.</li><li><strong>Deburr inside and outside.</strong> Remove the burr and prepare the pipe to the insertion depth with a preparation tool or fine-grit sandpaper. Viega\'s engineering specification also calls for reaming the ends and removing scale, slag, dirt and debris from inside and outside the pipe and fittings before assembly.</li><li><strong>Check the fitting.</strong> Each fitting contains a sealing element, a separator ring and a grip ring. All three must be present, clean and undamaged. Use no oils or lubricants.</li><li><strong>Mark the insertion depth.</strong> Use the chart below. A wrong depth may give an improper seal.</li><li><strong>Push on.</strong> Turn the fitting slightly while sliding it on to the marked depth. The end of the pipe must touch the stop.</li><li><strong>Press.</strong> Fit the tool at right angles to the fitting, check the depth against the mark and run the full press cycle.</li></ol>',
    },
    {
      type: 'callout',
      tone: 'warning',
      title: 'Leave the mark visible.',
      body: 'Viega recommends that the depth marking is visible on the completed assembly. An inspector can then see at a glance that the pipe went in to the stop. Keep hands and tools clear of the press tool while it runs; an obstructed press can be incomplete.',
    },

    { type: 'section_head', number: '/03', title: 'Depth, spacing and tool by size.', anchor: 'sizes' },
    {
      type: 'comparison_table',
      caption: 'MegaPressG minimum insertion depth, minimum distance and tool, per Viega PI-MP 531441',
      columns: ['Pipe size', 'Min. insertion depth', 'Min. distance between fittings', 'Press tool'],
      rows: [
        { cells: ['½"', '11/16 in / 27 mm', '¼ in / 6 mm', 'MegaPress press jaws'] },
        { cells: ['¾"', '1-3/16 in / 30 mm', '¼ in / 6 mm', 'MegaPress press jaws'] },
        { cells: ['1"', '1-3/8 in / 35 mm', '¼ in / 6 mm', 'MegaPress press jaws'] },
        { cells: ['1¼"', '1-13/16 in / 46 mm', '½ in / 13 mm', 'MegaPress ring + V2 actuator'] },
        { cells: ['1½"', '1-7/8 in / 48 mm', '½ in / 13 mm', 'MegaPress ring + V2 actuator'] },
        { cells: ['2"', '2 in / 51 mm', '½ in / 13 mm', 'MegaPress ring + V2 actuator'] },
        { cells: ['2½"', '1-13/16 in / 46 mm', '½ in / 13 mm', 'MegaPress XL ring + XL PressBooster or Z3 actuator'] },
        { cells: ['3"', '2-5/16 in / 59 mm', '½ in / 13 mm', 'MegaPress XL ring + XL PressBooster or Z3 actuator'] },
        { cells: ['4"', '3-1/8 in / 80 mm', '½ in / 13 mm', 'MegaPress XL ring + XL PressBooster or Z3 actuator'] },
      ],
    },
    {
      type: 'paragraph',
      html: 'Read the 1¼ inch and 2½ inch rows as printed: Viega\'s chart gives both the same depth. The spacing rule applies to every joint, so plan fitting layouts, especially tees close to elbows, with the 13 mm minimum in mind for the larger sizes.',
    },

    { type: 'section_head', number: '/04', title: 'Pressing, size by size.', anchor: 'pressing' },
    {
      type: 'prose',
      html: '<ul><li><strong>½ to 1 inch.</strong> Open the MegaPress jaw and place it at right angles on the fitting. Check the insertion depth against the mark. Start the press and hold the trigger until the jaw has engaged the fitting. The jaw releases by itself after a full press.</li><li><strong>1¼ to 2 inch.</strong> Open the MegaPress ring and place it at right angles on the fitting, with the ring engaged on the fitting bead. Place the V2 actuator on the ring, start the press and hold the trigger until the actuator has engaged the ring. Release the actuator, then take the ring off.</li><li><strong>2½ to 4 inch.</strong> Use MegaPress XL rings, engaged on the bead, with either the XL PressBooster or the Z3 actuator. The PressBooster needs two presses of the trigger for a complete press, and a third may be needed to start a release cycle that resets the rollers. With the Z3 actuator the cycle runs, then stops and releases.</li></ul>',
    },
    {
      type: 'paragraph',
      html: 'The press machine itself is a battery tool. The <a href="/p/viega-pressgun-6-plus-press-tool">Pressgun 6 Plus</a> delivers 32 kN and Viega calls for service after 40,000 presses. The <a href="/p/viega-megapress-press-jaw-and-ring-set-1-2-to-2-inch">jaw and ring set for ½ to 2 inch</a> and the <a href="/p/viega-megapress-xl-pressbooster-2-1-2-to-4-inch">XL PressBooster kit for 2½ to 4 inch</a> cover the full size range. The <a href="/blog/viega-press-tools-jaws-rings-guide">press tools guide</a> explains each part.',
    },

    { type: 'section_head', number: '/05', title: 'Pipework around the joints.', anchor: 'pipework' },
    {
      type: 'paragraph',
      html: 'Viega\'s engineering specification adds points that belong to the whole run, not to a single joint. Hangers and supports follow MSS-SP58, and Viega notes the same hanger and support requirements as threaded systems. Pipework is installed free of traps, with a drain pocket of nipple and cap at low points inside the building. Seal pipe penetrations with approved fire-stop material to keep the fire rating of walls and floors. Install a shut-off valve at each piece of equipment, with a union on the equipment side. Where the local code is silent, Viega refers to NFPA 54 for installation, testing and purging.',
    },

    { type: 'section_head', number: '/06', title: 'Test before gas.', anchor: 'test' },
    {
      type: 'paragraph',
      html: 'Smart Connect is built into each press end. If a joint has not been pressed, gas or air leaks past the seal and shows itself when the line is tested, with air at 2.2 kPa (0.022 bar) up to 300 kPa (3 bar) according to Viega. That makes the leak test a check on installer discipline as well as on the pipe. It does not replace the code-required test, inspection and purge, which Viega\'s specification directs to NFPA 54 and the authorities having jurisdiction. Purge the piping after the pressure test, and the appliances after the piping. See <a href="/blog/smart-connect-press-fitting-pressure-test">Smart Connect and pressure testing</a>.',
    },
    {
      type: 'faq_block',
      heading: 'Common questions',
      items: [
        { question: 'Can I use oil or thread sealant on a MegaPressG fitting?', answer: 'No. Viega says not to use oils or lubricants. The fitting arrives with a factory-fitted HNBR seal, grip ring and separator ring, which must be clean and undamaged.' },
        { question: 'Which tool presses a 3 inch MegaPressG fitting?', answer: 'A MegaPress XL ring with either the XL PressBooster or the Z3 actuator. The same pair covers 2½ and 4 inch.' },
        { question: 'How far apart must fittings be?', answer: 'At least ¼ in (6 mm) for ½ to 1 inch, and at least ½ in (13 mm) for 1¼ to 4 inch. Less distance may give an improper seal.' },
        { question: 'What if the pipe does not reach the stop?', answer: 'Do not press. Check the cut, the deburring and the marked depth, and the condition of the sealing element, then push on again.' },
      ],
    },
    {
      type: 'product_embed',
      heading: 'Fittings and tools for a MegaPressG run',
      skus: ['IH-VGA-6615', 'IH-VGA-6615-5', 'IH-VGA-6616', 'IH-VGA-6618', 'IH-VGA-2880-71', 'IH-VGA-4896-2XL', 'IH-VGA-2295-3'],
    },
    { type: 'category_link', slug: 'gas-press-fittings', label: 'Gas press fittings', blurb: 'MegaPressG elbows, tees, couplings, adapters, flanges and valves.' },
    { type: 'category_link', slug: 'press-tools-jaws-rings', label: 'Press tools, jaws and rings', blurb: 'Jaws, rings, actuators and Pressgun battery tools.' },
    {
      type: 'related_articles',
      slugs: ['lpg-gas-piping-press-fittings-uae', 'megapressg-pipe-schedule-preparation', 'viega-press-tools-jaws-rings-guide', 'smart-connect-press-fitting-pressure-test', 'ansi-lc4-csa-632-gas-press-fittings'],
    },
    {
      type: 'cta_block',
      heading: 'Ordering for a gas run?',
      body: 'Send your fitting list by size and the press tools you already have. We quote the fittings, jaws and rings from Dubai for UAE and GCC delivery and send the Viega certificates with the quotation.',
      quoteLabel: 'Request a quote',
    },
  ],
}

export default ARTICLE
