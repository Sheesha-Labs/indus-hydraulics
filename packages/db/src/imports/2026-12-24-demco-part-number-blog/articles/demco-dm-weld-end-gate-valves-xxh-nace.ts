import type { BlogArticleSeed } from '../shared'

/**
 * The nine DM 5000 and DM 7500 valves we list by full part number. Sources: the DEMCO part-number
 * listings and master data (pipe bore table from the catalogue general page).
 */
const ARTICLE: BlogArticleSeed = {
  slug: 'demco-dm-weld-end-gate-valves-xxh-nace',
  title: 'DEMCO weld end gate valves: XXH, Sch 160 and NACE part numbers',
  excerpt:
    'Nine DEMCO DM gate valve part numbers compared: XXH and Sch 160 weld ends, the flanged 2 in, 5 × 4 valves, what each digit means, end-to-end lengths and weights, NACE MR0175 mud service, welding precautions and the repair kit for each.',
  categorySlug: 'oilfield-pressure-control',
  authorSlug: 'ayush-bhatia',
  seoTitle: 'DEMCO Weld End Gate Valve: XXH and NACE Numbers',
  seoDescription:
    'DEMCO weld end gate valve part numbers: DM 5000 and DM 7500, XXH and Sch 160 ends, weights, lengths, NACE service and repair kits.',
  focusKeyword: 'demco weld end gate valve',
  publishedAt: '2026-12-24T09:40:00.000Z',
  bodyBlocks: [
    {
      type: 'direct_answer',
      question: 'Which DEMCO weld end gate valve part number do I need?',
      answer:
        'Choose pressure, then seat port, then pipe wall. DM 5000 valves are J024929, J025119, J025206 and J025118 based; DM 7500 valves are J025088, J025299 and J025102 based. XXH (also written XXS) and Sch 160 are different walls, so state the mating pipe schedule.',
    },
    {
      type: 'key_takeaways',
      items: [
        'Pressure rating comes first: 5,000 psi (DM 5000) and 7,500 psi (DM 7500) valves take different parts.',
        'XXH and XXS name the same double-extra-heavy wall. Sch 160 is a thinner wall with a larger bore.',
        'A 5 × 4 valve has 5 in pipe ends on a 4 in seat port and takes the 4 in kits.',
        'The DM valve conforms to NACE MR0175. It is hydrotested to API Spec 6A testing requirements, not API monogrammed.',
        'Protect the elastomer seat and seals from welding heat, and follow your own welding procedure.',
      ],
    },
    {
      type: 'lead',
      html: 'A weld end valve is welded into the line, so a wrong schedule or port is found late and costs a cut-out. Check the number against the pipe before the valve leaves the store. Below are the nine DM gate valves we list by full part number: eight weld end valves and one flanged 2 in that is often ordered with them.',
    },

    { type: 'section_head', number: '/01', title: 'The nine part numbers.', anchor: 'numbers' },
    {
      type: 'paragraph',
      html: 'The DM 5000 numbers are <a href="/p/demco-j024929-2582110-dm-5000-gate-valve-2-inch-xxh-weld">J024929-2582110</a> (2 in XXH), <a href="/p/demco-j024929-2782110-dm-5000-gate-valve-2-inch-rtj-flanged">J024929-2782110</a> (2 in flanged), <a href="/p/demco-j025119-2582110-dm-5000-gate-valve-3-inch-xxh-weld">J025119-2582110</a> (3 in XXH), <a href="/p/demco-j025119-5582110-dm-5000-gate-valve-3-inch-sch-160-weld">J025119-5582110</a> (3 in Sch 160), <a href="/p/demco-j025206-2582110-dm-5000-gate-valve-4-inch-xxh-weld">J025206-2582110</a> (4 in XXH) and <a href="/p/demco-j025118-2582110-dm-5000-gate-valve-5x4-inch-xxh-weld">J025118-2582110</a> (5 × 4 in XXH).',
    },
    {
      type: 'paragraph',
      html: 'The DM 7500 numbers are <a href="/p/demco-j025088-2572140-dm-7500-gate-valve-2-inch-xxh-weld">J025088-2572140</a> (2 in XXH), <a href="/p/demco-j025299-2572140-dm-7500-gate-valve-3-inch-xxh-weld">J025299-2572140</a> (3 in XXH) and <a href="/p/demco-j025102-3572140-dm-7500-gate-valve-5x4-inch-xxh-weld">J025102-3572140</a> (5 × 4 in XXH). J024929-2782110 and J025118-2582110 are offered ex-stock Dubai, subject to prior sale. The other seven are quoted on enquiry.',
    },
    {
      type: 'comparison_table',
      caption: 'End-to-end length, weight and handle turns',
      columns: ['Part number', 'Ends', 'End to end', 'Weight', 'Turns', 'Height, centre to top'],
      rows: [
        { cells: ['J024929-2582110', '2 in XXH', '9.00 in (229 mm)', '58 lb (26 kg)', '10.2', '13.00 in'] },
        { cells: ['J024929-2782110', '2 in 5,000 psi RTJ flange', '12.12 in (308 mm)', '103 lb (47 kg)', '10.2', '13.00 in'] },
        { cells: ['J025119-2582110', '3 in XXH', '11.00 in (279 mm)', '158 lb (72 kg)', '11.0', '18.00 in'] },
        { cells: ['J025119-5582110', '3 in Sch 160', '11.00 in (279 mm)', '158 lb (72 kg)', '11.0', '18.00 in'] },
        { cells: ['J025206-2582110', '4 in XXH', '13.00 in (330 mm)', '236 lb (107 kg)', '22.9', '24.57 in'] },
        { cells: ['J025118-2582110', '5 in XXH (5 × 4)', '13.00 in (330 mm)', '236 lb (107 kg)', '22.9', '24.57 in'] },
        { cells: ['J025088-2572140', '2 in XXH', '9.00 in (229 mm)', '83 lb (38 kg)', '8.6', '13.04 in'] },
        { cells: ['J025299-2572140', '3 in XXH', '13.00 in (330 mm)', '185 lb (84 kg)', '16.0', '20.48 in'] },
        { cells: ['J025102-3572140', '5 in XXH (5 × 4)', '16.00 in (406 mm)', '281 lb (127 kg)', '21.3', '27.53 in'] },
      ],
    },
    {
      type: 'paragraph',
      html: 'Note that the DM 5000 and DM 7500 2 in weld valves are both 9.00 in end to end but differ in weight. Length alone does not identify the pressure rating. Read the body and the nameplate.',
    },

    {
      type: 'paragraph',
      html: 'All nine are slab gate valves with an elastomer seat for mud service. The handwheel diameter is 14.00 in on the 2 in valves, 19.00 in on the 3 in DM 5000, 23.00 in on the 4 in DM 5000 and 24.00 in on the 3 in and 5 × 4 DM 7500. Allow for that and for the open height when you set the valve in a manifold, especially where two valves sit side by side.',
    },
    { type: 'section_head', number: '/02', title: 'XXH, Sch 160 and 5 × 4.', anchor: 'walls' },
    {
      type: 'paragraph',
      html: 'XXH is written XXS on many enquiries; both mean the double-extra-heavy wall. Sch 160 shares the outside diameter but has a thinner wall, so the bores do not match. Weld a Sch 160 end to XXH pipe and you have a step in the bore and a mismatched joint. Check the pipe tally before you choose.',
    },
    {
      type: 'comparison_table',
      caption: 'Pipe outside and inside diameters, inches',
      columns: ['Nominal size', 'Outside diameter', 'Sch 160 bore', 'XXH bore'],
      rows: [
        { cells: ['2 in', '2.375', '1.687', '1.503'] },
        { cells: ['3 in', '3.500', '2.624', '2.300'] },
        { cells: ['4 in', '4.500', '3.438', '3.152'] },
        { cells: ['5 in', '5.563', '4.313', '4.063'] },
      ],
    },
    {
      type: 'paragraph',
      html: 'The 5 × 4 valves are J025118-2582110 and J025102-3572140: 5 in nominal pipe ends on a 4 in seat port. They take 4 in internals, not 5-1/8 in. On base J025102 there is also a different weld preparation, end code 4, at 5.81 in OD × 4.06 in ID, so do not assume every J025102 valve has 5 in XXH ends. The DM 5000 4 in seat port also comes with 6 in nominal weld ends on base J025220.',
    },

    { type: 'section_head', number: '/03', title: 'Reading the suffix.', anchor: 'suffix' },
    {
      type: 'paragraph',
      html: 'The seven digits after the dash run: end connection, body, stem, gate, seat, elastomer, ring-groove inlay. Among these numbers the first digit reads 2 for XXH on every weld valve except J025102, where 3 means 5 in XXH, and 5 means Sch 160 on J025119. It reads 2 again for the 5,000 psi flange on J024929-2782110, so always read it with the second digit: 5 is a weld body, 7 is a flanged body.',
    },
    {
      type: 'comparison_table',
      caption: 'Trim digits (positions 3 to 7)',
      columns: ['Family', 'Digits', 'Stem', 'Gate', 'Seat', 'Elastomer', 'Inlay'],
      rows: [
        { cells: ['DM 5000', '82110', '316 SS', '41XX, electroless nickel plated', '1045 insert', 'Buna-N', 'None'] },
        { cells: ['DM 7500', '72140', '410 SS', '41XX, QPQ nitrided', '410 SS ring', 'HNBR', 'None'] },
      ],
    },
    {
      type: 'paragraph',
      html: 'Buna-N is listed from −10 to 200 °F (−23 to 93 °C) and HNBR from −20 to 250 °F (−29 to 121 °C). For the code tables by size, see <a href="/blog/demco-dm-gate-valve-part-numbers">reading a DM assembly number</a>, and for the two families, <a href="/blog/demco-dm-5000-vs-dm-7500-gate-valve">DM 5000 vs DM 7500</a>.',
    },

    { type: 'section_head', number: '/04', title: 'Mud service and NACE.', anchor: 'nace' },
    {
      type: 'paragraph',
      html: 'The catalogue uses for these valves are drilling standpipe manifolds, pump manifold block valves, high-pressure mud mixing lines and high-pressure drilling system block valves. The DM valve conforms to NACE MR0175, ABS and DNV, so it is suited to sour mud service within NACE limits. Each valve is hydrotested to API Spec 6A testing requirements, not API monogrammed. If a project specification calls for a monogrammed valve, this is not that valve.',
    },
    {
      type: 'paragraph',
      html: 'Body materials differ: ASTM A105 on the 2 in DM 5000 weld valve, ASTM A487 Gr 4 Class A on the 2 in flanged body, and A487 Gr 4 Class D on the 3 in and 4 in DM 5000 and the 3 in and 5 × 4 DM 7500. DM 7500 Group 1 testing is a shell test at 11,250 psi and a seat test at 7,500 psi. Groups 2 and 3 carry other base numbers, so state the group on the order.',
    },

    {
      type: 'paragraph',
      html: 'The DM 7500 testing groups change what comes with the valve. Group 1 is the basic shell and seat test with traceability on body and bonnet. Group 2 adds charted holds, a low-pressure seat test, traceability and impact testing on stem and bolting too, and surface NDE. Group 3 adds volumetric NDE on body and bonnet. The three DM 7500 numbers listed here are Group 1.',
    },
    { type: 'section_head', number: '/05', title: 'Welding and the flanged option.', anchor: 'welding' },
    {
      type: 'callout',
      tone: 'warning',
      title: 'Protect the seat during welding.',
      body: 'The DM seat and seals are elastomer. Remove them or protect them from welding heat, and follow the maker procedure and your own welding procedure specification. State the schedule of the mating pipe on the order.',
    },
    {
      type: 'paragraph',
      html: 'Where welding is not wanted, J024929-2782110 is a 2 in flanged valve with an R-24 ring joint, 8.50 in (216 mm) flange OD and 8 × 7/8 in bolts. It is also the DM 5000 worked example printed in the maker catalogue. It is 3.12 in longer end to end than the weld end version, so it is not a straight swap in an existing spool.',
    },

    { type: 'section_head', number: '/06', title: 'Old numbers and repair kits.', anchor: 'kits' },
    {
      type: 'paragraph',
      html: 'Older requisitions may show J025089-2572140 for the 3 in XXH weld valve; we quote it as J025299-2572140 after confirming the nameplate and size. J025100-4572140 is checked against the pipe size and quoted as J025102-3572140 where the ends are 5 in XXH.',
    },
    {
      type: 'comparison_table',
      caption: 'Repair kits for each valve',
      columns: ['Valve', 'Minor kit', 'Major kit'],
      rows: [
        { cells: ['J024929-2582110 and -2782110', 'J025216-01221', 'J025216-11221'] },
        { cells: ['J025119-2582110 and -5582110', 'J025216-02221', 'J025216-12221'] },
        { cells: ['J025206-2582110 and J025118-2582110', 'J025216-04221', 'J025216-14221'] },
        { cells: ['J025088-2572140', 'J025177-00274', 'J025177-10274'] },
        { cells: ['J025299-2572140', 'J025177-00374', 'J025177-11374'] },
        { cells: ['J025102-3572140', 'J025177-00474', 'J025177-10474'] },
      ],
    },
    {
      type: 'paragraph',
      html: 'Kit contents are set out in <a href="/blog/demco-dm-7500-major-repair-kit-part-numbers">the DM 7500 major kit article</a> and <a href="/blog/mud-gate-valve-repair-kits">mud gate valve repair kits</a>. To order a valve, send the part number, mating pipe size and schedule, testing group and service. We will check the digits and quote from Dubai.',
    },
    {
      type: 'paragraph',
      html: 'Before you release the order, run five checks. Is the pressure rating on the drawing 5,000 or 7,500 psi? Is the mating pipe XXH or Sch 160, and what size? Is the seat port 4 in on a 5 in line? Is the mud compatible with Buna-N or HNBR at your temperature? Does the specification ask for an API monogram? If the last answer is yes, raise it with us before anything else.',
    },
    {
      type: 'faq_block',
      heading: 'Common questions',
      items: [
        {
          question: 'Is XXH the same as XXS?',
          answer: 'Yes. Both name the double-extra-heavy pipe wall.',
        },
        {
          question: 'Can a Sch 160 end valve be welded to XXH pipe?',
          answer:
            'The bores differ, for example 2.624 in against 2.300 in at 3 in. Order the end to match the pipe: J025119-5582110 for Sch 160 and J025119-2582110 for XXH.',
        },
        {
          question: 'What does 5 × 4 mean on a DEMCO gate valve?',
          answer: 'Pipe ends of 5 in nominal size on a 4 in seat port. Use 4 in repair kits.',
        },
        {
          question: 'Are these valves NACE compliant?',
          answer: 'The DM valve conforms to NACE MR0175. It is not API monogrammed.',
        },
        {
          question: 'Which weld end numbers are held in Dubai?',
          answer: 'J025118-2582110 is offered ex-stock Dubai, subject to prior sale, as is the flanged J024929-2782110. The others are quoted on enquiry.',
        },
      ],
    },
    {
      type: 'product_embed',
      heading: 'DM 5000 valves',
      skus: [
        'IH-DEMCO-J024929-2582110',
        'IH-DEMCO-J024929-2782110',
        'IH-DEMCO-J025119-2582110',
        'IH-DEMCO-J025119-5582110',
        'IH-DEMCO-J025206-2582110',
        'IH-DEMCO-J025118-2582110',
      ],
    },
    {
      type: 'product_embed',
      heading: 'DM 7500 valves',
      skus: ['IH-DEMCO-J025088-2572140', 'IH-DEMCO-J025299-2572140', 'IH-DEMCO-J025102-3572140'],
    },
    {
      type: 'category_link',
      slug: 'oilfield-gate-valves',
      label: 'Oilfield gate valves',
      blurb: 'DEMCO Series DM gate valves listed by full assembly number.',
    },
    {
      type: 'related_articles',
      slugs: [
        'demco-dm-gate-valve-part-numbers',
        'demco-dm-5000-vs-dm-7500-gate-valve',
        'demco-dm-7500-major-repair-kit-part-numbers',
        'mud-gate-valve-repair-kits',
      ],
    },
    {
      type: 'cta_block',
      heading: 'Matching a valve to your pipe?',
      body: 'Send the part number or the pipe size, schedule and pressure. We will check it and quote from Dubai.',
      quoteLabel: 'Request a quote',
    },
  ],
}

export default ARTICLE
