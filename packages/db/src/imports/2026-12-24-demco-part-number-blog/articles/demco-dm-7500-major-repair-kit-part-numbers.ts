import type { BlogArticleSeed } from '../shared'

/**
 * DM 7500 major repair kits component by component, with the DM 5000 kits we list.
 * Sources: the 64 DEMCO part-number listings (kit contents as marked in the maker catalogue parts
 * lists) and the DEMCO master data.
 */
const KIT2 = '<a href="/p/demco-j025177-10274-dm-7500-major-repair-kit-2-inch">J025177-10274</a>'
const KIT3 = '<a href="/p/demco-j025177-11374-dm-7500-major-repair-kit-3-inch">J025177-11374</a>'
const KIT4 = '<a href="/p/demco-j025177-10474-dm-7500-major-repair-kit-4-inch">J025177-10474</a>'
const KIT5 = '<a href="/p/demco-j025177-10574-dm-7500-major-repair-kit-5-1-8-inch">J025177-10574</a>'

const ARTICLE: BlogArticleSeed = {
  slug: 'demco-dm-7500-major-repair-kit-part-numbers',
  title: 'DEMCO DM 7500 major repair kit: part numbers and contents by size',
  excerpt:
    'What is inside DEMCO DM 7500 major repair kits J025177-10274, -11374, -10474 and -10574, component by component, how they differ from the minor kits, how to pick by seat port, and what sits in the DM 5000 kits J025216-01221, -04221 and -14221.',
  categorySlug: 'oilfield-pressure-control',
  authorSlug: 'ayush-bhatia',
  seoTitle: 'DEMCO DM 7500 Major Repair Kit: Parts by Size',
  seoDescription:
    'DEMCO DM 7500 major repair kit contents by size: J025177-10274, -11374, -10474 and -10574, with minor kit differences and DM 5000 kits.',
  focusKeyword: 'demco dm 7500 major repair kit',
  publishedAt: '2026-12-24T09:00:00.000Z',
  bodyBlocks: [
    {
      type: 'direct_answer',
      question: 'Which DEMCO DM 7500 major repair kit do I need?',
      answer:
        'Choose by seat port: J025177-10274 for 2 in, J025177-11374 for 3 in, J025177-10474 for 4 in and J025177-10574 for 5-1/8 in. A 5 × 4 valve takes the 4 in kit. All four are listed for trim J0XXXXX-XX72140 with HNBR seals.',
    },
    {
      type: 'key_takeaways',
      items: [
        'Seat port picks the kit, not pipe size. A 5 × 4 valve takes J025177-10474.',
        'The 3 in major kit is J025177-11374. The 2015 edition printed J025177-10374, so old requisitions may show that number.',
        'A major kit adds the stem, stem screw, stem seal assembly, secondary and housing seals, and thrust bearings and washers on 3 in and larger.',
        'The last five digits of the assembly number should read 72140. An FKM valve needs FKM parts, not these kits.',
        'DM 5000 kits are a separate J025216 series. DM 5000 and DM 7500 parts never interchange, apart from the few numbers listed for both.',
      ],
    },
    {
      type: 'lead',
      html: 'You have a DM 7500 gate valve on the bench and a purchase request that says “major kit”. The number depends on one measurement, the seat port, and one check, the trim digits on the nameplate. This article lists what is in each kit, part by part, so a storeman can check a box against a list. For the wider picture across minor, major and DMA kits, see <a href="/blog/mud-gate-valve-repair-kits">mud gate valve repair kits</a>.',
    },

    { type: 'section_head', number: '/01', title: 'Pick by seat port.', anchor: 'seat-port' },
    {
      type: 'paragraph',
      html: `The four major kits are ${KIT2} for a 2 in seat port, ${KIT3} for 3 in, ${KIT4} for 4 in and ${KIT5} for 5-1/8 in. All are quoted from Dubai on enquiry. Each serves all three testing groups of its size, because the groups differ in testing and traceability and carry their own valve base numbers.`,
    },
    {
      type: 'comparison_table',
      caption: 'DM 7500 major kits by seat port and valve base number',
      columns: ['Seat port', 'Major kit', 'Minor kit', 'Valve bases (Groups 1, 2, 3)', 'Handle turns'],
      rows: [
        { cells: ['2 in', 'J025177-10274', 'J025177-00274', 'J025088, J025103, J025104', '8.6'] },
        { cells: ['3 in', 'J025177-11374', 'J025177-00374', 'J025299, J025300, J025301', '16.0'] },
        { cells: ['4 in', 'J025177-10474', 'J025177-00474', 'J025102, J025107, J025108', '21.3'] },
        { cells: ['5-1/8 in', 'J025177-10574', 'J025177-00574', 'J025090, J025109, J025110', '27.8'] },
      ],
    },
    {
      type: 'callout',
      tone: 'warning',
      title: 'The 5 × 4 trap.',
      body: 'A 5 × 4 valve has 5 in pipe ends on a 4 in seat port. It takes the 4 in kit, J025177-10474, not the 5-1/8 in kit. Read the base number: J025102 is a 4 in seat port valve whatever the pipe it welds to.',
    },
    {
      type: 'paragraph',
      html: 'The valve <a href="/p/demco-j025102-3572140-dm-7500-gate-valve-5x4-inch-xxh-weld">J025102-3572140</a> is the usual example: 5.00 in XXH weld ends, 4 in seat port, 4 in kit. Order from the 5 in pipe size and you receive a kit whose seat, gate and O-rings do not fit.',
    },

    { type: 'section_head', number: '/02', title: 'What is in each major kit.', anchor: 'contents' },
    {
      type: 'paragraph',
      html: 'The table gives component numbers as marked in the maker catalogue parts list. Where a quantity is shown, it is per valve. We confirm kit contents line by line when we quote.',
    },
    {
      type: 'comparison_table',
      caption: 'Contents of the DM 7500 major kits (HNBR trim). The second column shows whether the minor kit also carries the part',
      columns: ['Component', 'In minor kit', '2 in (-10274)', '3 in (-11374)', '4 in (-10474)', '5-1/8 in (-10574)'],
      rows: [
        { cells: ['Gate, 41XX QPQ', 'Yes', '2171111-01', '2171112-01', '2171267-01', '2171108-01'] },
        { cells: ['Gate clip, 3XX SS', 'Yes', 'M450480', 'M450505', 'M450505', 'M451649'] },
        { cells: ['Seat assembly, HNBR', 'Yes', '2139742-01', '2139744-01', '2139746-01', '2139748-01'] },
        { cells: ['Wear ring (2), 41XX QPQ', 'Yes', 'M452267', 'M452571', 'M452290', 'M452619'] },
        { cells: ['Wear ring seal (2), HNBR', 'Yes, except 5-1/8 in', '2712425-03', '2712783-03', '2712787-04', '2726268-02'] },
        { cells: ['Bonnet seal, HNBR', 'Yes', '2712425-60', '2712787-07', '2712426-11', '2712425-78'] },
        { cells: ['Secondary seal, HNBR', 'No', '2712425-13', '2712425-01', '2726268-01', '2712425-12'] },
        { cells: ['Housing seal', 'No', 'J005526-224', 'J005526-224', 'J005526-228', 'Rod wiper 2726191-02-95'] },
        { cells: ['Stem, 410 SS', 'No', 'J024983-107', '213597-01', '2140684-01', 'J024943-107'] },
        { cells: ['Stem screw', 'No', 'J001913', '213600-01', 'J019159', 'J023415'] },
        { cells: ['Stem seal assembly with bushing', 'No', 'JN23231-008', 'JN01951-008', 'JN15853-008', 'JN16995-008'] },
        { cells: ['Thrust needle bearing (2)', 'No', 'None', '50315432', 'J050911-005', 'J050911-009'] },
        { cells: ['Thrust washer (4)', 'No', 'None', '50315409', 'J050911-006', 'J050911-010'] },
      ],
    },
    {
      type: 'paragraph',
      html: 'Several of these parts are also listed singly. For the 3 in: <a href="/p/demco-2171112-01-gate-3-inch-dm-7500">gate 2171112-01</a>, <a href="/p/demco-m450505-gate-clip-3-4-inch-dm-7500">gate clip M450505</a>, <a href="/p/demco-2139744-01-seat-assembly-3-inch-dm-7500-hnbr">seat assembly 2139744-01</a> and <a href="/p/demco-jn01951-008-stem-seal-assembly-hnbr">stem seal JN01951-008</a>. For the 4 in: <a href="/p/demco-2171267-01-gate-4-inch-dm-7500">gate 2171267-01</a>, <a href="/p/demco-2139746-01-seat-assembly-4-inch-dm-7500-hnbr">seat assembly 2139746-01</a>, <a href="/p/demco-m452290-wear-ring-4-inch-dm-7500">wear ring M452290</a> and <a href="/p/demco-2140684-01-stem-4-inch-dm-7500">stem 2140684-01</a>. The full single-part list is in <a href="/blog/demco-dm-7500-3-inch-4-inch-spare-parts">the 3 in and 4 in spare parts article</a>.',
    },

    {
      type: 'paragraph',
      html: 'Read the table across a row before you raise the order. The 3 in and 4 in columns look alike but share only one number, the gate clip M450505. The 2 in kit is the only one without thrust bearings and washers. The 5-1/8 in kit is the odd one out at the housing, where a urethane rod wiper takes the place of the O-ring.',
    },
    {
      type: 'paragraph',
      html: 'The seat itself explains why the gate, seat and wear rings come together. The DM 7500 seat is two identical metal wear rings encapsulated in elastomer, and the closed gate bears on the downstream ring. A new gate against old rings, or new rings against a scored gate, leaves the leak path in place. The gate clip keeps the gate on the stem end while the bonnet assembly is lifted, so have it to hand before you open the valve.',
    },
    { type: 'section_head', number: '/03', title: 'Major against minor.', anchor: 'minor' },
    {
      type: 'paragraph',
      html: 'The minor kits are J025177-00274, -00374, -00474 and -00574. They cover the gate, gate clip, seat assembly, wear rings, and the wear ring and bonnet seals. They leave out the stem, stem screw, stem seal assembly, the secondary and housing seals and any thrust bearings. The 5-1/8 in is the exception: the catalogue marks its wear ring seals, 2726268-02, for the major kit only, so add two if you order minor kit J025177-00574.',
    },
    {
      type: 'paragraph',
      html: 'The maker describes the major kit as one each for one year of service. In plain terms, a seat leak with a sound stem is minor kit work. A leaking stem seal, a worn stem screw or rough turning calls for the major kit. If you are stocking for a manifold, count valves by seat port and stock the matching number; do not pool 3 in and 4 in, because only the gate clip is common between them.',
    },

    { type: 'section_head', number: '/04', title: 'The 3 in kit number.', anchor: 'three-inch' },
    {
      type: 'paragraph',
      html: `The other sizes follow the pattern J025177-10X74, so people expect J025177-10374 for 3 in. The 2015 edition printed exactly that. The 2020 catalogue prints ${KIT3}, and that is the number quoted now. If an older requisition, bin label or stores system still carries J025177-10374, update it to -11374 and confirm the valve is a 3 in seat port DM 7500.`,
    },

    { type: 'section_head', number: '/05', title: 'Check the trim before ordering.', anchor: 'trim' },
    {
      type: 'paragraph',
      html: 'The kits are listed for trim J0XXXXX-XX72140. The XX stands for end connection and body, which do not change the kit. The five digits after them are a 410 stainless steel stem (7), a 41XX gate with QPQ nitriding (2), a 410 stainless steel seat ring (1), HNBR seat and seals (4) and no ring-groove inlay (0). See <a href="/blog/demco-dm-gate-valve-part-numbers">how to read the assembly number</a>.',
    },
    {
      type: 'paragraph',
      html: 'HNBR covers synthetic and oil-based drilling mud from −20 to 250 °F (−29 to 121 °C). A valve with a 2 in the elastomer position is an FKM valve and needs FKM parts. For those we list <a href="/p/demco-j005521-340-fkm-seal-set-3-inch-dm-7500">the 3 in FKM seal set</a> and <a href="/p/demco-j005521-349-fkm-seal-set-4-inch-dm-7500">the 4 in FKM seal set</a>. The FKM seat assemblies are 2139741-02 (2 in), 2139743-02 (3 in), 2139745-02 (4 in) and 2269500-01 (5-1/8 in). A valve with a 410 gate (digit 7) takes a different gate and wear rings from those in the kit.',
    },

    { type: 'section_head', number: '/06', title: 'The DM 5000 kits.', anchor: 'dm-5000' },
    {
      type: 'paragraph',
      html: 'If the body says 5,000 psi, stop: the J025177 kits do not fit. We list three DM 5000 kits: <a href="/p/demco-j025216-01221-dm-5000-minor-repair-kit-2-inch">J025216-01221</a>, the 2 in minor kit; <a href="/p/demco-j025216-04221-dm-5000-minor-repair-kit-4-inch">J025216-04221</a>, the 4 in minor kit; and <a href="/p/demco-j025216-14221-dm-5000-major-repair-kit-4-inch">J025216-14221</a>, the 4 in major kit, which older paperwork may show as MJ025216-14221. All three are listed for trim J0XXXXX-XX82110, with Buna-N seals rated −10 to 200 °F (−23 to 93 °C).',
    },
    {
      type: 'comparison_table',
      caption: 'DM 5000 kit contents',
      columns: ['Component', '2 in minor (-01221)', '4 in minor (-04221)', '4 in major (-14221)'],
      rows: [
        { cells: ['Gate, 41XX ENP', 'J001887-002', 'J001926-002', 'J001926-002'] },
        { cells: ['Seat assembly, 1045 + Buna-N', 'J001876-011', 'J002207-021', 'J002207-021'] },
        { cells: ['Bonnet seal', 'J005526-342', 'J005520-439', 'J005520-439'] },
        { cells: ['Secondary seal', 'Not included', 'Not included', 'J005526-214'] },
        { cells: ['Housing seal', 'Not included', 'Not included', 'J005526-226'] },
        { cells: ['Stem, 316 SS', 'Not included', 'Not included', 'J007439-008'] },
        { cells: ['Stem screw', 'Not included', 'Not included', 'J007416'] },
        { cells: ['Stem seal assembly', 'Not included', 'Not included', 'JN01951-001'] },
        { cells: ['Key', 'Not included', 'Not included', 'J005305-10016'] },
        { cells: ['Thrust washer (2)', 'Not included', 'Not included', 'J007426'] },
      ],
    },
    {
      type: 'paragraph',
      html: 'The 4 in DM 5000 kits fit the 4 in seat port whatever the ends, so 5 × 4 (base J025118) and 6 × 4 (base J025220) valves take them too. The 5-1/8 in seat port valve takes J025216-05221 as its minor kit. To order any kit, send the assembly number from the nameplate, or the seat port and working pressure with the last five digits.',
    },
    { type: 'section_head', number: '/07', title: 'What the kits do not include.', anchor: 'not-included' },
    {
      type: 'paragraph',
      html: 'Bonnet bolting is not in either kit, so check the studs while the valve is open. The body studs are 4 × 1-8 UNC × 4.50 in on the 2 in (with 2 × 3/4-10 UNC × 3.00 in), 12 × 1-8 UNC × 4.50 in on the 3 in, 10 × 1-1/8-8 UNC × 5.50 in on the 4 in and 12 × 1-1/4-8 UN × 6.25 in on the 5-1/8 in. For 3 in and 4 in, the stud and nut numbers are listed as <a href="/p/demco-j015432-body-and-housing-studs-nuts-3-4-inch-dm-7500">J015432 and related parts</a>.',
    },
    {
      type: 'paragraph',
      html: 'The 410 stainless steel gates and wear rings are also separate from the standard kit. The gates are 2139624-02, 2139628-02, 2139637-02 and 2139629-02 for 2, 3, 4 and 5-1/8 in, and the wear rings 2139647-02, 2139648-02, 2139649-02 and 2139650-02. If your valve has this trim, send the assembly number and we will build the parts list with you rather than send a standard kit.',
    },
    {
      type: 'faq_block',
      heading: 'Common questions',
      items: [
        {
          question: 'What is the DEMCO DM 7500 3 in major repair kit number?',
          answer: 'J025177-11374. The 2015 edition printed J025177-10374, so older requisitions may show that number.',
        },
        {
          question: 'Which kit fits a 5 × 4 DM 7500 valve?',
          answer: 'The 4 in kit, J025177-10474 for a major kit or J025177-00474 for a minor kit. The seat port is 4 in.',
        },
        {
          question: 'What does the major kit add to the minor kit?',
          answer:
            'The stem, stem screw, stem seal assembly, secondary and housing seals, and thrust bearings and washers on 3 in and larger.',
        },
        {
          question: 'Can I use these kits on an FKM valve?',
          answer: 'No. The kits are listed for HNBR trim. An FKM valve needs FKM seats and O-rings.',
        },
        {
          question: 'Are DM 7500 and DM 5000 parts interchangeable?',
          answer:
            'No, apart from the few numbers listed for both, such as J001913, J023888 and J007426. Kits, gates and seats are different series.',
        },
        {
          question: 'Are the major kits held in Dubai?',
          answer: 'The major kits are quoted on enquiry. Send the seat port, pressure rating and assembly number.',
        },
      ],
    },
    {
      type: 'product_embed',
      heading: 'DM 7500 major repair kits',
      skus: ['IH-DEMCO-J025177-10274', 'IH-DEMCO-J025177-11374', 'IH-DEMCO-J025177-10474', 'IH-DEMCO-J025177-10574'],
    },
    {
      type: 'product_embed',
      heading: 'DM 5000 repair kits',
      skus: ['IH-DEMCO-J025216-01221', 'IH-DEMCO-J025216-04221', 'IH-DEMCO-J025216-14221'],
    },
    {
      type: 'category_link',
      slug: 'gate-valve-repair-kits',
      label: 'Gate valve repair kits',
      blurb: 'DEMCO DM kits and the single gates, seats, stems and seals.',
    },
    {
      type: 'related_articles',
      slugs: [
        'demco-dm-7500-3-inch-4-inch-spare-parts',
        'mud-gate-valve-repair-kits',
        'demco-dm-gate-valve-part-numbers',
        'demco-dm-weld-end-gate-valves-xxh-nace',
      ],
    },
    {
      type: 'cta_block',
      heading: 'Need a DM 7500 major kit?',
      body: 'Send the seat port and the assembly number. We will check the trim and quote the kit from Dubai.',
      quoteLabel: 'Request a quote',
    },
  ],
}

export default ARTICLE
