import type { BlogArticleSeed } from '../shared'

/**
 * Weco ULT plug valves: floating plug, dual seals, ULT 100 / 150 / 200 and what each size offers.
 * Facts used (research folder TechnipFMC/_blog): facts/IH-FMC-ULT-1.json, ULT-2, ULT-3, ULT-4 (part numbers,
 * pressures, ends, weights, operators, -LT numbers); catalogue-general.md (Weco plug valves ULT and DR section,
 * flow rates at 40 ft/s for plug valves, low-temperature section, warnings and cautions).
 * Weco, Chiksan and Coflexip are registered trademarks of TechnipFMC.
 */
const ARTICLE: BlogArticleSeed = {
  slug: 'weco-ult-plug-valve',
  title: 'Weco ULT plug valves: floating plug, dual seals and the ULT 100, 150 and 200 explained',
  excerpt:
    'The Weco ULT is TechnipFMC’s quarter-turn plug valve for frac, cementing and acidizing iron. This guide explains the floating plug and dual segment seals, what ULT 100, 150 and 200 mean, and how the 1 to 4 inch sizes, operators and -LT versions differ.',
  categorySlug: 'frac-iron-flowline',
  authorSlug: 'ayush-bhatia',
  seoTitle: 'Weco ULT Plug Valve: 100, 150 and 200',
  seoDescription:
    'How the Weco ULT plug valve works, what ULT 100, 150 and 200 mean, and the 1 to 4 inch part numbers, ends, operators and bores for frac iron.',
  focusKeyword: 'weco ult plug valve',
  publishedAt: '2026-12-06T13:00:00.000Z',
  bodyBlocks: [
    {
      type: 'direct_answer',
      question: 'What is a Weco ULT plug valve?',
      answer:
        'The Weco ULT is TechnipFMC’s premium quarter-turn plug valve for frac, cementing, acidizing and well-servicing lines, in sizes from 1 to 4 inch and up to 20,000 psi cold working pressure. It uses a floating plug and dual segment seals, so a closed valve seals on the downstream side and the only flow path is between the seal segment and the plug, not through the body.',
    },
    {
      type: 'key_takeaways',
      items: [
        'The model number is the cold working pressure: ULT 100 is 10,000 psi, ULT 150 is 15,000 psi and ULT 200 is 20,000 psi. It does not tell you the service, so read the part-number row for sour or standard.',
        'Below 3 inch the ULT has an integral plug and stem. From 3 inch up it has a two-piece floating plug and stem and a bottom-entry body, so the internals come out without removing the operator or actuator.',
        'On the 1 inch size, TechnipFMC states that ULT parts kits fit existing Weco DR plug valve bodies, which extends the life of a DR valve.',
        'The end connection must match the iron on both sides: Fig 1502, 1505, 1002, 2002 or 2202 are not interchangeable with each other.',
        'The catalogue lists 14 standard and 5 low-temperature (-LT) part numbers for the 3 inch valve alone; the -LT numbers are Charpy tested at −40 °F and are marked consult-factory in places, so availability is confirmed at quotation.',
      ],
    },
    {
      type: 'lead',
      html: 'Plug valves are the isolation valves on most frac and cementing manifolds, and they take the worst of the sand. TechnipFMC’s answer is the Weco® ULT. This guide covers how it differs from a conventional plug valve, how to read ULT 100, 150 and 200, what each size from 1 to 4 inch offers, and what to send us for a quotation. For the general difference between lubricated and non-lubricated designs, see <a href="/blog/lubricated-vs-non-lubricated-plug-valves">lubricated vs non-lubricated plug valves</a>; the valves themselves are on the <a href="/c/oilfield-plug-valves">oilfield plug valves</a> shelf, and the wider range is on the <a href="/brands/technipfmc">TechnipFMC brand page</a>. Weco, Chiksan and Coflexip are registered trademarks of TechnipFMC.',
    },
    { type: 'section_head', number: '/01', title: 'How the floating plug and dual seals work.', anchor: 'design' },
    {
      type: 'paragraph',
      html: 'In a traditional plug valve, high-pressure fluid is forced between the upstream body and the seal segment, and that flow can erode the body. A conventional design can also seal on the upstream side, which extrudes the upstream segment seal, and can trap body pressure after line pressure is removed, which damages both segment seals. TechnipFMC describes these as the two failure modes the ULT is built to avoid.',
    },
    {
      type: 'paragraph',
      html: 'The ULT uses a floating plug and a dual segment seal. When the valve closes, the dual seal gives a redundant seal on the downstream side, and line pressure in the body equalises around the plug. That gives shut-off at low operating torque. The only flow path in a closed valve is between the seal segment and the plug, so wear is limited to replaceable parts instead of washing out the body. TechnipFMC states that qualification testing showed ULT valves lasting 3 to 5 times longer than other plug valves, with lower maintenance cost. That is the maker’s test result, not a promise for any particular job.',
    },
    {
      type: 'paragraph',
      html: 'The construction changes with size. <strong>Below 3 inch</strong> the plug and stem are integral, so assembly is quick and needs no adjustment. <strong>From 3 inch up</strong> the plug and stem are two pieces, which spreads load evenly against the downstream seat. Linear wave springs keep small particles out of the metal-to-metal seal area, which is why TechnipFMC recommends the valve for slick water, sand, proppant and gel, energised fluids, inhibited acids and cement. The 3 inch and larger body is bottom-entry: every internal part is reached from below without taking off the gear operator or actuator.',
    },
    { type: 'section_head', number: '/02', title: 'Reading ULT 100, ULT 150 and ULT 200.', anchor: 'models' },
    {
      type: 'paragraph',
      html: 'The number is the cold working pressure in thousands of psi, divided by 100. The service is a separate column in the catalogue, and the model number does not predict it. The 1 inch and 3 inch ULT 100 valves with Fig 1502 ends are the sour gas builds at 10,000 psi. The 4 inch ULT 100, with Fig 1002 ends, is a standard-service valve at the same 10,000 psi. Always read the service column against the part number.',
    },
    {
      type: 'comparison_table',
      caption: 'Weco ULT and DR plug valves, by size: TechnipFMC part numbers from the catalogue (manual or operator as shown)',
      columns: ['Size', 'Model', 'Pressure', 'Ends', 'Service', 'Operator', 'TechnipFMC P/N'],
      rows: [
        { cells: ['1"', 'ULT 150', '15,000 psi', 'Weco Fig 1502', 'Standard', 'Manual', 'P516114'] },
        { cells: ['1"', 'ULT 100', '10,000 psi', 'Weco Fig 1502', 'Sour gas', 'Manual', 'P524578'] },
        { cells: ['1" × 2"', 'ULT 150', '15,000 psi', 'Weco Fig 1502', 'Standard', 'Manual', 'P516108'] },
        { cells: ['2"', 'ULT 150', '15,000 psi', 'Weco Fig 1502', 'Standard', 'Manual', 'P537789'] },
        { cells: ['2"', 'DR 200', '15,000 psi', 'Weco Fig 2202', 'Sour gas', 'Manual', '3234183'] },
        { cells: ['3"', 'ULT 150', '15,000 psi', 'Weco Fig 1502', 'Standard', 'Manual', '3265904'] },
        { cells: ['3"', 'ULT 150', '15,000 psi', 'Weco Fig 1502', 'Standard', 'Handwheel gear', '3265122'] },
        { cells: ['3"', 'ULT 150', '15,000 psi', 'Weco Fig 1502', 'Standard', 'Hydraulic', '3265123'] },
        { cells: ['3"', 'ULT 100', '10,000 psi', 'Weco Fig 1502', 'Sour gas', 'Manual', 'P501010'] },
        { cells: ['3"', 'ULT 200', '20,000 psi', 'Weco Fig 2002', 'Standard', 'Hydraulic', 'P519087'] },
        { cells: ['4"', 'ULT 100', '10,000 psi', 'Weco Fig 1002', 'Standard', 'Handwheel gear', 'P518356'] },
        { cells: ['4"', 'ULT 150', '15,000 psi', 'Weco Fig 1502', 'Standard', 'Handwheel gear', 'P518749'] },
      ],
    },
    {
      type: 'paragraph',
      html: 'This is a selection, not the whole range: the 3 inch valve alone has 14 standard numbers in the catalogue, including Fig 1505 versions. Fig 1505 is the 3 inch, 15,000 psi frac union that connects backward to Weco 3 inch 1502 iron; how it differs from 1502, 2002 and 2202 is covered in the existing guide to <a href="/blog/hammer-union-figure-numbers">hammer union figure numbers</a>. Full tables are on the <a href="/p/technipfmc-weco-ult-plug-valve-3-inch">3 inch</a> and <a href="/p/technipfmc-weco-ult-plug-valve-4-inch">4 inch</a> listings.',
    },
    { type: 'section_head', number: '/03', title: 'Size by size: what changes from 1 to 4 inch.', anchor: 'sizes' },
    {
      type: 'prose',
      html: '<ul><li><strong>1 inch and 1 × 2 inch.</strong> ULT 150 at 15,000 psi (standard) and ULT 100 at 10,000 psi (sour gas), all Fig 1502. The 1 × 2 inch valve has a 1 inch body with 2 inch Fig 1502 ends, and TechnipFMC also lists a 1 × 2 inch version with a 0.38 inch bore. ULT parts kits fit existing 1 inch DR valve bodies. TechnipFMC notes that the 1 inch and 1 × 2 inch ULT 150 and the DR 150 and DR 200 can be furnished with hydraulic actuators. See <a href="/p/technipfmc-weco-ult-plug-valve-1-inch-1502">the 1 inch listing</a>.</li><li><strong>2 inch.</strong> The ULT 150 with Fig 1502 ends is a manual valve, and a hydraulic version is listed as P539257. The sour gas valve is the DR 200 (3234183) at 15,000 psi with Fig 2202 ends. Fig 2202 is the Weco sour-gas union figure, so the DR 200 is the 2 inch valve for H2S lines built in 2202 iron. See <a href="/p/technipfmc-weco-ult-dr-plug-valve-2-inch">the 2 inch listing</a>.</li><li><strong>3 inch.</strong> The main isolation valve on 3 inch frac and stimulation iron: ULT 100, 150 and 200, with Fig 1502, 1505, 2002 or 2202 ends, in manual, gear and hydraulic versions. The 3 inch ULT 150 with Fig 2202 ends and a gear operator (P522233) is the 15,000 psi sour gas valve.</li><li><strong>4 inch.</strong> ULT 100 with Fig 1002 ends at 10,000 psi and ULT 150 with Fig 1502 ends at 15,000 psi, each with a gear operator or a hydraulic actuator. These are valves for frac manifolds, missiles and high-rate treating iron.</li></ul>',
    },
    {
      type: 'comparison_table',
      caption: 'Plug valve bore and flow at TechnipFMC’s maximum recommended velocity of 40 ft/s',
      columns: ['Valve', 'Bore (in)', 'Flow, gpm', 'Flow, bbl/min'],
      rows: [
        { cells: ['1" ULT 150', '0.875', '75', '1.79'] },
        { cells: ['2" DR 50 to DR 150', '1.750', '300', '7.14'] },
        { cells: ['2" DR 200', '1.300', '165', '3.94'] },
        { cells: ['3" ULT 150', '2.750', '741', '17.6'] },
        { cells: ['3" ULT 200', '3.000', '881', '21.0'] },
        { cells: ['4" ULT 150', '3.500', '1,200', '28.6'] },
        { cells: ['4" ULT 100', '3.875', '1,470', '35.0'] },
      ],
    },
    {
      type: 'paragraph',
      html: 'Two things stand out. The 20,000 psi valve has a larger bore than the 15,000 psi valve in 3 inch (3.000 against 2.750 inch), and the 4 inch 10,000 psi valve has a larger bore than the 15,000 psi valve. Bore matters when a line is sized for rate: the logic behind the 40 ft/s limit is in <a href="/blog/flow-iron-velocity-erosion">sizing flow iron for rate and erosion</a>.',
    },
    { type: 'section_head', number: '/04', title: 'Operators, weight and low-temperature versions.', anchor: 'operators' },
    {
      type: 'paragraph',
      html: 'Gear operators, pneumatic actuators and hydraulic actuators are all offered for the ULT range. The weights in the catalogue show what the operator adds: the 3 inch ULT 150 is 108 kg as a manual valve (3265904), 139 kg with a handwheel gear operator (3265122) and 187 kg with a hydraulic actuator (3265123). The 4 inch valves are 287 to 325 kg with a handwheel and 377 to 395 kg with a hydraulic actuator. Plan lifting and manifold support for the actuated weight, not the bare-valve weight.',
    },
    {
      type: 'paragraph',
      html: 'TechnipFMC builds standard-service flowline equipment for use down to −40 °F (−40 °C). A low-temperature assembly carries the standard part number with an <strong>-LT</strong> suffix, its pressure-containing metal parts are Charpy impact tested at −40 °F, and it is fitted with low-temperature seals. The catalogue lists 2 -LT numbers for the 1 inch range, 1 for 2 inch (P539257-LT), 5 for 3 inch and 4 for 4 inch. Some are marked consult-factory, so we confirm availability when we quote. The seal and temperature side is in <a href="/blog/low-temperature-flowline-lt">the -LT flowline guide</a>.',
    },
    { type: 'section_head', number: '/05', title: 'Inspection and what not to do.', anchor: 'service' },
    {
      type: 'paragraph',
      html: 'The ULT’s wearing parts are the seal segments, seals and plug, and they are designed to be replaced rather than the body. Check them at your own inspection interval and against TechnipFMC’s manual for the valve. A few TechnipFMC warnings apply directly to plug valves on a manifold: never mix components or end connections of different pressure ratings or figure numbers; never use non-TechnipFMC parts; never strike, tighten or loosen a pressurised connection; never use severely worn, eroded or corroded products; and never use sour-service and standard-service parts interchangeably. Do not use a valve outside the rating on its nameplate, and follow <a href="/blog/flow-iron-explained">the basics of flow iron</a> for make-up and testing.',
    },
    {
      type: 'callout',
      tone: 'warning',
      title: 'Match the figure on both sides',
      body: 'A 2202 valve does not belong in 1502 iron, and a 1502 valve does not belong in 2002 iron. The ends must match the line on both sides. If the figure must change, use a crossover that was engineered for it.',
    },
    {
      type: 'product_embed',
      heading: 'Weco ULT plug valves',
      skus: ['IH-FMC-ULT-1', 'IH-FMC-ULT-2', 'IH-FMC-ULT-3', 'IH-FMC-ULT-4'],
    },
    {
      type: 'category_link',
      slug: 'oilfield-plug-valves',
      label: 'Oilfield plug valves',
      blurb: 'Weco ULT and DR plug valves in 1 to 4 inch, with part numbers on each listing.',
    },
    {
      type: 'category_link',
      slug: 'flow-iron-pup-joints',
      label: 'Flow iron pup joints',
      blurb: 'Pup joints in integral and NPS builds to place valves in the line.',
    },
    {
      type: 'faq_block',
      items: [
        {
          question: 'Is the ULT 100 always a sour gas valve?',
          answer:
            'No. The 1 inch and 3 inch ULT 100 valves with Fig 1502 ends are listed for sour gas at 10,000 psi, but the 4 inch ULT 100 with Fig 1002 ends is a standard-service valve. Check the service column against the part number.',
        },
        {
          question: 'What does bottom-entry mean for maintenance?',
          answer:
            'On the 3 inch and larger ULT, the internals are reached from below, so the gear operator or actuator stays on the valve while the plug, seals and springs are changed.',
        },
        {
          question: 'Can I fit ULT internals to an old DR valve?',
          answer:
            'On the 1 inch size, TechnipFMC states that ULT parts kits may be used in existing DR plug valve bodies. Send the DR valve part number and we confirm the kit.',
        },
        {
          question: 'Does the 20,000 psi valve use the same figure as 15,000 psi iron?',
          answer:
            'No. The 3 inch ULT 200 has Weco Fig 2002 ends. Fig 2002 is 20,000 psi, 2 and 3 inch only. It must connect to 2002 iron, not 1502 or 1505.',
        },
      ],
    },
    {
      type: 'related_articles',
      slugs: ['weco-check-valve-selection', 'weco-1502-1505-2002-2202', 'lubricated-vs-non-lubricated-plug-valves', 'flow-iron-explained'],
    },
    {
      type: 'cta_block',
      heading: 'Need a ULT plug valve?',
      body: 'Send the TechnipFMC part number from the nameplate, with or without the -LT suffix. Or send the size, figure number, pressure, operator, and whether the line is standard or sour service. We confirm the part and price.',
      quoteLabel: 'Ask for a quotation',
    },
  ],
}

export default ARTICLE
