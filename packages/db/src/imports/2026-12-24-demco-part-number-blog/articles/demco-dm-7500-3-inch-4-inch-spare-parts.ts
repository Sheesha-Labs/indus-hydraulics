import type { BlogArticleSeed } from '../shared'

/**
 * Single spare parts for the 3 in and 4 in DM 7500, with the stem screws, washer and seal that are
 * also asked for. Sources: the DEMCO part-number listings and master data.
 */
const ARTICLE: BlogArticleSeed = {
  slug: 'demco-dm-7500-3-inch-4-inch-spare-parts',
  title: 'DEMCO DM 7500 spare parts for 3 in and 4 in valves: single part numbers',
  excerpt:
    'Single spare part numbers for 3 in and 4 in DEMCO DM 7500 gate valves: gates, wear rings, seats, stems, gate clip, HNBR and FKM seals and studs, with superseded numbers and the stem screws, washer and seal that are often asked for alongside them.',
  categorySlug: 'maintenance-reliability',
  authorSlug: 'ayush-bhatia',
  seoTitle: 'DEMCO DM 7500 Spare Parts: 3 in and 4 in Numbers',
  seoDescription:
    'DEMCO DM 7500 spare parts for 3 in and 4 in valves: gates, wear rings, seats, stems, seals and studs, with superseded numbers.',
  focusKeyword: 'demco dm 7500 spare parts',
  publishedAt: '2026-12-24T09:20:00.000Z',
  bodyBlocks: [
    {
      type: 'direct_answer',
      question: 'What are the main DEMCO DM 7500 3 in and 4 in spare part numbers?',
      answer:
        'For 3 in: gate 2171112-01, HNBR seat 2139744-01, wear ring M452571 or 2139648-02, stem 213597-01. For 4 in: gate 2171267-01, HNBR seat 2139746-01, wear ring M452290, stem 2140684-01. Both sizes share gate clip M450505. Confirm the seat port and trim first.',
    },
    {
      type: 'key_takeaways',
      items: [
        'The seat port decides the part. A 5 × 4 valve takes 4 in parts.',
        'Order single parts when one item has failed; order a kit when the valve is coming apart for service.',
        'Two 3 in HNBR O-rings now have new numbers: 2511099-214 replaces 2712425-01 and 2511099-361 replaces 2712787-07.',
        'Older J001951 stem seal numbers are now JN01951. The suffix sets the elastomer.',
        'The older 3 in stem J024951-107 runs with a different bearing from the current stem 213597-01, so check the bonnet before ordering.',
      ],
    },
    {
      type: 'lead',
      html: 'You rarely need a whole kit to fix a DM 7500. A scored gate, a cut O-ring or a missing stud can be ordered on its own, if you have the right number. This article lists the single parts for the 3 in and 4 in seat ports, and flags the numbers that have changed. For boxed sets, see <a href="/blog/demco-dm-7500-major-repair-kit-part-numbers">the DM 7500 major kit article</a>.',
    },

    { type: 'section_head', number: '/01', title: 'Identify the valve first.', anchor: 'identify' },
    {
      type: 'paragraph',
      html: 'Three readings settle almost every part number. First, the seat port: 3 in or 4 in. Second, the working pressure on the body: the gates, seats and stems here are for the 7,500 psi valve. Third, the last five digits of the assembly number, which give the stem, gate, seat, elastomer and inlay. The standard trim reads 72140. The base number confirms the size: J025299, J025300 and J025301 are 3 in, and J025102, J025107 and J025108 are 4 in, one for each testing group.',
    },
    {
      type: 'paragraph',
      html: 'If the nameplate is unreadable, do not go by the pipe size alone. A 5 × 4 valve welds to 5 in pipe but has a 4 in seat port, so 4 in gates, seats and seals apply. Send photographs of the body marks and any old parts you have taken out.',
    },
    { type: 'section_head', number: '/02', title: 'Parts by size.', anchor: 'by-size' },
    {
      type: 'comparison_table',
      caption: 'DM 7500 single parts, 3 in and 4 in seat ports',
      columns: ['Part', '3 in', '4 in'],
      rows: [
        { cells: ['Gate, 41XX QPQ (standard)', '2171112-01', '2171267-01'] },
        { cells: ['Gate, 410 SS QPQ', '2139628-02', '2139637-02'] },
        { cells: ['Gate clip', 'M450505', 'M450505'] },
        { cells: ['Wear ring (2), 41XX QPQ', 'M452571', 'M452290'] },
        { cells: ['Wear ring (2), 410 SS', '2139648-02', '2139649-02'] },
        { cells: ['Seat assembly, HNBR', '2139744-01', '2139746-01'] },
        { cells: ['Seat assembly, FKM', '2139743-02', '2139745-02'] },
        { cells: ['Stem, 410 SS', '213597-01', '2140684-01'] },
        { cells: ['Stem screw (2020 catalogue)', '213600-01', 'J019159'] },
        { cells: ['Stem seal assembly, HNBR', 'JN01951-008', 'JN15853-008'] },
        { cells: ['Stem seal assembly, FKM', 'JN01951-006', 'JN15853-006'] },
      ],
    },
    {
      type: 'paragraph',
      html: 'Gates: <a href="/p/demco-2171112-01-gate-3-inch-dm-7500">2171112-01</a> and <a href="/p/demco-2171267-01-gate-4-inch-dm-7500">2171267-01</a> are the standard 41XX gates. <a href="/p/demco-2139628-02-gate-3-inch-dm-7500">2139628-02</a> is the 3 in 410 stainless gate, offered ex-stock Dubai, subject to prior sale. Digit 4 of the assembly number tells you which is fitted: 2 is 41XX, 7 is 410 stainless. QPQ is a salt-bath nitriding finish for wear and corrosion.',
    },
    {
      type: 'paragraph',
      html: 'Wear rings come two to a valve. The 3 in 410 ring <a href="/p/demco-2139648-02-wear-ring-3-inch-dm-7500">2139648-02</a> is offered ex-stock Dubai, subject to prior sale. The 4 in 41XX ring <a href="/p/demco-m452290-wear-ring-4-inch-dm-7500">M452290</a> is quoted on enquiry. The ring is metal, not a seal. The O-ring behind it is separate. Seat assemblies <a href="/p/demco-2139744-01-seat-assembly-3-inch-dm-7500-hnbr">2139744-01</a> and <a href="/p/demco-2139746-01-seat-assembly-4-inch-dm-7500-hnbr">2139746-01</a> are HNBR. Buyers sometimes call them Viton seats; the catalogue lists them as HNBR.',
    },
    {
      type: 'paragraph',
      html: 'The gate clip <a href="/p/demco-m450505-gate-clip-3-4-inch-dm-7500">M450505</a> serves both sizes and keeps the gate on the stem end while the bonnet assembly is lifted. The 4 in stem <a href="/p/demco-2140684-01-stem-4-inch-dm-7500">2140684-01</a> goes with stem screw J019159 and the JN15853 stem seal.',
    },

    { type: 'section_head', number: '/03', title: 'Seals and superseded numbers.', anchor: 'seals' },
    {
      type: 'paragraph',
      html: 'Where a part is quoted on enquiry, tell us whether you need one valve set or stock for several valves. The wear rings and wear ring seals are two per valve, so a count of valves is not a count of parts. Order them in pairs.',
    },
    {
      type: 'comparison_table',
      caption: 'DM 7500 O-rings and housing seal',
      columns: ['Seal', '3 in HNBR', '3 in FKM', '4 in HNBR', '4 in FKM'],
      rows: [
        { cells: ['Wear ring seal (2)', '2712783-03 (AS-568-340)', 'J005521-340', '2712787-04 (AS-568-349)', 'J005521-349'] },
        { cells: ['Bonnet seal', '2511099-361 (was 2712787-07)', 'J005521-361', '2712426-11 (AS-568-364)', 'J005521-364'] },
        { cells: ['Secondary seal', '2511099-214 (was 2712425-01)', 'J005531-214', '2726268-01 (AS-568-216)', 'J005531-216'] },
        { cells: ['Housing seal', 'J005526-224 (Buna-N)', 'J005526-224 (Buna-N)', 'J005526-228 (Buna-N)', 'J005526-228 (Buna-N)'] },
      ],
    },
    {
      type: 'paragraph',
      html: 'The 3 in secondary seal is now <a href="/p/demco-2511099-214-o-ring-hnbr-secondary-seal">2511099-214</a> and the bonnet seal is <a href="/p/demco-2511099-361-o-ring-hnbr-bonnet-seal">2511099-361</a>. Both are offered ex-stock Dubai, subject to prior sale. The FKM parts are grouped as <a href="/p/demco-j005521-340-fkm-seal-set-3-inch-dm-7500">the 3 in FKM seals (J005521-340, -361, J005531-214)</a> and <a href="/p/demco-j005521-349-fkm-seal-set-4-inch-dm-7500">the 4 in FKM seals (J005521-349, -364, J005531-216)</a>, quoted on enquiry. HNBR suits synthetic and oil-based mud from −20 to 250 °F (−29 to 121 °C). FKM suits mineral acids and hydrocarbons from −10 to 400 °F (−23 to 204 °C), and is not for steam.',
    },
    {
      type: 'paragraph',
      html: 'The stem seal assembly <a href="/p/demco-jn01951-008-stem-seal-assembly-hnbr">JN01951-008</a> is HNBR with a bronze bushing for the 3 in. The 2015 catalogue printed it as J001951-008, without the N. JN01951-006 is FKM and JN01951-001 is Buna-N. If an order shows J001951-001 or JN01951-001 for a 3 in DM 7500, that is a Buna-N number and we quote JN01951-008 in its place. JN01951 also serves the 4 in DM 5000, where the -001 and -006 versions are listed. The 4 in DM 7500 uses the JN15853 family.',
    },

    {
      type: 'paragraph',
      html: 'Match the elastomer to the whole valve, not to one seal. Digit 6 of the assembly number is 4 for HNBR and 2 for FKM. Replace the seat and O-rings as one family, and do not mix an HNBR seat with FKM bonnet seals just because one is on the shelf. The housing seal is the exception: it is Buna-N in both trims.',
    },
    { type: 'section_head', number: '/04', title: 'The two 3 in stems.', anchor: 'stems' },
    {
      type: 'paragraph',
      html: 'The current 3 in stem is 213597-01, with stem screw 213600-01, needle roller bearings 50315432 and washers 50315409. The 2015 catalogue lists an older stem, <a href="/p/demco-j024951-107-stem-3-inch-dm-7500-legacy">J024951-107</a>, which runs with the PTFE and phenolic bearing J007426. These are different arrangements. Match the stem to the bonnet and housing on your valve; a photograph or build date helps us do that.',
    },
    {
      type: 'callout',
      tone: 'warning',
      title: 'Do not mix old and new stem parts on assumption.',
      body: 'Check which bearing and housing your valve has before you order a 3 in stem. The older valve also used stem cap J007411, housing J007418 and packing retainer J007413.',
    },

    { type: 'section_head', number: '/05', title: 'Stem screws, washer and housing seal.', anchor: 'screws' },
    {
      type: 'paragraph',
      html: 'These numbers often arrive on the same enquiry, but several belong to the DM 5000 or to more than one valve. Read the fit column before you order.',
    },
    {
      type: 'comparison_table',
      caption: 'Stem screws, thrust washer and housing seal',
      columns: ['Part number', 'What it is', 'Fits', 'Stock'],
      rows: [
        { cells: ['J023888', 'Stem screw with needle thrust bearings (2015)', '4 in DM 7500; 5 in and 6 × 5 DM 3,000/5,000', 'On enquiry'] },
        { cells: ['J007416', 'Stem screw', '4 in DM 5000, including 5 × 4 and 6 × 4', 'On enquiry'] },
        { cells: ['J001913', 'Stem screw', '2 in DM 5000 and 2 in DM 7500', 'On enquiry'] },
        { cells: ['J007426', 'Thrust washer, two per valve', '4 in DM 5000; older 3 in DM 7500', 'Ex-stock Dubai'] },
        { cells: ['J005526-226', 'Buna-N O-ring, stem screw housing seal', '3 in and 4 in DM 5000', 'Ex-stock Dubai'] },
      ],
    },
    {
      type: 'paragraph',
      html: '<a href="/p/demco-j023888-stem-screw-4-inch-dm-7500">J023888</a> appears in the 2015 catalogue. The 2020 catalogue lists J019159 for the same two valves, with bearings J050911-005 and washers J050911-006 as separate lines, so confirm against the valve. <a href="/p/demco-j007416-stem-screw-4-inch-dm-5000">J007416</a> is sometimes called a 3 in part; the catalogue lists it only at 4 in, and the 3 in DM 5000 screw is J001914-003. <a href="/p/demco-j001913-stem-screw-2-inch-dm">J001913</a> is a 2 in screw, shared by both families although their stems differ.',
    },
    {
      type: 'paragraph',
      html: 'The washer <a href="/p/demco-j007426-thrust-washer-4-inch-dm-5000">J007426</a> takes the axial load between the turning stem screw and the housing. The O-ring <a href="/p/demco-j005526-226-o-ring-buna-n-stem-screw-housing-seal">J005526-226</a> keeps mud and water out of the stem screw grease; it does not hold line pressure. The current 3 in DM 7500 uses J005526-224 at that position, so valves with the older housing J007418 should be checked first.',
    },

    { type: 'section_head', number: '/06', title: 'Studs and nuts.', anchor: 'studs' },
    {
      type: 'paragraph',
      html: 'Bonnet bolting is listed as one group, <a href="/p/demco-j015432-body-and-housing-studs-nuts-3-4-inch-dm-7500">J015432 and related numbers</a>. The numbers come from the 2015 catalogue. Studs are ASTM A193 B7 and nuts ASTM A194 2H. Other grades for low temperature exist; ask for them by grade.',
    },
    {
      type: 'comparison_table',
      caption: 'DM 7500 body and housing studs and nuts',
      columns: ['Item', '3 in', '4 in'],
      rows: [
        { cells: ['Body stud', 'J015432', '2171976-11-01'] },
        { cells: ['Body stud nut', '2709000-10-01', '2709000-11-01'] },
        { cells: ['Housing stud or screw', 'J002072', '702500-14-00-34'] },
        { cells: ['Housing stud nut', '2709000-09-01', 'Not listed'] },
        { cells: ['Body stud set', '12 × 1-8 UNC × 4.50 in', '10 × 1-1/8-8 UNC × 5.50 in'] },
      ],
    },

    { type: 'section_head', number: '/07', title: 'Single parts or a kit.', anchor: 'order' },
    {
      type: 'paragraph',
      html: 'Order single parts when you know what failed: one gate, one O-ring, a set of studs. Order a kit when the valve is stripped for service, or when you cannot see the seals until the bonnet is off. A minor kit (J025177-00374 or -00474) renews gate, clip, seat, wear rings and their seals and the bonnet seal. A major kit (<a href="/p/demco-j025177-11374-dm-7500-major-repair-kit-3-inch">J025177-11374</a> or <a href="/p/demco-j025177-10474-dm-7500-major-repair-kit-4-inch">J025177-10474</a>) adds the stem group, remaining seals and bearings. Kit contents are fixed for HNBR trim J0XXXXX-XX72140, so FKM or 410 gate valves need parts chosen one by one.',
    },
    {
      type: 'paragraph',
      html: 'Send the assembly number, the seat port and the part number or a clear photograph. DM 5000 and DM 7500 parts never interchange, apart from the few numbers listed for both, such as J001913, J023888 and J007426.',
    },
    {
      type: 'paragraph',
      html: 'A simple record saves the next order. Write the assembly number, seat port and elastomer on the job card and keep the superseded and current numbers together in your stores system, so 2712787-07 and 2511099-361 are not stocked as two different parts.',
    },
    {
      type: 'faq_block',
      heading: 'Common questions',
      items: [
        {
          question: 'What replaces O-ring 2712425-01?',
          answer: '2511099-214, the HNBR AS-568-214 secondary seal for the 3 in DM 7500.',
        },
        {
          question: 'What replaces O-ring 2712787-07?',
          answer: '2511099-361, the HNBR AS-568-361 bonnet seal for the 3 in DM 7500.',
        },
        {
          question: 'Is J001951-008 the same as JN01951-008?',
          answer: 'Yes. The 2015 catalogue printed it without the N.',
        },
        {
          question: 'Which gate clip do 3 in and 4 in valves use?',
          answer: 'M450505 for both.',
        },
        {
          question: 'Do 4 in parts fit a 5 × 4 DM 7500?',
          answer: 'Yes, for the seat port parts. The 5 × 4 valve on base J025102 has a 4 in seat port.',
        },
        {
          question: 'Which of these parts are held in Dubai?',
          answer:
            '2139628-02, 2139648-02, 2511099-214, 2511099-361, J007426 and J005526-226 are offered ex-stock Dubai, subject to prior sale. The others are quoted on enquiry.',
        },
      ],
    },
    {
      type: 'product_embed',
      heading: 'Gates, rings and seats',
      skus: [
        'IH-DEMCO-2171112-01',
        'IH-DEMCO-2139628-02',
        'IH-DEMCO-2139648-02',
        'IH-DEMCO-2139744-01',
        'IH-DEMCO-2171267-01',
        'IH-DEMCO-2139746-01',
      ],
    },
    {
      type: 'product_embed',
      heading: 'Stems, rings, clip and studs',
      skus: [
        'IH-DEMCO-M452290',
        'IH-DEMCO-2140684-01',
        'IH-DEMCO-J024951-107',
        'IH-DEMCO-M450505',
        'IH-DEMCO-JN01951-008',
        'IH-DEMCO-J015432',
      ],
    },
    {
      type: 'product_embed',
      heading: 'Seals and washer',
      skus: [
        'IH-DEMCO-2511099-214',
        'IH-DEMCO-2511099-361',
        'IH-DEMCO-J005521-340',
        'IH-DEMCO-J005521-349',
        'IH-DEMCO-J007426',
        'IH-DEMCO-J005526-226',
      ],
    },
    {
      type: 'category_link',
      slug: 'gate-valve-repair-kits',
      label: 'Gate valve repair kits and parts',
      blurb: 'DEMCO DM kits, gates, seats, stems, wear rings and seals.',
    },
    {
      type: 'related_articles',
      slugs: [
        'demco-dm-7500-major-repair-kit-part-numbers',
        'mud-gate-valve-repair-kits',
        'demco-dm-5000-vs-dm-7500-gate-valve',
        'demco-dm-gate-valve-part-numbers',
      ],
    },
    {
      type: 'cta_block',
      heading: 'Need one part rather than a kit?',
      body: 'Send the part number, seat port and assembly number. We will check the fit and quote from Dubai.',
      quoteLabel: 'Request a quote',
    },
  ],
}

export default ARTICLE
