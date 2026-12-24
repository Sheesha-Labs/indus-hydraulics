import type { BlogArticleSeed } from '../shared'

/**
 * DEMCO aluminium bronze and marine butterfly valve numbers, with the two stainless-disc options. Sources:
 * the catalogue listings and the DEMCO butterfly valve brochure data in master.json (suffix codes, marine
 * series, certification suffixes, gear operator data).
 */
const ARTICLE: BlogArticleSeed = {
  slug: 'demco-aluminium-bronze-marine-butterfly-valves',
  title: 'DEMCO aluminium bronze and marine butterfly valves: the part numbers',
  excerpt:
    'Four DEMCO numbers with aluminium bronze discs, from a 3 in marine lug valve to a 10 in all-bronze one, plus two stainless-disc options at 12 and 16 in. How NE-C and marine series differ, what the stem and body digits change, certification suffixes and operator sizing.',
  categorySlug: 'oilfield-pressure-control',
  authorSlug: 'ayush-bhatia',
  seoTitle: 'DEMCO Marine Butterfly Valve: Aluminium Bronze Numbers',
  seoDescription:
    'DEMCO marine butterfly valve part numbers with aluminium bronze discs and bodies, 316 disc options, certification suffixes 01 to 04 and operator sizing.',
  focusKeyword: 'demco marine butterfly valve',
  publishedAt: '2026-12-24T10:20:00.000Z',
  bodyBlocks: [
    {
      type: 'direct_answer',
      question: 'Which DEMCO butterfly valve numbers have aluminium bronze?',
      answer:
        'Four listed lug numbers: J022126-5114311 (10 in NE-C, bronze disc), J022925-5114311 and J022925-5124311 (3 in marine, bronze disc, 416 or 316 stem) and J022930-5314319 (10 in marine, bronze body and disc, bare stem). All are quoted from Dubai on enquiry.',
    },
    {
      type: 'key_takeaways',
      items: [
        'In the suffix, 4 in the disc position means aluminium bronze and 3 in the body position means an aluminium bronze body on the marine series.',
        'A bronze disc is the usual choice for sea water and brackish water. It does not mean the body is bronze: most of these have a ductile iron body.',
        'The stem digit is 1 for 416 stainless steel and 2 for 316 stainless steel.',
        'Marine certification is ordered by a suffix: 01 ABS, 02 DNV, 03 PED, 04 CRN. None of these four numbers carries one.',
        'All numbers here are J0, so not fire-safe, and have Buna-N seats rated 0 to 180 °F.',
      ],
    },
    {
      type: 'lead',
      html: 'Sea water service on a rig, a barge or a jetty system usually starts with the disc. If your plate reads J022925 or J022930, you hold a marine series valve; if it reads J022126 with a 4 as the fourth suffix digit, you hold an NE-C with a bronze disc. This page sets out each number, what differs between them, and what to say when you ask for a certificate.',
    },

    { type: 'section_head', number: '/01', title: 'The four bronze numbers.', anchor: 'numbers' },
    {
      type: 'comparison_table',
      caption: 'DEMCO aluminium bronze numbers, all lug, 200 psi shut-off, Buna-N seat',
      columns: ['Part number', 'Size and series', 'Body', 'Stem', 'Operator', 'Face to face', 'Weight, bare stem', 'Seating torque'],
      rows: [
        { cells: ['J022126-5114311', '10 in NE-C', 'Ductile iron', '416 SS', 'Handle', '70 mm', '65.9 lb (29.9 kg)', '2,650 in·lbf'] },
        { cells: ['J022925-5114311', '3 in marine', 'Ductile iron', '416 SS', 'Handle', '47 mm', '10.7 lb (4.9 kg)', '300 in·lbf'] },
        { cells: ['J022925-5124311', '3 in marine', 'Ductile iron', '316 SS', 'Handle', '47 mm', '10.7 lb (4.9 kg)', '300 in·lbf'] },
        { cells: ['J022930-5314319', '10 in marine', 'Aluminium bronze', '416 SS', 'Bare stem', '70 mm', '64.4 lb (29.2 kg)', '2,650 in·lbf'] },
      ],
    },
    {
      type: 'paragraph',
      html: 'Listings: <a href="/p/demco-j022126-5114311-ne-c-lug-butterfly-valve-10-inch">J022126-5114311</a>, <a href="/p/demco-j022925-5114311-marine-lug-butterfly-valve-3-inch">J022925-5114311</a>, <a href="/p/demco-j022925-5124311-marine-lug-butterfly-valve-3-inch">J022925-5124311</a> and <a href="/p/demco-j022930-5314319-marine-lug-butterfly-valve-10-inch">J022930-5314319</a>. All four fit between ASME Class 125 and 150 flanges and are quoted from Dubai on enquiry. The bodies are ASME Class 150 (285 psi non-shock), while drop-tight shut-off is 200 psi. Because they are lug bodies, they can serve end of line for liquids to 200 psi, on weld-neck or socket flanges only.',
    },
    {
      type: 'paragraph',
      html: 'Lug bolting follows the size. The 3 in marine pair takes four 5/8-11 UNC tapped lugs on a 152 mm bolt circle. The 10 in valves take twelve 7/8-9 UNC on a 362 mm circle.',
    },

    { type: 'section_head', number: '/02', title: 'NE-C with a bronze disc, or marine series.', anchor: 'nec-or-marine' },
    {
      type: 'paragraph',
      html: 'J022126-5114311 and J022930-5314319 are both 10 in lug valves with bronze discs, the same face to face and the same seating torque. They are not the same product. The first is a general-purpose NE-C with a ductile iron body and a handle. The second is a marine series valve, here with an aluminium bronze body and a bare stem.',
    },
    {
      type: 'paragraph',
      html: 'The marine series is built on the NE and NF-C bodies and is the one that carries marine acceptance: 46 CFR Part 56 and ABS, with USCG Category (A) acceptance on valves qualified to API 607. The series is shell tested at one and a half times rated working pressure and seat tested at rated working pressure, with MSS SP-25 tagging and MSS SP-67 testing. The NE-C number is the choice when you need a bronze disc for brackish or sea water and no marine certificate is asked for. The nickel-plated disc version of it is <a href="/p/demco-j022126-5115311-ne-c-lug-butterfly-valve-10-inch">J022126-5115311</a>, covered in <a href="/blog/demco-ne-c-butterfly-valves-ex-stock-dubai">NE-C ex-stock numbers</a>.',
    },
    {
      type: 'callout',
      tone: 'warning',
      title: 'J0 is not fire-safe.',
      body: 'The Category (A) statement applies to API 607 qualified valves. Every number on this page starts J0, the non-fire-safe build. If the system needs a fire-tested valve, say so: that is a different, F0 prefixed number on selected sizes and ratings.',
    },

    {
      type: 'paragraph',
      html: 'Choosing between the two 3 in numbers comes down to the stem. The two 10 in valves differ in body and operator, so one is not a drop-in order for the other. If you are replacing a valve, match face to face and flange drilling first, then materials, then operator.',
    },
    { type: 'section_head', number: '/03', title: 'Stem, disc and body digits.', anchor: 'materials' },
    {
      type: 'paragraph',
      html: 'Read the suffix of J022925-5124311 as 5 lug, 1 ductile iron, 2 316 stainless steel stem, 4 aluminium bronze disc, 31 Buna-N and 1 ten-position handle. J022925-5114311 differs in one digit only: the stem is 416 stainless steel. Both are 3 in, both weigh 10.7 lb and both take 300 in·lbf. If your specification names the stem grade, quote the full number and do not treat the two as equal.',
    },
    {
      type: 'paragraph',
      html: 'A bronze disc and a bronze body are separate choices. Body code 1 is ductile iron and code 3 is aluminium bronze. With a ductile iron body and a bronze disc, the outside of the valve is still iron, so think about spray, deck wash and immersion as well as the fluid inside. J022930-5314319 has both body and disc in aluminium bronze. Iron and bronze body builds share base J022930, so the body digit is the thing to check on the plate.',
    },
    {
      type: 'comparison_table',
      caption: 'Suffix digits that matter for sea water duty',
      columns: ['Position', 'Code', 'Meaning'],
      rows: [
        { cells: ['Body material, marine', '1', 'Ductile iron, the standard'] },
        { cells: ['Body material, marine', '3', 'Aluminium bronze'] },
        { cells: ['Stem', '1', '416 stainless steel'] },
        { cells: ['Stem', '2', '316 stainless steel'] },
        { cells: ['Disc', '2', '316 stainless steel'] },
        { cells: ['Disc', '4', 'Aluminium bronze'] },
        { cells: ['Operator', '1', 'Ten-position locking handle'] },
        { cells: ['Operator', '9', 'Bare stem'] },
        { cells: ['Operator', 'A', 'Worm gear with handwheel'] },
      ],
    },

    { type: 'section_head', number: '/04', title: 'Stainless disc and large bore options.', anchor: 'stainless' },
    {
      type: 'paragraph',
      html: 'Where nickel plate or bronze would corrode, a 316 stainless steel disc is the other route. <a href="/p/demco-j022136-1112311-ne-i-wafer-butterfly-valve-12-inch">J022136-1112311</a> is a 12 in NE-I wafer, the short-neck industrial series for tight spaces. It has a ductile iron body, 416 stem, Buna-N seat and handle, 82 mm face to face, 66.8 lb (30.3 kg) bare stem and 4,500 in·lbf seating torque at 200 psi. Being wafer, it is not for end-of-line service.',
    },
    {
      type: 'paragraph',
      html: '<a href="/p/demco-j025319-511231a-nf-c-lug-butterfly-valve-16-inch">J025319-511231A</a> is a 16 in NF-C lug with a 316 stainless steel disc and 285 psi shut-off, supplied with a worm gear and handwheel. It is 102 mm face to face, 203 lb (92.1 kg) bare stem and needs 20,500 in·lbf at 285 psi. It takes 16 bolts on a 540 mm circle. Its end-of-line liquid rating is 150 psi, on weld-neck or socket flanges only. A version of this number ending in 1 asks for a handle, which is not offered at 16 in; the working number ends in A. Neither of these two is a marine series valve, and both are quoted on enquiry.',
    },

    { type: 'section_head', number: '/05', title: 'Certification suffixes.', anchor: 'certification' },
    {
      type: 'paragraph',
      html: 'A marine certificate is part of the order, not something to add from a nameplate afterwards. The certification is shown as a two-digit code after a second dash. None of the four bronze numbers above carries one, so state the certificate you need when you ask for a quotation. Availability of certifications depends on size and rating.',
    },
    {
      type: 'comparison_table',
      caption: 'Marine series certification suffix',
      columns: ['Suffix', 'Certification', 'Example form'],
      rows: [
        { cells: ['01', 'ABS', 'J022925-5114311-01'] },
        { cells: ['02', 'DNV', 'J022925-5114311-02'] },
        { cells: ['03', 'PED', 'J022925-5114311-03'] },
        { cells: ['04', 'CRN', 'J022925-5114311-04'] },
      ],
    },

    {
      type: 'paragraph',
      html: 'Certification suffixes belong to the marine series. A requisition that asks for a certificate on an NE-C, NE-I or NF-C number needs to be checked first, because the certificate and the base number have to agree. Tell us the class society or approval your project works to and we will confirm which number can carry it.',
    },
    { type: 'section_head', number: '/06', title: 'Bare stem and operator sizing.', anchor: 'operator' },
    {
      type: 'paragraph',
      html: 'J022930-5314319 comes with no handle, gear or actuator. Size the operator on the 2,650 in·lbf seating torque plus margin, and allow more if the line runs dry or the flow is fast. A gear operator is recommended from 8 in up. The listed worm gear for 8 to 10 in valves is base 22623, at 48:1, 12 turns for a quarter turn and a maximum input torque of 65 ft·lbf. The output torque is not printed, so confirm the match before ordering. The same advice applies to J022126-5114311, which is listed with a handle but is a size where a gear is worth asking for. See <a href="/blog/demco-butterfly-valve-torque-actuator-sizing">torque and actuator sizing</a>.',
    },
    {
      type: 'paragraph',
      html: 'For any of these, send Indus Hydraulics the full number, the fluid, the line pressure and temperature, the certificate needed and the operator you want. If the plate is unreadable, send the size, face to face, flange drilling and the colour and marking of the disc and body, and we will work it out with you. The <a href="/blog/demco-butterfly-valve-part-numbers">part number guide</a> gives the full code tables.',
    },
    {
      type: 'faq_block',
      heading: 'Common questions',
      items: [
        {
          question: 'Does a bronze disc make the valve a marine valve?',
          answer:
            'No. J022126-5114311 is an NE-C with a bronze disc. The marine series has its own base numbers, such as 22925 at 3 in and 22930 at 10 in.',
        },
        {
          question: 'What is the difference between J022925-5114311 and J022925-5124311?',
          answer:
            'Only the stem. The first is 416 stainless steel and the second is 316 stainless steel.',
        },
        {
          question: 'Is the body of J022925-5114311 bronze?',
          answer:
            'No, it is ductile iron with an aluminium bronze disc. The listed bronze body number is J022930-5314319, at 10 in.',
        },
        {
          question: 'Which suffix do I add for DNV?',
          answer: '02. ABS is 01, PED is 03 and CRN is 04.',
        },
        {
          question: 'What seat do these valves have?',
          answer:
            'Buna-N, rated 0 to 180 °F (−18 to 82 °C). For hotter or chemical service, ask about other seat codes.',
        },
        {
          question: 'Are these valves held in stock?',
          answer: 'All the numbers on this page are quoted from Dubai on enquiry.',
        },
      ],
    },
    {
      type: 'product_embed',
      heading: 'Marine and bronze disc, lug',
      skus: ['IH-DEMCO-J022925-5114311', 'IH-DEMCO-J022925-5124311', 'IH-DEMCO-J022930-5314319'],
    },
    {
      type: 'product_embed',
      heading: 'Bronze NE-C and stainless disc options',
      skus: ['IH-DEMCO-J022126-5114311', 'IH-DEMCO-J022136-1112311', 'IH-DEMCO-J025319-511231A'],
    },
    {
      type: 'category_link',
      slug: 'butterfly-valves',
      label: 'Butterfly valves',
      blurb: 'DEMCO NE-C, NE-I, NE-D, NF-C and marine butterfly valves with spares and operators.',
    },
    {
      type: 'category_link',
      slug: 'valve-actuators',
      label: 'Valve actuators',
      blurb: 'Operators and actuators for bare stem valves.',
    },
    {
      type: 'related_articles',
      slugs: [
        'demco-butterfly-valve-part-numbers',
        'demco-ne-c-butterfly-valves-ex-stock-dubai',
        'demco-butterfly-valve-torque-actuator-sizing',
        'demco-butterfly-valve-seat-replacement',
      ],
    },
    {
      type: 'cta_block',
      heading: 'Need a bronze or marine valve?',
      body: 'Send the number, the service and the certificate required. We will quote from Dubai.',
      quoteLabel: 'Request a quote',
    },
  ],
}

export default ARTICLE
