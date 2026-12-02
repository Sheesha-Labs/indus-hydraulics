import type { BlogArticleSeed } from '../shared'

/**
 * Reading a gas press-fitting approval. Sources: CSA Certificate of Compliance 2492156 (master contract
 * 205817, project 80297935, issued 2026-04-20; class 3305 11 and 3305 91; standard CSA / ANSI LC 4-2022 /
 * CSA 6.32-2022, third edition; MegaPressG rated pressure 125 psi; model schedule and certification
 * history), the MegaPressG product instructions PI-MP 531441 (UL 180 text: 125 psi / 861 kPa, 30 minute
 * fire rating), engineering specification ES-MP 0223 (ANSI LC 4 / CSA 6.32, ASTM F3226, ASTM A420 or
 * ASME B16.3, ASME B16.33 valves), the Viega Approved Applications chart (propane, butane and natural gas
 * 125 psi, compliant with CSA 6.32 / ANSI LC-4) and the Viega Middle East presentation (testing by IMQ).
 */
const ARTICLE: BlogArticleSeed = {
  slug: 'ansi-lc4-csa-632-gas-press-fittings',
  title: 'ANSI LC 4 / CSA 6.32 explained: reading a gas press-fitting approval',
  excerpt:
    'A gas press fitting is only as acceptable as its paperwork. What ANSI LC 4 / CSA 6.32 covers, what a CSA certificate such as 2492156 actually lists, how it differs from UL 180, and what it does not say about the UAE.',
  categorySlug: 'building-services-press-fittings',
  authorSlug: 'ayush-bhatia',
  seoTitle: 'ANSI LC 4 / CSA 6.32 Gas Press Fittings',
  seoDescription:
    'What ANSI LC 4 / CSA 6.32 means for gas press fittings, how to read CSA certificate 2492156 for Viega MegaPressG, and what to confirm for a UAE project.',
  focusKeyword: 'ansi lc 4 press fittings',
  publishedAt: '2026-12-02T11:00:00.000Z',
  bodyBlocks: [
    {
      type: 'direct_answer',
      question: 'What is ANSI LC 4 / CSA 6.32?',
      answer:
        'It is the joint American and Canadian standard for press-connect metallic fittings and valves used in fuel gas distribution systems. The edition on Viega\'s certificate is CSA / ANSI LC 4-2022 / CSA 6.32-2022, third edition. A fitting that meets it can be certified by a body such as CSA. For MegaPressG, CSA certificate 2492156 lists the models covered and a rated pressure of 125 psi.',
    },
    {
      type: 'key_takeaways',
      items: [
        'ANSI LC 4 and CSA 6.32 are one standard published under two numbers. The certificate names it as CSA / ANSI LC 4-2022 / CSA 6.32-2022, third edition.',
        'A certificate lists specific model numbers and sizes. A fitting that is not on the schedule is not covered, whatever its brand.',
        'CSA 2492156 is held by Viega, was issued on 2026-04-20, and shows a rated pressure of 125 psi for MegaPressG. It matches the 0 to 125 psi in Viega\'s product instructions.',
        'UL 180 is a different standard, for combustible-liquid piping. It does not replace LC 4 for fuel gas.',
        'None of these documents is a UAE approval. Viega states that its UAE testing to ANSI LC 4 was done by IMQ with UAE-supplied pipe; the project confirms the approval route with the authority and the consultant.',
      ],
    },
    {
      type: 'lead',
      html: 'Submittals for gas press fittings tend to arrive with a stack of certificates and a line saying "complies with ANSI LC 4". A consultant has to decide quickly whether the paperwork covers the fitting on the drawing. Knowing what each document actually says makes that quick. This article reads the CSA certificate behind Viega\'s <a href="/c/gas-press-fittings">MegaPressG fittings</a> line by line, and sets it against the other listings Viega holds. For the system as a whole, see the <a href="/blog/lpg-gas-piping-press-fittings-uae">gas press fitting hub</a>.',
    },

    { type: 'section_head', number: '/01', title: 'What the standard covers.', anchor: 'standard' },
    {
      type: 'paragraph',
      html: 'The title on the certificate is "Press-connect metallic fittings and valves for use in fuel gas distribution systems". It is the performance benchmark Viega\'s engineering specification names for MegaPressG fittings and valves: the fittings must meet ANSI LC 4 / CSA 6.32 for performance and ASTM A420 or ASME B16.3 for material, with ASTM F3226 as the general specification for metallic press-connect fittings. Valves must also meet ASME B16.33. The standard\'s own text is a CSA / ANSI publication. Viega\'s documents cite it and do not reproduce its test list, so ask for the standard if a submittal depends on a particular test.',
    },

    { type: 'section_head', number: '/02', title: 'Reading certificate 2492156.', anchor: 'certificate' },
    {
      type: 'comparison_table',
      caption: 'Fields on the CSA certificate for MegaPressG',
      columns: ['Field', 'What it says', 'Why it matters'],
      rows: [
        { cells: ['Certificate / master contract', '2492156 / 205817', 'Quote both numbers in a submittal.'] },
        { cells: ['Issued to', 'Viega LLC, Broomfield, Colorado', 'The holder must be the maker of the fitting offered.'] },
        { cells: ['Date issued', '2026-04-20', 'The current revision; older copies may be superseded.'] },
        { cells: ['Class', '3305 11 and 3305 91: gas accessory devices, press-connect type metallic fittings', 'The 91 class is certification to US standards; 11 is for Canada.'] },
        { cells: ['Standard', 'CSA / ANSI LC 4-2022 / CSA 6.32-2022, third edition', 'Check the edition against what the specification calls for.'] },
        { cells: ['Rated pressure', '125 psi', 'The ceiling for MegaPressG as a gas system.'] },
        { cells: ['Schedule of models', 'Models by number, in sizes ½ to 4 inch', 'Match each item on the bill of quantities to a model listed.'] },
      ],
    },
    {
      type: 'paragraph',
      html: 'The model schedule is where most mistakes happen. It lists fittings by model: 6611 and 6612 male and female NPT adapters, 6615 couplings and the 6615 variants, 6616 and 6626 elbows, 6617.2 and 6618 tees, 6656 caps, 6659.5 flanges, 6660 and 6662 unions. Models with an XL suffix cover 2½ to 4 inch. The schedule in the document we hold does not list the 6675 ball valves, which have their own Viega technical data, so a bill of quantities with valves needs those documents as well. Part numbers on our listings, such as the <a href="/p/viega-megapressg-male-adapter-npt-gas">male adapter</a>, the <a href="/p/viega-megapressg-flange-class-150-125-gas">flange</a> and the <a href="/p/viega-megapressg-union-ground-joint-gas">union</a>, carry the model number so you can match them.',
    },
    {
      type: 'paragraph',
      html: 'The certificate\'s history is also informative. The original certification of MegaPressG couplings dates from 2012-01-19. The certificate was updated to ANSI LC 4-2012 / CSA 6.32-2012 in 2013, sizes 2½, 3 and 4 inch were added in 2019, and in 2025 production of 18 drawings moved from Großheringen, Germany to McPherson, Kansas. A certificate with a long history of revisions has been maintained, which is what a consultant wants to see.',
    },

    { type: 'section_head', number: '/03', title: 'Other listings and what they cover.', anchor: 'listings' },
    {
      type: 'comparison_table',
      caption: 'Viega documents behind MegaPressG and their scope',
      columns: ['Document', 'Standard', 'Scope'],
      rows: [
        { cells: ['CSA certificate 2492156', 'ANSI LC 4 / CSA 6.32', 'Press-connect fittings in fuel gas distribution; rated 125 psi'], highlight: true },
        { cells: ['UL MH65252', 'UL 180', 'Combustible-liquid piping: max 125 psi / 861 kPa, fire rating 30 minutes'] },
        { cells: ['IAPMO listing 5318', 'Viega lists UPC', 'IAPMO R&T certificate of listing'] },
        { cells: ['ICC-ES ESL-1443', 'Viega lists ICC-ES PMG', 'ICC-ES listing report'] },
        { cells: ['ASTM F3226', 'Metallic press-connect fittings', 'General material and performance specification, named in ES-MP 0223'] },
      ],
    },
    {
      type: 'paragraph',
      html: 'Viega\'s Approved Applications chart marks propane, butane and natural gas at 125 psi as compliant with CSA 6.32 / ANSI LC-4, and heating fuel oil and diesel as compliant with UL 180 when the HNBR seal is used. Use LC 4 for gas and UL 180 for fuel oil. The metric Viega gas systems, Profipress G and Sanpress Inox G, are approved to European DVGW rules and are limited to 5 bar, so they follow a different path; see <a href="/blog/metric-vs-inch-viega-press-systems">metric or inch</a>.',
    },

    { type: 'section_head', number: '/04', title: 'What it does not say about the UAE.', anchor: 'uae' },
    {
      type: 'paragraph',
      html: 'A CSA certificate shows conformity to a North American standard. It is not an acceptance by a UAE authority. Viega Middle East states that it had MegaPressG tested to ANSI LC 4 by IMQ, a laboratory Civil Defence recognises, with pipe supplied in the UAE, and that this followed contact with Civil Defence and local consultants. That is the supporting evidence for a submittal. Whether a particular building\'s gas piping may be pressed is for the authority and the consultant on that project to confirm. We supply the Viega certificates and test evidence to support the submittal.',
    },
    {
      type: 'callout',
      tone: 'note',
      title: 'A submittal checklist.',
      body: 'Certificate number and issue date; the standard and edition; every model on the bill of quantities found on the schedule; the rated pressure against the design pressure; the pipe specification, A53 or A106, Schedule 10 to 40; and the authority\'s written position on press-connect fittings.',
    },
    {
      type: 'faq_block',
      heading: 'Common questions',
      items: [
        { question: 'Are ANSI LC 4 and CSA 6.32 two different standards?', answer: 'No. They are one standard with two numbers, published jointly in the US and Canada. Viega\'s certificate cites it as CSA / ANSI LC 4-2022 / CSA 6.32-2022, third edition.' },
        { question: 'Does CSA certificate 2492156 cover the valves?', answer: 'Its model schedule covers fittings such as adapters, couplings, elbows, tees, caps, flanges and unions. Ball valves such as the 6675 have separate Viega technical data, so ask for those documents with a valve order.' },
        { question: 'Is a CSA certificate valid in the UAE?', answer: 'It is evidence that the fitting meets ANSI LC 4 / CSA 6.32. Acceptance of a gas system in a UAE building is confirmed with the authority and the consultant, and Viega\'s UAE testing by IMQ is part of that evidence.' },
        { question: 'What pressure does the certificate allow?', answer: 'It shows a rated pressure of 125 psi for MegaPressG, the same as the 0 to 125 psi in Viega\'s product instructions.' },
      ],
    },
    {
      type: 'product_embed',
      heading: 'Certificate-listed MegaPressG fittings and valve',
      skus: ['IH-VGA-6611', 'IH-VGA-6612', 'IH-VGA-6615', 'IH-VGA-6616', 'IH-VGA-6659-5', 'IH-VGA-6660', 'IH-VGA-6675'],
    },
    { type: 'category_link', slug: 'gas-press-fittings', label: 'Gas press fittings', blurb: 'MegaPressG, Profipress G, Sanpress Inox G and gas valves.' },
    {
      type: 'related_articles',
      slugs: ['lpg-gas-piping-press-fittings-uae', 'megapressg-installation-guide', 'megapressg-pipe-schedule-preparation', 'metric-vs-inch-viega-press-systems'],
    },
    {
      type: 'cta_block',
      heading: 'Preparing a gas submittal?',
      body: 'Send the model list from your bill of quantities. We quote from Dubai for UAE and GCC delivery and send the Viega certificates, so your consultant can check each model against the schedule.',
      quoteLabel: 'Request a quote',
    },
  ],
}

export default ARTICLE
