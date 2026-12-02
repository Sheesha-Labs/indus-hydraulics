import type { BlogBlocksInput } from '@indus/domain'

/**
 * The press fittings and building services hub (2026-12-02): Viega press systems for gas, heating, chilled water,
 * fire protection, potable water and seawater, written for MEP and gas contractors in the UAE and the GCC.
 * Indus Hydraulics is an authorised Viega distributor; the catalogue is `data/catalogue-viega-*`.
 */
export const PRESS_FITTINGS_CATEGORY = {
  slug: 'building-services-press-fittings',
  name: 'Press fittings and building services',
  description:
    'Press fitting systems for building services: LPG and natural gas, heating, chilled water, fire protection, compressed air, potable water and seawater piping — how each Viega system works, which pipe and seal it takes, how to install and test it, and what the approvals mean on a GCC project.',
  heroCopy:
    'A pressed joint takes seconds, needs no hot work and is the same every time. These guides cover choosing the right press system for the pipe and the medium, installing it, testing it and getting it approved.',
  seoTitle: 'Press fitting guides for MEP contractors',
  seoDescription:
    'Guides to press fittings for building services: LPG and gas, chilled water, fire protection, potable water and seawater. Viega systems, tools and approvals.',
  focusKeyword: 'press fittings guide',
  position: 27,
  bodyBlocks: [
    {
      type: 'direct_answer',
      question: 'What is a press fitting?',
      answer:
        'A pipe fitting with a factory-fitted seal that is joined to the pipe by squeezing it with a battery press tool. The tool deforms the fitting and, on steel systems, a grip ring bites into the pipe, so the joint is made cold in seconds — no welding, threading or soldering. Each system is matched to one pipe material and one family of media by its seal.',
    },
    {
      type: 'comparison_table',
      caption: 'Viega press systems by pipe and medium',
      columns: ['Pipe', 'Medium', 'Viega system'],
      rows: [
        { cells: ['Carbon steel, inch (ASTM Sch 10–40)', 'LPG, natural gas, fuel oil', 'MegaPressG (HNBR, yellow)'] },
        { cells: ['Carbon steel', 'Heating, chilled water, compressed air, fire', 'Megapress / MegaPress (EPDM), Megapress S / MegaPress FKM'] },
        { cells: ['Copper', 'Potable water, heating', 'Profipress / ProPress (EPDM)'] },
        { cells: ['Copper', 'LPG, natural gas', 'Profipress G (HNBR)'] },
        { cells: ['Stainless steel', 'Potable water, fire protection, process', 'Sanpress Inox, MegaPress 316, ProPress 316'] },
        { cells: ['Multilayer / PEX', 'Potable water, heating', 'Raxofix, Smartpress, Sanfix Fosta, PureFlow'] },
        { cells: ['Copper-nickel', 'Seawater', 'Seapress, MegaPress CuNi'] },
      ],
    },
    { type: 'category_link', slug: 'gas-press-fittings', label: 'Gas press fittings', blurb: 'MegaPressG, Profipress G and Sanpress Inox G for LPG and natural gas.' },
    { type: 'category_link', slug: 'carbon-steel-press-fittings', label: 'Carbon steel press fittings', blurb: 'Megapress, MegaPress and Prestabo for heating, chilled water, air and fire.' },
    { type: 'category_link', slug: 'press-tools-jaws-rings', label: 'Press tools, jaws and rings', blurb: 'Pressgun 6 Plus, MegaPress jaws and rings, XL PressBooster.' },
    {
      type: 'cta_block',
      heading: 'Pricing a Viega bill of quantities?',
      body: 'Send the Viega part numbers or the sizes and fittings from your drawings, with the system and medium, and we quote with the Viega certificates your submittal needs.',
      quoteLabel: 'Ask for a quotation',
    },
  ] satisfies BlogBlocksInput,
}
