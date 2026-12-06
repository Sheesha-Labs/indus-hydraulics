import type { BlogArticleSeed } from '../shared'

/**
 * Weco butterfly valves Models 12, 12N, 22, 22L. Facts: TechnipFMC catalogue (2018) via _blog/catalogue-general.md
 * (butterfly valve section: models, handles, Cv, Ct, materials, seating torque, actuator tables, temperature ranges)
 * and listing facts IH-FMC-BFV-12, -12N, -22, -22L, -OPS, -ACT.
 */
const ARTICLE: BlogArticleSeed = {
  slug: 'weco-butterfly-valves-tanks',
  title: 'Weco butterfly valves for mud and frac tanks: Model 12, 22L, seats and actuators',
  excerpt:
    'Weco butterfly valves are low-pressure isolation and flow-control valves for tank, suction and manifold lines, rated 175 psi in the standard range. This guide compares Models 12, 12N, 22 and 22L, then covers seats, operators, actuator selection and Cv.',
  categorySlug: 'frac-iron-flowline',
  authorSlug: 'ayush-bhatia',
  seoTitle: 'Weco Butterfly Valve Models 12, 22, 22L',
  seoDescription:
    'Compare Weco butterfly valve Models 12, 12N, 22 and 22L: body styles, sizes, 175 psi rating, seat materials, handles, gear operators and pneumatic actuators.',
  focusKeyword: 'weco butterfly valve',
  publishedAt: '2026-12-06T19:00:00.000Z',
  bodyBlocks: [
    {
      type: 'key_takeaways',
      items: [
        'Weco butterfly valves are rated up to 175 psi, with Model 12 in 14 and 16-inch at 150 psi; TechnipFMC says to consult the factory for 176 psi up to 285 psi.',
        'Four models: 12 (short-neck wafer), 12N (notched wafer for lightweight flanges, 2 to 6 inch), 22 (long-neck wafer) and 22L (long-neck lug, 2 to 24 inch).',
        'The ribbed seat face seals against the flanges, so no flange gaskets are used, and the valve can be reconditioned in the field with stock parts.',
        'Standard seat and O-ring are nitrile, rated −20 °F to 200 °F; other seats reach 300 °F.',
        'Every model takes a standard lever, a 10-position throttling handle, a gear operator or a pneumatic actuator.',
      ],
    },
    {
      type: 'lead',
      html: 'A frac or mud tank does not need 15,000 psi iron on its suction side. It needs a valve that opens and shuts reliably between standard flanges, handles water, mud and slurry, and can be repaired without taking the line apart. That is the job of the Weco® butterfly valve in <a href="/brands/technipfmc">TechnipFMC’s flowline range</a>. TechnipFMC describes it as dependable, economical flow control for general on/off and throttling service from 1 mm Hg absolute vacuum to full working pressure. This guide compares the four models and explains how to choose the seat and the operator. For the high-pressure side of the line, see <a href="/blog/lubricated-vs-non-lubricated-plug-valves">plug valves</a> instead. Weco is a registered trademark of TechnipFMC.',
    },
    { type: 'section_head', number: '/01', title: 'Model 12, 12N, 22 or 22L.', anchor: 'models' },
    {
      type: 'paragraph',
      html: 'The four models share the same disc, stem and seat design and differ in body. The choice depends on the flanges, the insulation and whether the valve must be bolted from one side.',
    },
    {
      type: 'comparison_table',
      caption: 'Weco butterfly valve models, with the standard part numbers TechnipFMC prints for 2-inch and 6-inch',
      columns: ['Model', 'Body', 'Sizes', 'Pressure', '2-inch P/N', '6-inch P/N'],
      rows: [
        { cells: ['12', 'Short neck, wafer; between ASME 125 or 150 flanges', '2 to 16 inch', '175 psi (14 and 16 inch: 150 psi)', '3227485', '3227493'] },
        { cells: ['12N', 'Short neck, notched wafer, for lightweight industrial flanges', '2 to 6 inch', '175 psi', '3229885', '3229888'] },
        { cells: ['22', 'Long neck, wafer; between ASME 125 or 150 flanges', '2 to 12 inch', '175 psi', '3225730', '3225735'] },
        { cells: ['22L', 'Long neck, lug; tapped lugs for independent upstream or downstream bolting', '2 to 24 inch', '175 psi', '3225748', '3225753'] },
      ],
    },
    {
      type: 'paragraph',
      html: 'Use the <a href="/p/technipfmc-weco-butterfly-valve-model-12-wafer">Model 12</a> where the space is tight and the line is not insulated. Choose the <a href="/p/technipfmc-weco-butterfly-valve-model-12n-notched">12N</a> only when the valve goes between lightweight industrial flanges; on standard ASME flanges use the 12 or 22. The long neck on the <a href="/p/technipfmc-weco-butterfly-valve-model-22-long-neck-wafer">Model 22</a> and the <a href="/p/technipfmc-weco-butterfly-valve-model-22l-lug">Model 22L</a> leaves room for pipe insulation. The 22L’s tapped lugs let you bolt each side independently, which helps when one side of the line is removed for maintenance. It is also the largest valve in the range, at 24 inch. The size lists are fuller than the table: each model has a standard part number for every size, including 2-1/2 inch, and the 22L continues to 14, 16, 18, 20 and 24 inch.',
    },
    { type: 'section_head', number: '/02', title: 'How the valve seals.', anchor: 'design' },
    {
      type: 'paragraph',
      html: 'TechnipFMC calls the design a triple seal. An O-ring, undersized stem holes in the seat and matching flats on the seat and disc hubs make three independent seals that keep the upper and lower stems away from the line fluid, so a standard stem material can be used. A hex drive moves the disc positively, so no pins, screws or bolts sit in the flow path. A dual stem with tangential pins centres the disc and gives equal sealing pressure through 360 degrees. The ribbed seat face seals against the pipe flange, so flange gaskets are not needed, and the whole valve can be reconditioned in the field with interchangeable stock parts.',
    },
    { type: 'section_head', number: '/03', title: 'Choosing the seat.', anchor: 'seats' },
    {
      type: 'paragraph',
      html: 'The standard build has a ductile iron body and disc, 410 stainless stems, a nitrile (Buna-N) seat and O-ring, and 302 stainless retainer pins. The body can instead be aluminium, steel or stainless steel; the disc can be aluminium, bronze, 316 stainless, Ryton®, Kynar®, Halar, PTFE-coated, nickel-plated or Hastelloy®; the stems can be 316 stainless. The seat is the choice that most often changes with the fluid.',
    },
    {
      type: 'comparison_table',
      caption: 'Butterfly valve seat temperature ranges published by TechnipFMC',
      columns: ['Seat', 'Temperature range'],
      rows: [
        { cells: ['Natural rubber', '−20 °F to 150 °F'] },
        { cells: ['Nitrile (standard)', '−20 °F to 200 °F'] },
        { cells: ['EPDM, Hypalon or PTFE', '−20 °F to 250 °F'] },
        { cells: ['Silicone rubber', '−20 °F to 300 °F'] },
        { cells: ['Fluoroelastomer', '−10 °F to 300 °F'] },
        { cells: ['Neoprene', '0 °F to 200 °F'] },
      ],
    },
    {
      type: 'paragraph',
      html: 'TechnipFMC says bodies, discs, stems and seats can be matched to temperature, fluid, concentration and flow. Tell us the fluid and the temperature and we confirm the seat before quoting. For cold-climate duty, every model has -LT part numbers, with pressure-containing parts Charpy tested at −40 °F; TechnipFMC marks some consult-factory, so we confirm availability. The suffix is explained in <a href="/blog/weco-part-number-decode">reading TechnipFMC part numbers</a>.',
    },
    { type: 'section_head', number: '/04', title: 'Handles, gear operators and actuators.', anchor: 'operators' },
    {
      type: 'paragraph',
      html: 'Every valve ships with a standard detent plate for on/off operation. The <a href="/p/technipfmc-weco-butterfly-valve-handles-gear-operators">operators listing</a> covers the options. The standard handle is a lever with a positive-stop gripper and locking lug that holds the valve fully open or fully closed. The throttling handle locks the disc in any of 10 positions and comes with its own detent plate, which replaces the standard one. Handles differ by model: one part number serves Models 12 and 12N and another Models 22 and 22L, in each size band, and the throttling handle fits all four. For a 2 to 3-inch valve the numbers are 3234078 (Models 12 and 12N), 3234092 (Models 22 and 22L) and 3235577 (throttling). Gear operators with a handwheel take 9.25 turns to open on 2 to 6-inch valves and 8.5 turns on 8 to 10-inch valves.',
    },
    {
      type: 'paragraph',
      html: 'For remote or fail-safe operation, the <a href="/p/technipfmc-weco-butterfly-valve-pneumatic-actuators">pneumatic actuators</a> are quarter-turn units, double-acting or spring-return. TechnipFMC sizes them from three torques: seating, bearing and dynamic. The published table adds seating and bearing torque, with a safety factor, and rises with valve size and line pressure.',
    },
    {
      type: 'comparison_table',
      caption: 'Seating plus bearing torque (inch-lb) and Cv at 90 degrees, selected sizes',
      columns: ['Valve size', 'Torque at 0 psi', 'Torque at 175 psi', 'Cv at 30°', 'Cv at 60°', 'Cv at 90°'],
      rows: [
        { cells: ['2"', '90', '100', '14.2', '70.6', '159'] },
        { cells: ['3"', '200', '230', '31.4', '156', '457'] },
        { cells: ['4"', '350', '430', '55.1', '274', '860'] },
        { cells: ['6"', '770', '1,035', '123', '610', '2,020'] },
        { cells: ['8"', '1,350', '1,975', '217', '1,080', '3,540'] },
        { cells: ['10"', '2,100', '3,300', '334', '1,660', '5,580'] },
        { cells: ['12"', '3,000', '5,000', '481', '2,390', '8,080'] },
      ],
    },
    {
      type: 'paragraph',
      html: 'Pick an actuator whose rated torque exceeds the figure for your size and maximum line pressure. TechnipFMC lists six double-acting models (330, 350, 550, 550A, 590 and 590A) and six spring-return models (332, 333, 354, 355, 596 and 597A). The 330 and 350 each rate 1,150 inch-lb, but the 330 needs 80 psi of air to reach it and the 350 only 30 psi; that is the practical difference when air supply is limited. Unusual conditions, such as seat swelling or seat hardening at low and high temperature, may need an extra safety factor. Dynamic torque is not usually a concern with resilient seats unless line velocity exceeds 20 ft/s, and TechnipFMC says to check at 80 degrees open for on/off use.',
    },
    { type: 'section_head', number: '/05', title: 'Sizing the valve for flow.', anchor: 'cv' },
    {
      type: 'paragraph',
      html: 'For water, flow follows Cv = Q × √(G / ΔP), with Q in gpm, ΔP in psi and G the specific gravity. TechnipFMC’s worked example is a 6-inch valve passing 500 gpm of water. Fully open it has a Cv of 2,020 and drops .061 psi; at 60 degrees open the Cv is 610 and the drop is .672 psi. The drop rises quickly as the disc closes, so size for the pressure drop you can afford at the working position, not only fully open. TechnipFMC’s Cv table covers all its resilient-seated butterfly valves, from 2 inch to 24 inch.',
    },
    {
      type: 'callout',
      tone: 'note',
      title: 'Not for the pressure side',
      body: 'The rating is 175 psi for all four models and 150 psi for Model 12 in 14 and 16 inch. TechnipFMC says to consult the factory for 176 psi up to 285 psi. Put butterfly valves on tank, suction and low-pressure manifold lines, and plug valves or check valves on the high-pressure iron.',
    },
    {
      type: 'category_link',
      slug: 'butterfly-valves',
      label: 'Butterfly valves',
      blurb: 'Weco Models 12, 12N, 22 and 22L with handles, gear operators and pneumatic actuators.',
    },
    {
      type: 'category_link',
      slug: 'oilfield-plug-valves',
      label: 'Oilfield plug valves',
      blurb: 'Weco ULT plug valves for high-pressure isolation on frac and cementing iron.',
    },
    {
      type: 'product_embed',
      heading: 'Weco butterfly valves and operators',
      skus: ['IH-FMC-BFV-12', 'IH-FMC-BFV-12N', 'IH-FMC-BFV-22', 'IH-FMC-BFV-22L', 'IH-FMC-BFV-OPS', 'IH-FMC-BFV-ACT'],
    },
    {
      type: 'faq_block',
      items: [
        {
          question: 'Do I need gaskets with a Weco butterfly valve?',
          answer: 'No. The ribbed seat face seals against the pipe flanges. TechnipFMC lists leak-proof installation without flange gaskets as a feature.',
        },
        {
          question: 'Can I fit another maker’s actuator?',
          answer: 'TechnipFMC states that every model and size can take Weco operators or actuators or those of other brands. A genuine Weco operator is a direct fit; for another brand, send us the mounting details.',
        },
        {
          question: 'What if the line pressure is above 175 psi?',
          answer: 'TechnipFMC says to consult the factory for 176 psi up to 285 psi. For higher pressures use a different valve type, such as a plug valve.',
        },
        {
          question: 'What do I send for a quotation?',
          answer: 'The model or part number, size, flange standard, fluid and temperature, operator (lever, throttling, gear or pneumatic) and, for an actuator, the maximum line pressure and the air supply.',
        },
      ],
    },
    {
      type: 'related_articles',
      slugs: ['weco-part-number-decode', 'low-temperature-flowline-lt', 'weco-ult-plug-valve', 'lubricated-vs-non-lubricated-plug-valves', 'flow-iron-explained'],
    },
    {
      type: 'cta_block',
      heading: 'Need butterfly valves for tank lines?',
      body: 'Send the model or part number, size, flange standard, fluid and temperature, and we confirm the Weco valve and the operator that goes with it.',
      quoteLabel: 'Ask for a quotation',
    },
  ],
}

export default ARTICLE
