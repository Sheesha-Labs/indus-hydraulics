import type { BlogArticleSeed } from '../shared'

/**
 * Buying interchangeable oilfield valves: OEM vs equivalent, what to check, and the two ranges not covered
 * by the other five articles (Halliburton-type plug valves, DEMCO NE-C-type butterfly valves). Sources: all
 * nine O'Drill MCM brochures and odrillmcm.com (about, valves page, FAQ).
 */
const ARTICLE: BlogArticleSeed = {
  slug: 'interchangeable-oilfield-valves-buying-guide',
  title: 'Buying interchangeable oilfield valves: OEM or equivalent, and what to check first',
  excerpt:
    'DEMCO, OTECO, Cameron, Baker and Halliburton-type valves can save money and lead time, or they can fail an audit. A buyer’s checklist: what “100% interchangeable” covers, which documents to ask for, when to insist on the OEM, and how the plug and butterfly ranges fit in.',
  categorySlug: 'interchangeable-oilfield-valves',
  authorSlug: 'ayush-bhatia',
  seoTitle: 'Buying Interchangeable Oilfield Valves',
  seoDescription:
    'OEM or equivalent? A buyer’s checklist for DEMCO, OTECO, Cameron, Baker and Halliburton-type oilfield valves: claims, documents, specifications, part numbers.',
  focusKeyword: 'interchangeable oilfield valves',
  publishedAt: '2026-11-29T15:50:00.000Z',
  bodyBlocks: [
    {
      type: 'direct_answer',
      question: 'Should I buy an OEM valve or an interchangeable one?',
      answer:
        'Buy the OEM valve when the contract, the approved-vendor list or a warranty names the OEM, or when the specification asks for an API monogram or NACE conformance the equivalent does not claim. Where it names the design — a DM-type gate valve, a Type B reset relief valve, a Baker-type float valve — an interchangeable valve from a maker that states the interchange is a fair choice on price and delivery.',
    },
    {
      type: 'key_takeaways',
      items: [
        '“100% interchangeable” is the maker’s claim, family by family. Read which design each claim names before assuming it covers a related valve.',
        'Ask for what the maker actually provides: ISO 9001 certification, hydrostatic test, material certification and traceability, data books where offered.',
        'An API monogram or NACE requirement on the specification rules an equivalent out unless the maker claims it; O’Drill MCM claims neither.',
        'Order by the OEM part number. A maker that prints the OEM number beside its own removes most of the risk of a mismatched part.',
        'Do not mix designs: a DEMCO-type relief valve pin does not fit an OTECO-type valve, and DM 7500 parts do not fit a DM 5000.',
      ],
    },
    {
      type: 'lead',
      html: 'Interchangeable valves are an old part of the oilfield supply chain. When a design becomes the standard on rigs — the DEMCO DM gate valve, the OTECO Model 72, the Cameron Type B reset relief valve, the Baker float valve — other makers build to it, and buyers gain a second source. We supply both sides: genuine <a href="/brands/demco">DEMCO</a> and <a href="/brands/oteco">OTECO</a>, and the <a href="/brands/odrill-mcm">O’Drill MCM</a> ranges built to those designs. This is the checklist we use when a customer asks which to buy. Every range is on <a href="/interchangeable-valves">interchangeable valves</a>.',
    },
    { type: 'section_head', number: '/01', title: 'Read the claim, family by family.', anchor: 'claim' },
    {
      type: 'paragraph',
      html: 'O’Drill MCM, the Houston maker founded in 1982, prints a separate claim on each catalogue: its DGV gate valves are “100% interchangeable with DEMCO DM type”; its GV gate valves with “OTECO Model 72 and Cameron Flex Seal”; its DRV shear relief valves with DEMCO; its PRV shear relief valves with Cameron and OTECO; its Type B and C reset relief valves with Cameron and Retsco; its float valves with Baker; and its plug valves with Halliburton. Its website adds that the NE-C butterfly valve is interchangeable with the DEMCO NE-C style. Each claim covers that design and the sizes and pressures in that catalogue — not, for example, a DM 7500 when the catalogue lists 3,000 and 5,000 psi.',
    },
    {
      type: 'comparison_table',
      caption: 'O’Drill MCM ranges and the designs they follow',
      columns: ['Range', 'Follows', 'Sizes and pressures in the catalogue', 'Guide'],
      rows: [
        { cells: ['DGV gate valve', 'DEMCO DM', '2, 3, 4 in; 3,000 and 5,000 psi', 'DEMCO DM equivalent'] },
        { cells: ['GV gate valve', "OTECO Model 72, Cameron Type 'S' Flex-Seal", '2–5 in; 2,000–5,000 psi', 'Model 72 equivalent'] },
        { cells: ['DRV shear relief', 'DEMCO', '2 in 1,000–5,000; 3 in 4,000–7,500 psi', 'Shear relief equivalents'] },
        { cells: ['PRV shear relief', 'Cameron, OTECO', '2 in 125–5,000; 3 in 500–5,000 psi', 'Shear relief equivalents'] },
        { cells: ['Type B / C reset relief', 'Cameron, Retsco', '2 and 3 in; 400–7,500 psi', 'Type B and C equivalents'] },
        { cells: ['Float valve F / G / GA', 'Baker', '1R–6F', 'Baker float valve numbers'] },
        { cells: ['Plug valve', 'Halliburton', '1 and 2 in; 10,000 and 15,000 psi', 'This article'] },
        { cells: ['NE-C butterfly', 'DEMCO NE-C style', '2–12 in; 200 psi', 'This article'] },
      ],
    },
    { type: 'section_head', number: '/02', title: 'Ask for the documents the maker offers.', anchor: 'documents' },
    {
      type: 'paragraph',
      html: 'O’Drill MCM is ISO 9001:2015 certified. Its gate valves are hydrostatically tested after assembly with the body, stem seal and seat inspected for zero leakage; its Model 72-type parts come with material certification and traceability; its reset relief valves ship with data books, material certification and traceability, rated good for H2S, with DNV type approval available; and its plug valves are fully documented with data books. Each product carries a one-year warranty. It makes no API monogram or NACE claim, so where a specification calls for either, the OEM valve that carries it is the answer.',
    },
    {
      type: 'callout',
      tone: 'warning',
      title: 'Approved-vendor lists come first',
      body: 'Many operators in the Gulf buy valves only from makes on their approved-vendor list. Check the list before quoting an equivalent; where the OEM is listed and the equivalent is not, the decision is made.',
    },
    { type: 'section_head', number: '/03', title: 'Order by the OEM number.', anchor: 'numbers' },
    {
      type: 'paragraph',
      html: 'The safest interchangeable order is one placed against the OEM part number, matched by the maker. O’Drill MCM prints Baker numbers beside every float valve and kit, OTECO and Cameron numbers beside every PRV part, and Cameron numbers beside every Model 72-type part and valve. Our listings carry them in the size tables, and <a href="/interchangeable-valves#chart">the interchangeable part-number chart</a> collects them on one page. Where O’Drill prints its own number for a DEMCO-type part (the DGV seats, gates, stems and kits), match by size and pressure and send us the DEMCO number to confirm.',
    },
    { type: 'section_head', number: '/04', title: 'Halliburton-type plug valves.', anchor: 'plug' },
    {
      type: 'paragraph',
      html: 'O’Drill MCM makes a quarter-turn plug valve it states is 100% interchangeable with Halliburton plug valves and parts. The cavity is tapered so the sealing inserts seat evenly, and the valve is balanced for low operating torque. Complete valves are the 1-inch 10,000 psi with Fig. 1502 union ends (PVC110H5) and the 2-inch 10,000 psi with 1502 union (PVC210H5), LP thread female or male (PVC210LTF, PVC210LTM) or ring-joint flanged ends (PVC210RJ), plus a 2-inch 15,000 psi 1502 union valve (PVC215H5). Bodies and adjusting nuts are 4130/4140 forged alloy steel; plugs are 17-4 PH for standard service or K-500 Monel for H2S; seals Buna-N or Viton.',
    },
    {
      type: 'comparison_table',
      caption: 'Plug valve repair and seal kits, regular service',
      columns: ['Valve', 'Repair kit', 'Seal kit'],
      rows: [
        { cells: ['1"', 'K113', 'K111'] },
        { cells: ['2"', 'K295', 'K291'] },
      ],
    },
    {
      type: 'paragraph',
      html: 'The repair kit is the plug, two plug seals, the insert set, two insert O-rings and the adjusting nut O-ring; the seal kit drops the plug and inserts. Fit the plug seals with the metal backup ring next to the seal gland, facing away from the cavity, and lubricate with a heavy castor-oil based plug valve grease (O’Drill #2000). See the <a href="/p/odrill-mcm-plug-valve-halliburton-type-1-2-inch">O’Drill plug valves</a>, <a href="/p/odrill-mcm-plug-valve-repair-kits-parts-halliburton-type">kits and parts</a>, and <a href="/blog/lubricated-vs-non-lubricated-plug-valves">lubricated vs non-lubricated plug valves</a>.',
    },
    { type: 'section_head', number: '/05', title: 'DEMCO NE-C-type butterfly valves.', anchor: 'butterfly' },
    {
      type: 'paragraph',
      html: 'O’Drill MCM’s NE-C long-neck butterfly valve, which its website lists as interchangeable with the DEMCO NE-C style, is rated 200 psi in lug and wafer bodies, 2 to 12 inch. Its extended neck clears 2 inches of insulation on ASME Class 150 flanges. The NE-I (wafer and lug) and NE-D (wafer only) are short-neck valves for trucks, trailers, tanks and bulk handling; O’Drill uses DEMCO’s series names for them but publishes no interchange claim, so check face-to-face and top-works dimensions against the valve you have. Bodies are ductile iron; seats Buna-N, EPDM, Viton or PTFE. See <a href="/p/odrill-mcm-ne-c-long-neck-butterfly-valve">O’Drill NE-C</a> beside the genuine <a href="/p/demco-series-ne-c-general-purpose-butterfly-valve-2-12">DEMCO NE-C</a>, and <a href="/blog/demco-butterfly-valve-part-numbers">DEMCO butterfly valve part numbers</a>.',
    },
    {
      type: 'decision_tree',
      heading: 'OEM or interchangeable?',
      branches: [
        { condition: 'Contract, approved-vendor list or warranty names the OEM', outcome: 'Buy the OEM valve.' },
        { condition: 'Specification requires API monogram or NACE conformance', outcome: 'Buy the OEM valve that carries it.' },
        { condition: 'Specification names the design and the maker states the interchange for that size and pressure', outcome: 'An interchangeable valve is a fair choice — compare price and delivery.' },
        { condition: 'Rebuilding an installed valve with wear parts', outcome: 'Either; order against the OEM number so the parts match.' },
      ],
    },
    {
      type: 'faq_block',
      items: [
        { question: 'Are interchangeable valves lower quality?', answer: 'Not necessarily. Judge the maker on what it documents — ISO 9001 certification, testing, material traceability — and on the interchange it states. The difference that matters most is usually the specification, not the metal.' },
        { question: 'Can I mix OEM and interchangeable parts in one valve?', answer: 'Where the maker states its parts interchange with the OEM’s, yes. Check that the valve is not under an OEM warranty or certification that forbids it.' },
        { question: 'Do you supply both?', answer: 'Yes. We supply genuine DEMCO and OTECO — we are OTECO’s authorised distributor — and we are an authorised O’Drill MCM distributor, so we can quote both on one enquiry.' },
        { question: 'Why does O’Drill print the OEM numbers?', answer: 'For identification. DEMCO, OTECO, Cameron, Retsco, Baker and Halliburton are trademarks of their owners and O’Drill MCM states it is not affiliated with them; the numbers tell you which OEM part each O’Drill part replaces.' },
      ],
    },
    {
      type: 'related_articles',
      slugs: ['demco-dm-gate-valve-equivalent', 'oteco-model-72-gate-valve-equivalent', 'shear-relief-valve-demco-oteco-equivalents', 'reset-relief-valve-type-b-type-c-equivalent', 'baker-float-valve-equivalent-part-numbers'],
    },
    {
      type: 'cta_block',
      heading: 'Two quotes, one enquiry',
      body: 'Send the OEM part number or the valve details and we quote the genuine valve and the interchangeable one side by side, with lead times from Dubai.',
      quoteLabel: 'Ask for a quotation',
    },
  ],
}

export default ARTICLE
