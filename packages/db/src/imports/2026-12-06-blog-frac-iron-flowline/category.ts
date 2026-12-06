import type { BlogBlocksInput } from '@indus/domain'

/** The frac iron & flowline hub (2026-12-06): TechnipFMC Weco, Chiksan and Coflexip flowline equipment. */
export const FRAC_IRON_CATEGORY = {
  slug: 'frac-iron-flowline',
  name: 'Frac iron & flowline',
  description:
    'High-pressure flowline for fracturing, cementing, acidizing and well testing: wing unions and their figure numbers, swivel joints, pup joints, integral fittings, plug and check valves, low-temperature and sour gas iron, flow rates, inspection and flexible pipe.',
  heroCopy:
    'Flow iron fails at the joints, the bends and the mismatches. These guides explain how TechnipFMC Weco and Chiksan equipment is rated, how to choose and read it, and what to check before it goes back on a pad.',
  seoTitle: 'Frac iron and flowline guides',
  seoDescription:
    'Guides to frac iron and flowline: Weco union figures, Chiksan swivel styles, pup joints, ULT plug and check valves, -LT and sour gas iron, inspection.',
  focusKeyword: 'frac iron flowline',
  position: 28,
  bodyBlocks: [
    {
      type: 'direct_answer',
      question: 'What is frac iron?',
      answer:
        'The temporary high-pressure flowline between the pumps and the wellhead on a fracturing, cementing or testing job: wing unions, pup joints, swivel joints, integral fittings and plug and check valves, rated by union figure — 6,000 psi Figure 602 up to 20,000 psi Figure 2002.',
    },
    { type: 'category_link', slug: 'flow-iron-swivel-joints', label: 'Swivel joints', blurb: 'Chiksan Longsweep, TripleStep, 6,000 psi and sour gas swivels.' },
    { type: 'category_link', slug: 'flow-iron-pup-joints', label: 'Pup joints', blurb: 'Integral and NPS pup joints, Figure 602 to 2002, 2 to 20 ft.' },
    { type: 'category_link', slug: 'hammer-unions-standard-service', label: 'Wing unions', blurb: 'Weco Figure 100 to 2002 by size, with dimensions.' },
    {
      type: 'cta_block',
      heading: 'Pricing a frac or cementing spread?',
      body: 'Send the TechnipFMC part numbers or the iron list by size, figure and length and we quote the lot from Dubai.',
      quoteLabel: 'Ask for a quotation',
    },
  ] satisfies BlogBlocksInput,
}
