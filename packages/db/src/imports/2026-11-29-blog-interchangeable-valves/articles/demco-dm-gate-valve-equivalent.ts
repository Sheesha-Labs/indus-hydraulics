import type { BlogArticleSeed } from '../shared'

/**
 * DEMCO DM-type gate valve equivalent: the O'Drill MCM DGV. Source: O'Drill MCM catalog DGV 2", 3" & 4"
 * (pp.1–4): parts tables, bodies, kits, testing, elastomers, warranty; odrillmcm.com valves page.
 * DEMCO facts are limited to what our DEMCO listings already state.
 */
const ARTICLE: BlogArticleSeed = {
  slug: 'demco-dm-gate-valve-equivalent',
  title: 'DEMCO DM gate valve equivalent: the O’Drill MCM DGV, part by part',
  excerpt:
    'The O’Drill MCM DGV is a mud gate valve built to the DEMCO DM design, in 2, 3 and 4 inch for 3,000 and 5,000 psi. Here is what interchanges, how the bodies, seats and kits are numbered, and when the genuine DEMCO valve is still the better buy.',
  categorySlug: 'interchangeable-oilfield-valves',
  authorSlug: 'ayush-bhatia',
  seoTitle: 'DEMCO DM Gate Valve Equivalent — DGV',
  seoDescription:
    'O’Drill MCM DGV gate valves, interchangeable with DEMCO DM: 2–4 in, 3,000 and 5,000 psi, bodies, seats, gates, stems and repair kits by part number.',
  focusKeyword: 'demco dm gate valve equivalent',
  publishedAt: '2026-11-29T15:00:00.000Z',
  bodyBlocks: [
    {
      type: 'direct_answer',
      question: 'Is there an equivalent to the DEMCO DM gate valve?',
      answer:
        'Yes. O’Drill MCM of Houston makes the DGV gate valve and states that its valves and parts are 100% interchangeable with the DEMCO DM type. Its catalogue covers the 2, 3 and 4-inch valves for 3,000 and 5,000 psi, with screwed, butt-weld and ring-joint flanged bodies, Buna-N or Viton seats, and minor and major repair kits.',
    },
    {
      type: 'key_takeaways',
      items: [
        'O’Drill MCM states its DGV valves and parts are 100% interchangeable with the DEMCO DM type. The catalogue covers 2 in, 3 in (catalogued 4 × 3) and 4 in (5 × 4), at 3,000 and 5,000 psi.',
        'Seats come in steel or 316 stainless with a Buna-N or Viton insert; gates in nickel-plated steel or 316 stainless; stems in 303 or 316 stainless.',
        'Every size and pressure has a 3-piece minor kit (bonnet seal, gate, seat) and an 8-piece major kit; the 4-inch 5,000 psi major kit has 10 pieces.',
        'Every DGV is hydrostatically tested after assembly, with zero leakage at body, stem seal and seat. O’Drill MCM makes no API monogram claim.',
        'Where the contract names DEMCO, buy DEMCO. Where it names a DM-type mud gate valve, the DGV is a fair alternative.',
      ],
    },
    {
      type: 'lead',
      html: 'The DEMCO DM is the mud gate valve most drilling contractors grew up with, and its parts are among the most re-ordered items on a rig. O’Drill MCM builds a valve to the same design and prints its own part numbers for every piece. This guide walks through the DGV range, how it maps onto a DM valve, and what to send to order. For the genuine valve’s numbering, see <a href="/blog/demco-dm-gate-valve-part-numbers">how DEMCO DM part numbers decode</a>; for every interchangeable range side by side, see <a href="/interchangeable-valves">interchangeable valves</a>.',
    },
    { type: 'section_head', number: '/01', title: 'What O’Drill MCM claims, and for which sizes.', anchor: 'claim' },
    {
      type: 'paragraph',
      html: 'The DGV catalogue is titled “100% interchangeable with DEMCO DM type”, and each page heads its table “Demco DM type — 100% interchangeable valves & parts”. It covers three seat-port sizes: the 2-inch at 3,000 and 5,000 psi, the 3-inch at 3,000 and 5,000 psi (catalogued as 4 × 3, a 4-inch body on a 3-inch port), and the 4-inch at 3,000 and 5,000 psi (5 × 4). O’Drill’s website also lists 2,000 and 7,500 psi and a 5-inch size; those are not in the catalogue tables, so we quote them on enquiry rather than list them.',
    },
    {
      type: 'paragraph',
      html: 'The valves are on our listings for the <a href="/p/odrill-mcm-dgv-gate-valve-2-inch-demco-dm-type">2-inch</a>, <a href="/p/odrill-mcm-dgv-gate-valve-3-inch-demco-dm-type">3-inch</a> and <a href="/p/odrill-mcm-dgv-gate-valve-4-inch-demco-dm-type">4-inch DGV</a>, each with every end connection as a row.',
    },
    { type: 'section_head', number: '/02', title: 'The body decides the end connection.', anchor: 'bodies' },
    {
      type: 'paragraph',
      html: 'As on a DM, the DGV body carries the end connection, so changing a screwed valve to a weld valve means changing the body. O’Drill MCM lists uncoated steel bodies with API line pipe thread (full port), butt weld in Sch. 80, XXH and 160, and ring-joint flanges. The 3 and 4-inch sizes add regular-port weld bodies (the larger end size), and the 4-inch 5,000 psi has two of them, 5 × 4 and 6 × 4.',
    },
    {
      type: 'comparison_table',
      caption: 'O’Drill MCM DGV bodies, 2-inch and 3-inch (uncoated steel)',
      columns: ['End connection', '2" 3,000', '2" 5,000', '3" 3,000', '3" 5,000'],
      rows: [
        { cells: ['LP thread, full port', '1285-020', '1271-030', '1281-030', '1987-030'] },
        { cells: ['Butt weld Sch. 80', '1307-120', '1309-130', '1767-130', '1266-130'] },
        { cells: ['Butt weld Sch. XXH', '1307-220', '1309-230', '1767-230', '1266-230'] },
        { cells: ['Butt weld Sch. 160', '1307-520', '1309-530', '1767-530', '1266-530'] },
        { cells: ['Flanged RTJ', '2039-120', '1510-230', '1455-130', '1511-230'] },
        { cells: ['Butt weld Sch. 80, regular port', '—', '—', '1282-130', '1267-130'] },
      ],
    },
    {
      type: 'callout',
      tone: 'warning',
      title: 'Replacing a body',
      body: 'O’Drill MCM requires a replacement body to be fitted with its four body studs, and the valve to be tested with the new body before use. Failure to test can lead to leakage, injury or damage.',
    },
    { type: 'section_head', number: '/03', title: 'Seats, gates and stems — the parts that wear.', anchor: 'wear-parts' },
    {
      type: 'paragraph',
      html: 'The seat is a steel or 316 stainless sleeve with an elastomer insert. The suffix tells you which: on the 2-inch, <strong>1876-021</strong> is steel with Buna-N, <strong>-022</strong> steel with Viton, <strong>-081</strong> stainless with Buna-N and <strong>-082</strong> stainless with Viton. The same suffixes run through the 3-inch (1878-) and 4-inch (2207-) seats. Gates follow the same idea: <strong>-002</strong> nickel-plated steel, <strong>-008</strong> 316 stainless (1887- on the 2-inch, 1886- on the 3-inch, 1926- on the 4-inch). Stems are 303 stainless (-002) or 316 (-008).',
    },
    {
      type: 'paragraph',
      html: 'Buna-N (nitrile) is O’Drill MCM’s basic seat elastomer, for petroleum, oils and gases. Viton resists mineral acids and hydrocarbons and suits high-temperature service, −10 °F to 400 °F. Every part, with the valves it fits, is on <a href="/p/odrill-mcm-dgv-gate-valve-spare-parts-demco-dm-type">DGV spare parts</a>.',
    },
    { type: 'section_head', number: '/04', title: 'Minor and major repair kits.', anchor: 'kits' },
    {
      type: 'comparison_table',
      caption: 'O’Drill MCM DGV repair kits',
      columns: ['Valve', 'Minor kit (3 pieces)', 'Major kit'],
      rows: [
        { cells: ['2" 3,000 psi', 'DGVRK230-102', 'DGVRK230-101 (8 pieces)'] },
        { cells: ['2" 5,000 psi', 'DGVRK250-102', 'DGVRK250-101 (8 pieces)'] },
        { cells: ['3" 3,000 psi', 'DGVRK330-102', 'DGVRK330-101 (8 pieces)'] },
        { cells: ['3" 5,000 psi', 'DGVRK350-102', 'DGVRK350-101 (8 pieces)'] },
        { cells: ['4" 3,000 psi', 'DGVRK430-102', 'DGVRK430-101 (8 pieces)'] },
        { cells: ['4" 5,000 psi', 'DGVRK450-102', 'DGVRK450-101 (10 pieces)'] },
      ],
    },
    {
      type: 'paragraph',
      html: 'The minor kit is the bonnet seal, the gate and the seat — the set that restores a valve that will not hold. The major kit adds the stem, the stem screw seal, the secondary seal, the retainer and the stem seal assembly. Kits ship in standard materials, with Viton and stainless upgrades on request. They are listed on <a href="/p/odrill-mcm-dgv-gate-valve-repair-kits-demco-dm-type">DGV repair kits</a>; the genuine kits are on <a href="/p/demco-dm-5000-gate-valve-repair-kit-2-inch">DEMCO DM 5000 repair kits</a>, and the <a href="/blog/mud-gate-valve-repair-kits">mud gate valve repair kit guide</a> explains when to use which.',
    },
    { type: 'section_head', number: '/05', title: 'DGV or genuine DEMCO?', anchor: 'choose' },
    {
      type: 'decision_tree',
      heading: 'Which valve to order',
      branches: [
        { condition: 'The contract or the rig’s approved-vendor list names DEMCO', outcome: 'Order the genuine DEMCO DM.', sku: 'IH-VAL-DM5000-2' },
        { condition: 'The specification asks for an API monogram or NACE conformance', outcome: 'Order the genuine valve: O’Drill MCM makes no API monogram or NACE claim.' },
        { condition: 'You need DM 7500 parts', outcome: 'Order DEMCO: the DGV catalogue covers 3,000 and 5,000 psi, and DM 7500 parts do not interchange with DM 5000 ones.', sku: 'IH-VAL-DM7500-2' },
        { condition: 'A DM-type 3,000 or 5,000 psi mud gate valve or its parts, priced against delivery', outcome: 'The O’Drill MCM DGV is a fair alternative.', sku: 'IH-ODM-DGV-2' },
      ],
    },
    {
      type: 'paragraph',
      html: 'We supply both, so a quotation can carry the genuine part and the equivalent side by side. The difference between DM 5000 and DM 7500 is in <a href="/blog/demco-dm-5000-vs-dm-7500-gate-valve">DEMCO DM 5000 vs DM 7500</a>.',
    },
    {
      type: 'product_embed',
      heading: 'O’Drill MCM DGV, DEMCO DM type',
      skus: ['IH-ODM-DGV-2', 'IH-ODM-DGV-3', 'IH-ODM-DGV-4', 'IH-ODM-DGV-KITS', 'IH-ODM-DGV-PARTS'],
    },
    {
      type: 'faq_block',
      items: [
        { question: 'Does a DGV seat fit a DEMCO DM valve?', answer: 'O’Drill MCM states its DGV valves and parts are 100% interchangeable with the DEMCO DM type. Match the seat-port size and pressure — for example the 2-inch seat 1876-021 for a 2-inch 3,000 or 5,000 psi valve — and send us the DEMCO number if you have it.' },
        { question: 'Why is the 3-inch called 4 × 3?', answer: 'O’Drill MCM catalogues the 3-inch DGV as a reduced-port valve on a 4-inch body, and the 4-inch as 5 × 4. The size you order by is the seat port.' },
        { question: 'Is the DGV tested?', answer: 'Yes. O’Drill MCM hydrostatically tests every gate valve after assembly, inspecting the body, stem seal and seat for zero leakage under pressure.' },
        { question: 'What warranty applies?', answer: 'O’Drill MCM warrants its drilling equipment products against defects in material and workmanship for one year from purchase.' },
      ],
    },
    { type: 'related_articles', slugs: ['demco-dm-gate-valve-part-numbers', 'mud-gate-valve-repair-kits', 'oteco-model-72-gate-valve-equivalent', 'interchangeable-oilfield-valves-buying-guide'] },
    {
      type: 'cta_block',
      heading: 'Quote both, choose once',
      body: 'Send the DEMCO DM number, or the size, pressure and end connection, and we quote the genuine DEMCO part and the O’Drill MCM DGV equivalent together.',
      quoteLabel: 'Ask for a quotation',
    },
  ],
}

export default ARTICLE
