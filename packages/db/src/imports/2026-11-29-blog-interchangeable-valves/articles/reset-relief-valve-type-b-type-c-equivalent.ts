import type { BlogArticleSeed } from '../shared'

/**
 * Type B and C reset relief valves — Cameron and Retsco type — from O'Drill MCM. Sources: O'Drill MCM
 * catalog ORV 2" & 3" (Type B 2", Type B 3", Type C 3" parts lists, complete valves, kits, features,
 * ratings) and the 3" Type C 7,500 psi sheet; odrillmcm.com (NOV-style).
 */
const ARTICLE: BlogArticleSeed = {
  slug: 'reset-relief-valve-type-b-type-c-equivalent',
  title: 'Type B and Type C reset relief valves: Cameron and Retsco equivalents up to 7,500 psi',
  excerpt:
    'The Type B and Type C reset relief valve is the spring-loaded safety valve on most mud pumps. O’Drill MCM builds both, interchangeable with Cameron and Retsco valves and parts, from 400 to 7,500 psi. Here are the part numbers, set ranges, kits and the differences between B and C.',
  categorySlug: 'interchangeable-oilfield-valves',
  authorSlug: 'ayush-bhatia',
  seoTitle: 'Type B & C Reset Relief Valve Equivalent',
  seoDescription:
    'O’Drill MCM Type B and Type C reset relief valves, interchangeable with Cameron and Retsco: set ranges 400–7,500 psi, part numbers, repair kits, H2S service.',
  focusKeyword: 'type b reset relief valve',
  publishedAt: '2026-11-29T15:30:00.000Z',
  bodyBlocks: [
    {
      type: 'direct_answer',
      question: 'Is there an equivalent to the Cameron Type B reset relief valve?',
      answer:
        'Yes. O’Drill MCM makes 2 and 3-inch Type ‘B’ and 3-inch Type ‘C’ reset relief valves and states they are completely interchangeable with Cameron and Retsco Type ‘B’ and ‘C’ valves and parts; its website adds NOV-style valves. Set ranges run from 400–1,500 psi to 4,000–7,500 psi, and the valves are rated good for H2S service.',
    },
    {
      type: 'key_takeaways',
      items: [
        'Type ‘B’ is the threaded valve (2 or 3-inch LP); Type ‘C’ is the heavy-duty flanged-body version, with companion flanges or a 1002/1502 union end.',
        'Ratings: hydraulic 1,500–6,200 psi working pressure, gas 1,500–2,500 psi; the separate 3-inch Type ‘C’ 7,500 psi covers 4,000–7,500 psi.',
        'The setting changes by turning a nut and shows on a pointer; the valve resets in seconds with its handle and opens at any time with the release button.',
        'Supplied with data books, material certification and traceability; good for H2S service; DNV type approval available.',
        'Minor and major repair kits for each type: RRVRK2B, RRVRK3B and RRVRK3C.',
      ],
    },
    {
      type: 'lead',
      html: 'A reset relief valve protects a mud pump the way a shear valve does, but without the trip to the pin box: when it opens, a crew member pulls the handle and pumping resumes. The Type ‘B’ design is decades old and still the commonest on land rigs, which is why so many makers build to it. This article covers O’Drill MCM’s version — <a href="/p/odrill-mcm-type-b-reset-relief-valve-2-inch">2-inch Type B</a>, <a href="/p/odrill-mcm-type-b-reset-relief-valve-3-inch">3-inch Type B</a>, <a href="/p/odrill-mcm-type-c-reset-relief-valve-3-inch-flanged">3-inch Type C</a> and the <a href="/p/odrill-mcm-type-c-reset-relief-valve-3-inch-7500-psi">Type C 7,500 psi</a>. For shear-pin valves, see <a href="/blog/shear-relief-valve-demco-oteco-equivalents">DEMCO and OTECO shear relief valve equivalents</a>.',
    },
    { type: 'section_head', number: '/01', title: 'Complete valves and set ranges.', anchor: 'valves' },
    {
      type: 'comparison_table',
      caption: 'O’Drill MCM reset relief valves',
      columns: ['Valve', 'Part number', 'Set range', 'Ends'],
      rows: [
        { cells: ['2" Type B', '30400-03 / -01 / -02', '400–1,500 / 750–2,500 / 1,500–5,000 psi', '2" LP thread'] },
        { cells: ['2" Type B bonnet assembly', '30418-02', '1,500–5,000 psi', '—'] },
        { cells: ['3" Type B', '30825-03 / -01 / -02', '400–1,500 / 750–2,500 / 1,500–5,000 psi', '3" LP thread'] },
        { cells: ['3" Type B bonnet assembly', '30820-02', '1,500–5,000 psi', '—'] },
        { cells: ['3" Type C', '31862-01X to -04X', '400–1,500 up to 1,500–6,200 psi', 'X: 0 none, 1 companion, 2 M×F 1002/1502 union'] },
        { cells: ['3" Type C 7,500 psi', '31862-050 / -051 / -052 / -055', '4,000–7,500 psi', 'none / companion / 1502 / 1002 union'] },
      ],
    },
    {
      type: 'paragraph',
      html: 'The 6,200 psi Type C is 31862-04X; the generic sheet also lists 31862-05X for 4,000–7,500 psi, which the dedicated 7,500 psi sheet numbers as -050, -051, -052 (1502) and -055 (1002). Quote the 7,500 psi valve by those four numbers.',
    },
    { type: 'section_head', number: '/02', title: 'What the design gives you.', anchor: 'design' },
    {
      type: 'paragraph',
      html: 'O’Drill MCM lists the features the Type B is known for: it snaps fully open when the maximum setting is exceeded; the pressure rating changes by turning a nut; a pointer shows the setting; it resets within seconds with the reset handle; it can be opened at any time with the release button; and it is fully enclosed. The piston and main parts are 17-4 PH stainless and the seals are Hycar, kept out of the direct flow path for long life. It is designed primarily for drilling mud but works on any liquid or gas.',
    },
    {
      type: 'comparison_table',
      caption: 'Type B or Type C',
      columns: ['Feature', 'Type B', 'Type C'],
      rows: [
        { cells: ['Body', 'Threaded', 'Flanged body, heavy duty'] },
        { cells: ['Sizes', '2" and 3"', '3"'] },
        { cells: ['Ends', 'LP thread in and out', 'None, companion flanges, or M×F 1002 / 1502 union end'] },
        { cells: ['Upper set range', '1,500–5,000 psi', '1,500–6,200 psi; 4,000–7,500 psi in the 7,500 psi valve'] },
        { cells: ['Overall height', '16-5/8" (2"), 20-11/16" (3")', '25-5/8"'] },
      ],
    },
    { type: 'section_head', number: '/03', title: 'Kits and the parts that change.', anchor: 'kits' },
    {
      type: 'comparison_table',
      caption: 'O’Drill MCM repair kits',
      columns: ['Valve', 'Minor kit', 'Contents', 'Major kit', 'Adds'],
      rows: [
        { cells: ['2" Type B', 'RRVRK2B-102', 'Handle O-ring, cushion ring, gasket, outer seal', 'RRVRK2B-101', 'Piston, outer retainer, sub'] },
        { cells: ['3" Type B', 'RRVRK3B-102', 'Handle O-ring, cushion ring, inner seal, sub O-ring, outer seal', 'RRVRK3B-101', 'Piston, inner and outer retainers, sub'] },
        { cells: ['3" Type C', 'RRVRK3C-102', 'Cushion ring, inner seal, sub O-ring, outer seal, flange O-rings', 'RRVRK3C-101', 'Piston, inner and outer retainers, sub (the cushion ring is in the minor kit only)'] },
      ],
    },
    {
      type: 'paragraph',
      html: 'Most of the bonnet mechanism — the cover assembly 38159, bonnet sub assembly 38160, crank assembly 38161, reset springs 20791, release button 30396 and the 13229-series bearings — is common to every valve. The body, piston, sub, seals and cushion ring change with size and type, and the 7,500 psi valve has its own 75- prefixed parts: a 6-bolt body (75-31858) and bonnet (75-38160), load springs 75-20805-04 and 902640-series O-rings. Every part is on <a href="/p/odrill-mcm-reset-relief-valve-spare-parts">reset relief valve spare parts</a> and the kits on <a href="/p/odrill-mcm-reset-relief-valve-repair-kits">repair kits</a>. O’Drill MCM also rebuilds damaged Type B and C valves to as-new condition.',
    },
    {
      type: 'callout',
      tone: 'note',
      title: 'Load springs are chosen by setting',
      body: 'The load spring is listed as 20805-0X: the last digit depends on the set range. Send the complete valve number or the range and we match the spring.',
    },
    {
      type: 'paragraph',
      html: 'OTECO makes its own RRV, which it states takes Cameron Type A and B bonnet parts — see <a href="/p/oteco-reset-relief-valve-2-inch-5000-psi">OTECO RRV 2-inch</a>. All the reset and shear ranges are compared on <a href="/interchangeable-valves">interchangeable valves</a>.',
    },
    {
      type: 'product_embed',
      heading: 'O’Drill MCM reset relief valves',
      skus: ['IH-ODM-RRV-2B', 'IH-ODM-RRV-3B', 'IH-ODM-RRV-3C', 'IH-ODM-RRV-3C-7500', 'IH-ODM-RRV-KITS', 'IH-ODM-RRV-PARTS'],
    },
    {
      type: 'faq_block',
      items: [
        { question: 'Will O’Drill parts fit my Cameron Type B?', answer: 'O’Drill MCM states its reset relief valves are completely interchangeable with Cameron and Retsco Type ‘B’ and ‘C’ valves and parts. Match the size and type; the kit numbers above cover the wear parts.' },
        { question: 'Can it be used on gas?', answer: 'Yes, within 1,500–2,500 psi working pressure for gas; hydraulic use runs 1,500–6,200 psi (Type C 7,500 psi to 7,500).' },
        { question: 'Is it suitable for sour service?', answer: 'O’Drill MCM rates its reset relief valves good for H2S service, with DNV type approval available.' },
        { question: 'What documentation is supplied?', answer: 'Data books with material certification and traceability on every valve, according to O’Drill MCM.' },
      ],
    },
    { type: 'related_articles', slugs: ['shear-pin-vs-reset-relief-valve', 'shear-relief-valve-demco-oteco-equivalents', 'oilfield-pressure-relief-valves', 'interchangeable-oilfield-valves-buying-guide'] },
    {
      type: 'cta_block',
      heading: 'Replacing a Type B or C?',
      body: 'Send the Cameron or Retsco nameplate, or the size, type and set range, and we quote the O’Drill MCM valve, kit or part.',
      quoteLabel: 'Ask for a quotation',
    },
  ],
}

export default ARTICLE
