import type { BlogBlocksInput } from '@indus/domain'

/**
 * The interchangeable oilfield valves hub (2026-11-29).
 *
 * DEMCO, OTECO, Cameron, Retsco, Baker and Halliburton-type valves from O'Drill MCM, and how to buy
 * them against the genuine ranges. The slug is `INTERCHANGEABLE_BLOG_CATEGORY` in
 * `@indus/domain` — `/interchangeable-valves` lists this category's posts, so the two must match.
 */
export const INTERCHANGEABLE_VALVES_CATEGORY = {
  slug: 'interchangeable-oilfield-valves',
  name: 'Interchangeable oilfield valves',
  description:
    'DEMCO DM and OTECO Model 72-type gate valves, DEMCO and Cameron/OTECO-type shear relief valves, Cameron and Retsco Type B and C reset relief valves, Baker-type float valves, Halliburton-type plug valves and DEMCO NE-C-type butterfly valves: how the equivalents match the originals, part number by part number.',
  heroCopy:
    'An equivalent valve is only as good as its match to the original. These guides set the OEM numbers beside the interchangeable ones, explain what the maker actually claims, and say when the genuine valve is still the right buy.',
  seoTitle: 'Interchangeable oilfield valve guides',
  seoDescription:
    'Guides to DEMCO and OTECO-type interchangeable valves: gate, shear and reset relief, float and plug valves, with OEM part-number cross-references.',
  focusKeyword: 'demco equivalent valves',
  position: 26,
  bodyBlocks: [
    {
      type: 'direct_answer',
      question: 'What is an interchangeable oilfield valve?',
      answer:
        'A valve built to an established OEM design — a DEMCO DM gate valve, an OTECO Model 72, a Cameron Type B reset relief valve, a Baker float valve — so that it fits where the original fits and its parts swap with the original parts. The claim is the maker’s, family by family; check it against the specification before you buy.',
    },
    {
      type: 'comparison_table',
      caption: 'Which design each interchangeable range follows',
      columns: ['OEM design', 'Interchangeable range', 'Basis'],
      rows: [
        { cells: ['DEMCO DM gate valve', "O'Drill MCM DGV", '100% interchangeable, valves and parts'] },
        { cells: ["OTECO Model 72 / Cameron Type 'S' Flex-Seal", "O'Drill MCM GV", '100% interchangeable, valves and parts'] },
        { cells: ['DEMCO shear relief valve', "O'Drill MCM DRV", '100% interchangeable'] },
        { cells: ['OTECO / Cameron shear relief valve', "O'Drill MCM PRV", '100% interchangeable'] },
        { cells: ["Cameron / Retsco Type 'B' and 'C' reset relief", "O'Drill MCM Type B / C", 'Completely interchangeable, valves and parts'] },
        { cells: ['Baker Model F, G, GA float valve', "O'Drill MCM F / G / GA", '100% interchangeable, valves and parts'] },
        { cells: ['Halliburton plug valve', "O'Drill MCM plug valve", '100% interchangeable, valves and parts'] },
      ],
    },
    { type: 'category_link', slug: 'oilfield-gate-valves', label: 'Oilfield gate valves', blurb: 'DEMCO DM, OTECO Model 72 and the O’Drill MCM DGV and GV equivalents.' },
    { type: 'category_link', slug: 'oilfield-pressure-relief-valves', label: 'Pressure relief valves', blurb: 'Shear-pin and reset relief valves, genuine and interchangeable.' },
    { type: 'category_link', slug: 'oilfield-float-valves', label: 'Float valves', blurb: 'Plunger and flapper drill pipe float valves, kits and parts.' },
    {
      type: 'cta_block',
      heading: 'Matching an OEM number?',
      body: 'Send the DEMCO, OTECO, Cameron, Baker or Halliburton part number and we quote the genuine part and the interchangeable one side by side.',
      quoteLabel: 'Ask for a quotation',
    },
  ] satisfies BlogBlocksInput,
}
