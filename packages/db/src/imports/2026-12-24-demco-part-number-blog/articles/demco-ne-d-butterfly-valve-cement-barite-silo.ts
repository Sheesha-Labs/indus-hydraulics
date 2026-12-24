import type { BlogArticleSeed } from '../shared'

/**
 * DEMCO NE-D dry bulk valves and the two small spares. Sources: the catalogue listings and the DEMCO
 * butterfly valve brochure data in master.json. Base 22182 is not printed in the 2018 brochure (25093 is
 * the listed 3 in NE-D); the listing says so and this article repeats it.
 */
const ARTICLE: BlogArticleSeed = {
  slug: 'demco-ne-d-butterfly-valve-cement-barite-silo',
  title: 'DEMCO NE-D butterfly valves for cement, barite and bentonite silos',
  excerpt:
    'DEMCO NE-D part numbers for dry bulk transfer at 3 and 5 in: natural rubber or Buna-N seats, the 3 in base number question, face to face, a number often typed one digit short, and which small spares fit which sizes.',
  categorySlug: 'oilfield-pressure-control',
  authorSlug: 'ayush-bhatia',
  seoTitle: 'DEMCO NE-D Butterfly Valve for Cement and Barite Silos',
  seoDescription:
    'DEMCO NE-D butterfly valve numbers for cement, barite and bentonite: natural rubber vs Buna-N seats, 3 and 5 in data and which spares fit.',
  focusKeyword: 'demco ne-d butterfly valve',
  publishedAt: '2026-12-24T10:40:00.000Z',
  bodyBlocks: [
    {
      type: 'direct_answer',
      question: 'Which DEMCO butterfly valve suits cement and barite silos?',
      answer:
        'The NE-D, a wafer valve with a lightweight flange for dry bulk handling. With a natural rubber seat, J025093-1115361 (3 in) and J022184-1115361 (5 in) resist abrasion from dry powder. Where oil is present, use a Buna-N seat, such as J022184-1115311.',
    },
    {
      type: 'key_takeaways',
      items: [
        'NE-D is the series with a lightweight flange for dry bulk: cement, barite and bentonite transfer from tanks and silos.',
        'Seat code 36 is natural rubber for abrasion and dry powder. Code 31 is Buna-N for oil-wet service.',
        'The listed 3 in NE-D base is 25093. Number J022182-1115311 is also quoted, but 22182 is not printed in the 2018 brochure.',
        'The 3 in NE-D has its own seat, 25095, which is not the 3 in NE-C or NE-I seat.',
        'Spring pin J005448-18720 fits 2 to 4 in. Stem retainer J013706 fits 10 in only.',
      ],
    },
    {
      type: 'lead',
      html: 'A silo outlet or transfer line carrying cement, barite or bentonite wears a valve by abrasion, not by pressure. The seat material is the first thing to get right, then the size and face to face. This page covers the NE-D numbers at 3 and 5 in that Indus Hydraulics quotes from Dubai, and the two small spare parts that go with the range.',
    },

    { type: 'section_head', number: '/01', title: 'The four valve numbers.', anchor: 'numbers' },
    {
      type: 'comparison_table',
      caption: 'DEMCO NE-D wafer, nickel-plated ductile iron disc, 416 SS stem, 200 psi shut-off',
      columns: ['Part number', 'Size', 'Seat', 'Face to face', 'Weight, bare stem', 'Seating torque'],
      rows: [
        { cells: ['J025093-1115361', '3 in', 'Natural rubber', '47 mm', '6.9 lb (3.1 kg)', '300 in·lbf'] },
        { cells: ['J022182-1115311', '3 in', 'Buna-N', '47 mm', '6.9 lb (3.1 kg)', '300 in·lbf'] },
        { cells: ['J022184-1115361', '5 in', 'Natural rubber', '57 mm', '13.7 lb (6.2 kg)', '700 in·lbf'] },
        { cells: ['J022184-1115311', '5 in', 'Buna-N', '57 mm', '13.7 lb (6.2 kg)', '700 in·lbf'] },
      ],
    },
    {
      type: 'paragraph',
      html: 'Listings: <a href="/p/demco-j025093-1115361-ne-d-wafer-butterfly-valve-3-inch">J025093-1115361</a>, <a href="/p/demco-j022182-1115311-ne-d-wafer-butterfly-valve-3-inch">J022182-1115311</a>, <a href="/p/demco-j022184-1115361-ne-d-wafer-butterfly-valve-5-inch">J022184-1115361</a> and <a href="/p/demco-j022184-1115311-ne-d-wafer-butterfly-valve-5-inch">J022184-1115311</a>. All four are quoted from Dubai on enquiry. Each has a ductile iron body and a ten-position locking handle, and fits between ASME Class 125 and 150 flanges. The body is ASME Class 150 (285 psi non-shock). The weights and dimensions for J022182-1115311 are those of the listed 3 in NE-D, for the reason set out below.',
    },
    {
      type: 'paragraph',
      html: 'The suffix 1115361 reads: 1 wafer, 1 ductile iron, 1 a 416 stainless steel stem, 5 a nickel-plated ductile iron disc, 36 natural rubber and 1 the handle. In 1115311 the only change is 31, Buna-N. The full code tables are in <a href="/blog/demco-butterfly-valve-part-numbers">DEMCO butterfly valve part numbers</a>.',
    },

    { type: 'section_head', number: '/02', title: 'Natural rubber or Buna-N.', anchor: 'seat' },
    {
      type: 'comparison_table',
      caption: 'The two seats on these NE-D numbers',
      columns: ['Seat', 'Code', 'Temperature range', 'Use for', 'Not for'],
      rows: [
        { cells: ['Natural rubber', '36', '−30 to 150 °F (−34 to 65 °C)', 'Abrasion, dry material handling', 'Oils and solvents'] },
        { cells: ['Buna-N', '31', '0 to 180 °F (−18 to 82 °C)', 'Hydrocarbon, petroleum and oil-wet service', 'See your fluid data'] },
      ],
    },
    {
      type: 'paragraph',
      html: 'For dry cement, barite or bentonite, natural rubber is the abrasion-resistant choice. It is not for oil or solvents. If the powder or the carrying air can bring oil with it, or if the same valve also sees oil-based fluid, fit Buna-N. Do not choose by temperature alone: check what touches the seat, then check that the temperature is inside the range.',
    },
    {
      type: 'paragraph',
      html: 'The seat is a hard-backed cartridge that replaces in the field, so a worn seat can be changed without scrapping the valve. The steps and the seat suffix codes are in <a href="/blog/demco-butterfly-valve-seat-replacement">seat replacement and maintenance</a>. Dry service also raises opening torque significantly above the wet figures in the table. For dry and vacuum duty, 50 psi discs are recommended for lower torque and longer seat life, and are a different base number. See <a href="/blog/demco-butterfly-valve-torque-actuator-sizing">torque and actuator sizing</a> before fitting an actuator to a silo valve.',
    },
    {
      type: 'callout',
      tone: 'note',
      title: 'Wafer only.',
      body: 'NE-D is a wafer valve. It is not for end-of-line service, so both flanges and their bolts have to stay in place. If you need to take down the pipe on one side, look at a lug valve from another series and check its flange pattern first.',
    },

    {
      type: 'paragraph',
      html: 'At each size the two seats share the face to face, weight and seating torque, so changing seat material does not change the space in the line or the operator figure. The 5 in is the larger pair, at 13.7 lb and 700 in·lbf against 6.9 lb and 300 in·lbf at 3 in. Seating torque here is at 200 psi shut-off. NE-D is a short-neck series, and its body is notched to fit lightweight flange patterns. Check the flange drilling on your silo outlet or transfer line before ordering, and tell us if it is not an ASME Class 125 or 150 pattern.',
    },
    { type: 'section_head', number: '/03', title: 'The 3 in base number question.', anchor: 'three-inch' },
    {
      type: 'paragraph',
      html: 'Two different base numbers turn up for a 3 in NE-D. The 2018 brochure lists 25093 as the 3 in base. Base 22182 is not printed in it, yet J022182-1115311 is still quoted as a 3 in NE-D wafer. We do not guess at what separates them. If you are replacing an installed valve, send its face to face length and a photograph of the plate, because face to face and seat are what decide the fit. The listed 3 in NE-D measures 47 mm.',
    },
    {
      type: 'paragraph',
      html: 'The Buna-N build on the listed base is J025093-1115311. If you hold that number, or need it, send it to us and we quote on enquiry.',
    },
    {
      type: 'paragraph',
      html: 'The 3 in NE-D also has its own seat, 25095-XXX, where the other 3 in valves use a different one. The XXX is the elastomer suffix, with -036 for natural rubber and -031 for Buna-N. Do not order a 3 in seat by size alone. State the series and quote 25095. The 5 in NE-D uses the common 5 in seat, 1794-XXX.',
    },

    {
      type: 'paragraph',
      html: 'Before you change seat material on an existing line, check the plate. A valve fitted with a Buna-N seat may have been chosen for a reason, such as oil in the air supply or a line that also carries fluid. A valve fitted with natural rubber should not be moved onto an oil-based duty. The number on the plate and the fluid in the line should agree, and if they do not, tell us both.',
    },
    { type: 'section_head', number: '/04', title: 'The number that loses a digit.', anchor: 'dropped-digit' },
    {
      type: 'paragraph',
      html: 'The 5 in Buna-N number is sometimes typed as J022184-111531. That is one digit short. A full suffix has seven characters, so the correct number is J022184-1115311. If a requisition carries six digits after the dash, compare it with the nameplate before you order, because the missing digit is the operator code.',
    },
    {
      type: 'paragraph',
      html: 'The same check works for the other three. Count seven after the dash, then read the fifth and sixth: 31 is Buna-N and 36 is natural rubber. A one-digit slip there changes the seat, which on a powder line decides how long the valve lasts.',
    },

    { type: 'section_head', number: '/05', title: 'Small spares and which sizes they fit.', anchor: 'spares' },
    {
      type: 'paragraph',
      html: '<a href="/p/demco-j005448-18720-spring-pin-2-4-inch-butterfly-valve">J005448-18720</a> is a 302 stainless steel spring pin, 1.25 in long, two per valve. It fits the 2, 2-1/2, 3 and 4 in NE-C, NE-I and NE-D valves, so it fits the 3 in numbers here but not the 5 in. <a href="/p/demco-j013706-stem-retainer-10-inch-butterfly-valve">J013706</a> is a steel stem retainer ring for the 10 in NE-C, NE-I and NE-D only. It fits none of the four valves on this page. Both are quoted from Dubai on enquiry.',
    },
    {
      type: 'comparison_table',
      caption: 'Stem hardware by size, so the wrong spare is not ordered',
      columns: ['Valve size', 'Spring pin', 'Stem retainer', 'Stem O-ring'],
      rows: [
        { cells: ['3 in', 'J005448-18720', '22117', '5526-115'] },
        { cells: ['5 in', '5448-18724', '13705', '5526-212'] },
        { cells: ['10 in', '5448-25028', 'J013706', '5526-214'] },
      ],
    },
    {
      type: 'paragraph',
      html: 'The two-piece stem is held by the retainer so that it cannot blow out. O-rings and bronze bearings sit in the neck. Renew the stem O-rings, pins and retainer whenever the stem is pulled, and order them with the seat so the valve is opened once.',
    },

    {
      type: 'paragraph',
      html: 'When a silo valve starts to pass powder, look at the seat first and at the disc edge next. A damaged disc edge can cut a new seat, so inspect it before you fit the replacement. If the handle moves but the disc does not, check the pins and stem hardware. Isolate the silo outlet and relieve any air pressure before you take the valve out of the line.',
    },
    { type: 'section_head', number: '/06', title: 'What to send us.', anchor: 'what-to-send' },
    {
      type: 'paragraph',
      html: 'Indus Hydraulics quotes DEMCO butterfly valves and spares from Dubai, UAE. Send the part number, quantity and what the line carries. If there is no readable plate, send the size, face to face, flange drilling, the seat colour and marking, and whether the powder can be oil contaminated. For the silo end of the system, see our <a href="/c/cementing-silos">cementing silos</a> shelf.',
    },
    {
      type: 'faq_block',
      heading: 'Common questions',
      items: [
        {
          question: 'Which seat should I fit on a barite silo outlet?',
          answer:
            'Natural rubber, code 36, for dry powder. Use Buna-N, code 31, if oil or solvent can reach the seat.',
        },
        {
          question: 'Is J022182-1115311 the same as J025093-1115311?',
          answer:
            'We cannot state that. 22182 is not printed in the 2018 brochure, which lists 25093 as the 3 in NE-D base. Send the face to face length of your valve.',
        },
        {
          question: 'What is the face to face of a 5 in NE-D?',
          answer: '57 mm. The 3 in is 47 mm.',
        },
        {
          question: 'Does J013706 fit a 5 in valve?',
          answer: 'No. It is for 10 in only. The 5, 6 and 8 in retainer is 13705.',
        },
        {
          question: 'Does J005448-18720 fit a 5 in valve?',
          answer: 'No. It covers 2 to 4 in. The 5 and 6 in use 5448-18724.',
        },
        {
          question: 'Are these NE-D valves ex-stock?',
          answer: 'No. They are quoted from Dubai on enquiry, as are the two spares.',
        },
      ],
    },
    {
      type: 'product_embed',
      heading: 'NE-D natural rubber and Buna-N valves',
      skus: ['IH-DEMCO-J025093-1115361', 'IH-DEMCO-J022184-1115361', 'IH-DEMCO-J022184-1115311'],
    },
    {
      type: 'product_embed',
      heading: '3 in Buna-N valve and small spares',
      skus: ['IH-DEMCO-J022182-1115311', 'IH-DEMCO-J005448-18720', 'IH-DEMCO-J013706'],
    },
    {
      type: 'category_link',
      slug: 'butterfly-valves',
      label: 'Butterfly valves',
      blurb: 'DEMCO butterfly valves with seats, discs, stems and small spares.',
    },
    {
      type: 'category_link',
      slug: 'cementing-silos',
      label: 'Cementing silos',
      blurb: 'Silos for dry bulk cement handling.',
    },
    {
      type: 'related_articles',
      slugs: [
        'demco-butterfly-valve-seat-replacement',
        'demco-butterfly-valve-part-numbers',
        'demco-butterfly-valve-torque-actuator-sizing',
        'demco-ne-c-butterfly-valves-ex-stock-dubai',
      ],
    },
    {
      type: 'cta_block',
      heading: 'Replacing a silo valve?',
      body: 'Send the number or the face to face and what the line carries. We will confirm the seat and quote from Dubai.',
      quoteLabel: 'Request a quote',
    },
  ],
}

export default ARTICLE
