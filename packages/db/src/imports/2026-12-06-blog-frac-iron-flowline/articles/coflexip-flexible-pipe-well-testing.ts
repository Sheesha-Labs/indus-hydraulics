import type { BlogArticleSeed } from '../shared'

/**
 * Coflexip flexible pipe for well testing. Facts: TechnipFMC catalogue (2018) via _blog/catalogue-general.md
 * (Coflexip flexible pipe section and H2S/CO2 table, sour union ratings, cementing and circulating hoses) and listing
 * facts IH-FMC-COFLEXIP-2, -3, -4 and IH-FMC-CC-HOSE.
 */
const ARTICLE: BlogArticleSeed = {
  slug: 'coflexip-flexible-pipe-well-testing',
  title: 'Coflexip flexible pipe for well testing: against hard iron and hose',
  excerpt:
    'Coflexip flexible pipe is an unbonded, six-layer steel and thermoplastic line for well testing and flowback, rated 15,000 psi in 2 and 3 inch and 10,000 psi in 4 inch. This guide covers the construction, the sour limits, the part numbers and when it replaces iron or hose.',
  categorySlug: 'frac-iron-flowline',
  authorSlug: 'ayush-bhatia',
  seoTitle: 'Coflexip Flexible Pipe for Well Testing',
  seoDescription:
    'Coflexip flexible pipe explained: six-layer build, 2, 3 and 4 inch sizes, 15,000 and 10,000 psi ratings, H2S and CO2 limits, ends and part numbers.',
  focusKeyword: 'coflexip flexible pipe',
  publishedAt: '2026-12-06T20:00:00.000Z',
  bodyBlocks: [
    {
      type: 'direct_answer',
      question: 'What is Coflexip flexible pipe used for?',
      answer:
        'Coflexip flexible pipe is TechnipFMC’s flexible high-pressure line for exploration and appraisal well testing, clean-up and flowback, production and in-line testing, extended well testing and early production facilities. It is made in 2, 3 and 4-inch nominal ID, rated 15,000 psi in 2 and 3 inch and 10,000 psi in 4 inch, with integral end fittings and a design temperature of −4 °F to 266 °F.',
    },
    {
      type: 'key_takeaways',
      items: [
        'Six layers, each with one job: a Coflon® liner, an interlocked carcass, an anti-friction sheath, two cross-wound steel armours, an outer jacket and a stainless steel outer wrap.',
        'Integral end fittings, supplied with any standard connector: API 6A 6BX flanges, API hubs (BX-154 and BX-155), Weco Fig 2202 unions or Grayloc® D27 connections.',
        'No intermediate seals to replace, so TechnipFMC describes the pipe as maintenance-free, and it is made in any length. The part numbers listed run from 25 to 85 ft.',
        'Sour service is allowed within stated H2S and CO2 limits, which tighten as pressure and temperature rise.',
        'Every drilling and service line is pressure tested at full test pressure for a minimum of 24 hours before it leaves the plant.',
      ],
    },
    {
      type: 'lead',
      html: 'A well-test spread has to connect a wellhead, a choke manifold and a separator that never sit in a straight line, and the distance between them changes from site to site. Hard iron can do it with pup joints and swivels, and <a href="/blog/flow-iron-explained">flow iron</a> remains the standard for treating lines. Flexible pipe does it in one length with a fitting at each end. <a href="/brands/technipfmc">TechnipFMC</a> makes Coflexip®, a flexible pipe for exactly this duty, and we supply it from Dubai. Coflexip, Weco® and Chiksan® are registered trademarks of TechnipFMC; Grayloc is a trademark of its owner.',
    },
    { type: 'section_head', number: '/01', title: 'Six layers, six jobs.', anchor: 'construction' },
    {
      type: 'comparison_table',
      caption: 'Coflexip construction from the bore outward, as TechnipFMC describes it',
      columns: ['Layer', 'Component', 'Job'],
      rows: [
        { cells: ['1', 'Thermoplastic inner tube (Coflon® liner)', 'Leak-tight barrier for the fluid'] },
        { cells: ['2', 'Carcass of interlocked zeta and flat steel spiral', 'Resists internal pressure and external crushing'] },
        { cells: ['3', 'Intermediate thermoplastic anti-friction sheath', 'Reduces friction between the steel layers'] },
        { cells: ['4', 'Double cross-wound steel armours', 'Carry axial loads and torsional strain'] },
        { cells: ['5', 'Thermoplastic outer jacket', 'Protects the armours from external corrosion'] },
        { cells: ['6', 'Stainless steel outer wrap (SSOW)', 'Protects against impact, abrasion, weathering and mishandling'] },
      ],
    },
    {
      type: 'paragraph',
      html: 'This is an unbonded design: the layers move relative to each other, which is why the pipe can bend. The end fittings are integral and Nikaflex-treated, which TechnipFMC says means no corrosion at the fitting. Because there are no intermediate seals along the length, nothing in the body needs periodic replacement. TechnipFMC also says the pipe has a smaller outside diameter and lower weight than a conventional hose of the same ID and working pressure, and that rig-up and rig-down are quicker and easier. Those are the maker’s statements for its own pipe; verify against the datasheet for the length you order.',
    },
    { type: 'section_head', number: '/02', title: 'Ratings and sour service.', anchor: 'ratings' },
    {
      type: 'paragraph',
      html: 'All three sizes have a Coflon® liner and a design temperature of −4 °F to 266 °F (−20 °C to 130 °C). The <a href="/p/technipfmc-coflexip-flexible-pipe-2-inch-15000-psi">2-inch</a> (50.8 mm ID) and <a href="/p/technipfmc-coflexip-flexible-pipe-3-inch-15000-psi">3-inch</a> (76.2 mm ID) pipes are rated 15,000 psi; the <a href="/p/technipfmc-coflexip-flexible-pipe-4-inch-10000-psi">4-inch</a> (101.6 mm ID) is rated 10,000 psi. TechnipFMC says each pipe is designed to API 16C, NACE MR0175 and NORSOK standards as applicable, documented on the individual datasheet. Ask for the datasheet for the line you intend to buy rather than relying on the family description.',
    },
    {
      type: 'comparison_table',
      caption: 'H2S and CO2 limits for Coflexip flexible pipe',
      columns: ['Pressure', 'Temperature', 'Limit'],
      rows: [
        { cells: ['10,000 psi', '236 °F (110 °C)', 'CO2 + H2S below 50%'] },
        { cells: ['10,000 psi', '266 °F (130 °C)', 'CO2 + H2S below 30%'] },
        { cells: ['15,000 psi', '266 °F (130 °C)', 'CO2 + H2S below 10%'] },
      ],
    },
    {
      type: 'paragraph',
      html: 'Read the table as limits that tighten as temperature and pressure rise. A 15,000 psi line at 266 °F is allowed a combined CO2 and H2S content of under 10%. Fluid compatibility beyond the table is checked against the OEM guidelines. The catalogue does not tabulate the effect of other fluids, so send the full fluid description with an enquiry. The sour limits for hard iron are different, and are covered in <a href="/blog/sour-gas-flowline-nace">sour gas flowline</a>.',
    },
    { type: 'section_head', number: '/03', title: 'The part numbers.', anchor: 'part-numbers' },
    {
      type: 'paragraph',
      html: 'TechnipFMC prints 13 Coflexip part numbers, nine digits long, each a complete pipe with its end connections. A length in feet and the end type define the number, so two pipes of one size and length can differ only by connector.',
    },
    {
      type: 'comparison_table',
      caption: 'Coflexip part numbers listed by TechnipFMC (weights where printed)',
      columns: ['Size', 'Part number', 'Length', 'End connections', 'Weight'],
      rows: [
        { cells: ['2" 15,000 psi', '102079794', '25 ft', '2-1/16 in. API 6BX flanges', '334.5 kg'] },
        { cells: ['2" 15,000 psi', '102107829', '30 ft', '2-1/16 in. API 6BX flanges', '401.4 kg'] },
        { cells: ['2" 15,000 psi', '102058509', '55 ft', '2-1/16 in. API 6BX flanges', '873 kg'] },
        { cells: ['2" 15,000 psi', '102284390', '55 ft', 'Fig 2202 male (W) x female (T)', 'not printed'] },
        { cells: ['2" 15,000 psi', '102136919', '85 ft', '2-1/16 in. API 6BX flanges', '1,315 kg'] },
        { cells: ['3" 15,000 psi', '101754846', '55 ft', '3-1/16 in. API 6A hubs (BX-154)', '1,544 kg'] },
        { cells: ['3" 15,000 psi', '102284391', '55 ft', '3 in. Grayloc D27', '1,451 kg'] },
        { cells: ['3" 15,000 psi', '102107821', '60 ft', '3-1/16 in. API 6A hubs (BX-154)', '1,573 kg'] },
        { cells: ['3" 15,000 psi', '102107820', '65 ft', '3-1/16 in. API 6A hubs (BX-154)', '1,693 kg'] },
        { cells: ['3" 15,000 psi', '102107819', '70 ft', '3-1/16 in. API 6A hubs (BX-154)', 'not printed'] },
        { cells: ['3" 15,000 psi', '102130108', '85 ft', '3-1/16 in. API 6A hubs (BX-154)', 'not printed'] },
        { cells: ['4" 10,000 psi', '102144706', '60 ft', '4-1/16 in. API 6A flange (BX-155)', '1,692 kg'] },
        { cells: ['4" 10,000 psi', '102272862', '60 ft', '4-1/16 in. API 6A hubs (BX-155)', '1,692 kg'] },
      ],
    },
    {
      type: 'paragraph',
      html: 'Two things matter when you read it. First, TechnipFMC says the pipe is available in any length and with any standard connector, so a length or end not in the table can be enquired about. Second, the weights show why handling matters: the 3-inch 55 ft pipe weighs 1,544 kg with BX-154 hubs, so plan the lift and the support before the pipe arrives. The 4-inch 60 ft pipes are listed with a flange (102144706) and with hubs (102272862) at the same weight. The numbers differ from the hard-iron numbers, which are explained in <a href="/blog/weco-part-number-decode">reading TechnipFMC part numbers</a>.',
    },
    { type: 'section_head', number: '/04', title: 'Flexible pipe, hard iron or hose?', anchor: 'choosing' },
    {
      type: 'paragraph',
      html: 'The three are not rivals so much as different tools. Hard iron, built from <a href="/p/technipfmc-weco-pup-joint-nps-fig-1502">pup joints</a>, fittings and <a href="/p/technipfmc-chiksan-longsweep-swivel-joint-1502-15000-psi">swivel joints</a>, gives the highest ratings in this catalogue (up to 20,000 psi) and a fixed, well-supported line. Its movement comes from swivels and its connections from wing unions, each one a part to inspect (see <a href="/blog/flowline-inspection-gcc">inspecting flow iron</a>). TechnipFMC’s own <a href="/p/technipfmc-chiksan-cementing-circulating-hose-loops">cementing and circulating hoses</a> are all-steel assemblies of swivels and iron, rated up to 15,000 psi in 1 to 3 inch, that fold up for transport. Coflexip is a different construction: the movement is in the pipe, the end fittings are part of it, and well-test duty is the application TechnipFMC names.',
    },
    {
      type: 'comparison_table',
      caption: 'Where each type fits, using TechnipFMC’s stated applications',
      columns: ['Line', 'Typical use per TechnipFMC', 'How it moves'],
      rows: [
        { cells: ['Hard iron (pups, fittings, swivels)', 'Fracturing, cementing, acidizing, testing and choke-and-kill lines', 'Swivel joints and pup lengths'] },
        { cells: ['Cementing and circulating hose', 'Discharge, water and temporary flow lines; well testing; cementing and circulating', 'Chiksan swivels in a foldable assembly'] },
        { cells: ['Coflexip flexible pipe', 'Well testing, clean-up and flowback, in-line testing, extended well testing, early production', 'The pipe flexes along its length'] },
      ],
    },
    {
      type: 'paragraph',
      html: 'For a well-test or flowback line with a fixed set of connections, Coflexip is worth pricing against a hard-iron run. It is also the answer when the layout shifts from job to job. For high-rate treating where the line must carry the full iron pressure rating, hard iron is the established route. For other hose constructions, see <a href="/blog/well-service-and-stimulation-hose">well service and stimulation hose</a>. Whatever the choice, the end connection must match the equipment: a Fig 2202 end, for example, mates with Weco Fig 2202 sour-service iron, which TechnipFMC rates at 15,000 psi in 2 and 3 inch.',
    },
    {
      type: 'category_link',
      slug: 'well-service-hoses',
      label: 'Well service hoses',
      blurb: 'Coflexip flexible pipe in 2, 3 and 4 inch, with API 6A flanges, hubs, Fig 2202 or Grayloc ends.',
    },
    {
      type: 'category_link',
      slug: 'flow-iron-flow-line',
      label: 'Flow iron flow line',
      blurb: 'Chiksan cementing and circulating hose loops and Temporary Pipe Restraint.',
    },
    {
      type: 'product_embed',
      heading: 'Coflexip flexible pipe and hose loops',
      skus: ['IH-FMC-COFLEXIP-2', 'IH-FMC-COFLEXIP-3', 'IH-FMC-COFLEXIP-4', 'IH-FMC-CC-HOSE'],
    },
    {
      type: 'faq_block',
      items: [
        {
          question: 'Does a Coflexip line need maintenance?',
          answer:
            'TechnipFMC says there are no intermediate seals to replace and the end fittings are corrosion-treated, so it lists the pipe as no-maintenance. Inspect it as your procedure and the datasheet require.',
        },
        {
          question: 'How long a line can I order?',
          answer:
            'TechnipFMC says any length is available. The part numbers it prints run from 25 ft for 2 inch to 85 ft for 2 and 3 inch. Longer or shorter lengths are enquired about.',
        },
        {
          question: 'Can it carry sour fluids?',
          answer:
            'Within the limits table: for example, 10,000 psi at 236 °F with CO2 plus H2S below 50%. Give us the composition and we check the limit for the pressure and temperature.',
        },
        {
          question: 'What documents come with it?',
          answer:
            'Each pipe is documented on its own datasheet, and material certification and traceability are available on request.',
        },
      ],
    },
    {
      type: 'related_articles',
      slugs: ['technipfmc-flowline-guide', 'sour-gas-flowline-nace', 'well-service-and-stimulation-hose', 'api-16c-choke-and-kill-lines', 'flowline-inspection-gcc'],
    },
    {
      type: 'cta_block',
      heading: 'Planning a well-test line?',
      body: 'Send the size, working pressure, length, end connections, fluid and temperature, and we confirm the Coflexip pipe and its datasheet.',
      quoteLabel: 'Ask for a quotation',
    },
  ],
}

export default ARTICLE
