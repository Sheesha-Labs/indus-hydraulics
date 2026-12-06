import type { BlogArticleSeed } from '../shared'

/**
 * Weco check valves: top-entry, in-line flapper and dart, how to choose by fluid, and the repair-kit map.
 * Facts used (research folder TechnipFMC/_blog): facts/IH-FMC-CV-TE.json, CV-ILF, CV-DART, CV-KITS
 * (part numbers, sizes, pressures, ends, kits and elastomer sets); catalogue-general.md (Weco check valves
 * section, flow rates at 40 ft/s for swing check valves, warnings and cautions).
 * The 1-inch and 1-1/2-inch in-line flapper pressure ratings are flagged in the listing as inconsistent
 * in the catalogue, so they are left out here.
 * Weco, Chiksan and Coflexip are registered trademarks of TechnipFMC.
 */
const ARTICLE: BlogArticleSeed = {
  slug: 'weco-check-valve-selection',
  title: 'Weco top-entry, in-line flapper or dart: picking the frac check valve and its repair kit',
  excerpt:
    'TechnipFMC makes three Weco check valves for frac and well-servicing iron: top-entry, in-line flapper and dart. This guide sets out which fluid each one suits, how to read the sizes, ends and flow direction, and which repair kit and elastomer set go with each.',
  categorySlug: 'frac-iron-flowline',
  authorSlug: 'ayush-bhatia',
  seoTitle: 'Weco Top-Entry, Flapper, Dart Check Valve',
  seoDescription:
    'Choose between Weco top-entry, in-line flapper and dart check valves by fluid, size and ends, with the repair kit and elastomer set part numbers for each.',
  focusKeyword: 'weco top entry check valve',
  publishedAt: '2026-12-06T14:00:00.000Z',
  bodyBlocks: [
    {
      type: 'direct_answer',
      question: 'Which Weco check valve should I use for frac iron?',
      answer:
        'Use the top-entry check valve for most high-pressure fracturing, testing, cementing and circulating lines, because the flapper and seals can be changed through the top cap without removing the valve from the line. Use the in-line flapper valve for slick water, sand, proppant, gel and cement where a straight open flow path matters. Use the dart check valve for nitrogen and carbon dioxide, not for abrasive slurry.',
    },
    {
      type: 'key_takeaways',
      items: [
        'The three valves are different mechanisms, not different sizes of one valve. Choose by fluid first: slurry points to a flapper (top-entry or in-line), gas points to the dart.',
        'TechnipFMC states the redesigned top-entry valve gives 2 to 3 times the life in acid service and 4 to 5 times the life in standard service of the earlier design.',
        'The extended-life 3 inch 15,000 psi top-entry valve has a hammer-union-style body cap that comes off without special tools, and three repair kits: P561370, P561369 and P561861.',
        'The dart valve’s stainless steel internals and special elastomer seal handle gas velocities above 250 ft/s, according to TechnipFMC.',
        'Every Weco check valve has a published repair kit and elastomer set. Quote with the valve part number so the right kit is matched.',
      ],
    },
    {
      type: 'lead',
      html: 'A check valve on frac iron protects the pump from back-flow, and it is also one of the parts that wears fastest, because every barrel of sand-laden fluid passes through it. TechnipFMC’s Weco® range has three designs, and the right one depends mostly on what is going through the line. This guide compares them, then maps the kits. For the basics of how check valves work, see <a href="/blog/oilfield-check-valves-explained">oilfield check valves explained</a>. Our listings are on the <a href="/c/oilfield-check-valves">oilfield check valves</a> shelf, and the full range is on the <a href="/brands/technipfmc">TechnipFMC brand page</a>.',
    },
    { type: 'section_head', number: '/01', title: 'Three designs, three jobs.', anchor: 'designs' },
    {
      type: 'prose',
      html: '<ul><li><strong>Top-entry check valve.</strong> A swing (flapper) valve whose internals come out through a cap on top of the body. The flapper, pivot pin, seat cartridges and seal ring are replaced with the valve still in the line. TechnipFMC recommends it for high-pressure well-servicing lines, fracturing lines, testing lines, and cementing and circulating lines. A patent-pending pivot-pin retainer improves wear and body-cavity sealing, and reduces how often the valve needs maintenance.</li><li><strong>In-line flapper check valve.</strong> The flapper swings clear of the bore, which gives an open flow path and a low pressure differential across the valve. The flapper face is carboxylated nitrile, abrasion-resistant against the range of well fluids, and the seat is a separate part from the body so it can be replaced on its own. Recommended for slick water, sand, proppant and gel, and cement.</li><li><strong>Dart check valve.</strong> A hollow dart slides on a fixed stem and closes against the seat under back-pressure. Explosive-decompression-resistant materials and design, stainless steel internals and a special elastomer seal suit nitrogen and carbon dioxide, and wet or dry non-erosive flow. The main seal sits on the seat, away from the flow, and is replaced without replacing the seat or dart.</li></ul>',
    },
    {
      type: 'comparison_table',
      caption: 'Weco check valves compared, from the TechnipFMC catalogue',
      columns: ['Feature', 'Top-entry', 'In-line flapper', 'Dart'],
      rows: [
        { cells: ['Best for', 'Frac, testing, cementing and circulating lines', 'Slick water, sand, proppant/gel, cement', 'Nitrogen, CO2, non-erosive flow'] },
        { cells: ['Sizes listed', '2", 3", 4"', '1", 1-1/2", 2", 3"', '1", 1-1/2", 2", 3"'] },
        { cells: ['Ends listed', 'Fig 602, 1002, 1502, 1505', 'Fig 2002 (20,000 psi) and Fig 1502', 'Fig 1502'] },
        { cells: ['Pressures listed', '6,000, 10,000, 15,000 psi', 'Up to 20,000 psi', '15,000 psi'] },
        { cells: ['Service in the catalogue', 'Standard; sour gas at 10,000 psi (2" and 3")', 'Standard', 'Standard'] },
        { cells: ['How it is serviced', 'Top cap, valve stays in line', 'Replaceable seat, separate from the body', 'Seal replaced without changing seat or dart'] },
      ],
    },
    { type: 'section_head', number: '/02', title: 'Top-entry: the extended-life 3 inch 15,000 psi valve.', anchor: 'top-entry' },
    {
      type: 'paragraph',
      html: 'TechnipFMC redesigned the top-entry valve with new proprietary materials for better structural support, erosion tolerance and resistance to corrosive chemicals, and quotes 2 to 3 times the life in acid service and 4 to 5 times in standard service. The extended-life 3 inch 15,000 psi valve is the one to know: P558733 is the standard-flow version and P561165 the reverse-flow version. The body cap is hammer-union style, it detaches without special tools, and the internals are hand-removable. TechnipFMC says this removes the need for special tools and reduces non-productive time.',
    },
    {
      type: 'paragraph',
      html: 'The top-entry range runs from 2 to 4 inch. The 2 inch valves are 15,000 psi with Fig 1502 ends; the 3 inch valves come in 6,000 psi (Fig 602), 10,000 psi sour (Fig 1502) and 15,000 psi (Fig 1502 and 1505); the 4 inch valves in 6,000, 10,000 and 15,000 psi. The size table on <a href="/p/technipfmc-weco-top-entry-check-valve-2-3-4-inch">the top-entry listing</a> gives every number, with 18 standard and 15 -LT part numbers.',
    },
    { type: 'section_head', number: '/03', title: 'Ends, flow direction and bore.', anchor: 'ends-flow' },
    {
      type: 'paragraph',
      html: 'Each top-entry size is offered as standard flow or reverse flow, so the valve suits the direction the iron is laid, and the ends are M×F or F×M. The two do not map one to one: the catalogue shows reverse-flow valves with both F×M ends (P537198, 2 inch) and M×F ends (P561165, 3 inch). Check the flow arrow on the body and the end gender against your line before you order, and read the figure on both ends. A Fig 1002 valve does not belong in Fig 1502 iron. The figure numbers are explained in <a href="/blog/hammer-union-figure-numbers">hammer union figure numbers</a>.',
    },
    {
      type: 'comparison_table',
      caption: 'Swing check valve bore and flow at TechnipFMC’s maximum recommended velocity of 40 ft/s',
      columns: ['Size and figure', 'Bore (in)', 'Flow, gpm', 'Flow, bbl/min'],
      rows: [
        { cells: ['1-1/2" 1502', '1.300', '165', '3.94'] },
        { cells: ['2" 1502', '1.750', '300', '7.14'] },
        { cells: ['2" 2002, 2202', '1.300', '165', '3.94'] },
        { cells: ['3" 602, 1002, 1502', '2.750', '741', '17.6'] },
        { cells: ['3" 2002, 2202', '3.000', '881', '21.0'] },
        { cells: ['4" 1502', '3.500', '1,200', '28.6'] },
        { cells: ['4" 1002', '3.875', '1,470', '35.0'] },
      ],
    },
    {
      type: 'paragraph',
      html: 'A 2 inch 20,000 psi check has a smaller bore than a 2 inch 15,000 psi one, so at the same velocity it carries roughly half the flow. If a line is sized by rate, check the bore as well as the figure. <a href="/blog/flow-iron-velocity-erosion">Sizing flow iron for rate and erosion</a> shows how the same effect appears in swivels and pup joints.',
    },
    { type: 'section_head', number: '/04', title: 'The repair kit and elastomer set map.', anchor: 'kits' },
    {
      type: 'paragraph',
      html: 'TechnipFMC publishes a repair kit and an elastomer set for every Weco check valve. The <strong>repair kit</strong> renews the wearing parts, such as the flapper, pin and seat parts; the <strong>elastomer set</strong> renews the seals and O-rings only. Use the genuine kits: TechnipFMC warns never to use non-TechnipFMC components or parts in its pressure-containing products.',
    },
    {
      type: 'comparison_table',
      caption: 'Repair kit and elastomer set numbers by valve (TechnipFMC catalogue)',
      columns: ['Valve', 'Size', 'Pressure and ends', 'Repair kit', 'Elastomer set'],
      rows: [
        { cells: ['Top-entry', '2"', '15,000 psi, Fig 1502', 'P528681', 'P528686'] },
        { cells: ['Top-entry, sour gas', '2"', '10,000 psi, Fig 1502', 'P537904', 'P537905'] },
        { cells: ['Top-entry', '3"', '6,000 psi, Fig 602', 'P522215', 'P523359'] },
        { cells: ['Top-entry, sour gas', '3"', '10,000 psi, Fig 1502', 'P508059', 'P508060'] },
        { cells: ['Top-entry, extended life', '3"', '15,000 psi, Fig 1502 / 1505', 'Kit 1 P561370, Kit 2 P561369, Kit 3 P561861', 'Included in Kit 2 and 3 (O-rings)'] },
        { cells: ['Top-entry', '4"', '6,000, 10,000, 15,000 psi, Fig 602 / 1002 / 1502', 'P525441', 'P525505'] },
        { cells: ['In-line flapper', '1" to 3"', '15,000 and 20,000 psi, Fig 1502 / 2002', 'P519720', 'P535387'] },
        { cells: ['Dart', '1", 1-1/2", 2"', '15,000 psi, Fig 1502', 'P518835', 'P518834'] },
        { cells: ['Dart', '3"', '15,000 psi, Fig 1502', 'P519874', 'P519873'] },
      ],
    },
    {
      type: 'paragraph',
      html: 'On the extended-life 3 inch valve the kits are: Kit 1 is the flapper and pin; Kit 2 is the flapper, pin, O-rings and body plug; Kit 3 is the cartridge insert, pin, body plug and O-rings. The sour gas valves have their own kits, so a standard-service kit does not go into a sour gas valve. Every kit is on <a href="/p/technipfmc-weco-check-valve-repair-kits-elastomer-sets">the check valve kits listing</a>.',
    },
    { type: 'section_head', number: '/05', title: 'Inspection and what to send for a quote.', anchor: 'quote' },
    {
      type: 'paragraph',
      html: 'Inspect check valves for erosion at the seat and flapper, a seat that no longer seals, wear at the pivot pin, and damage to the body cavity or seal ring. Set the interval against your own procedure and the TechnipFMC manual for the valve. Remove a leaking part from service. TechnipFMC’s warnings also say never to use severely worn, eroded or corroded products, never to strike or tighten a pressurised connection, and never to exceed rated working pressure.',
    },
    {
      type: 'paragraph',
      html: 'To quote, send the valve part number from the nameplate (with or without -LT), or the size, figure number, pressure, flow direction, end gender, fluid, and whether the service is standard or sour. If the valve is for cold weather, the temperature side is in <a href="/blog/low-temperature-flowline-lt">the -LT flowline guide</a>.',
    },
    {
      type: 'product_embed',
      heading: 'Weco check valves and kits',
      skus: ['IH-FMC-CV-TE', 'IH-FMC-CV-ILF', 'IH-FMC-CV-DART', 'IH-FMC-CV-KITS'],
    },
    {
      type: 'category_link',
      slug: 'oilfield-check-valves',
      label: 'Oilfield check valves',
      blurb: 'Top-entry, in-line flapper and dart check valves with their kit numbers.',
    },
    {
      type: 'category_link',
      slug: 'oilfield-plug-valves',
      label: 'Oilfield plug valves',
      blurb: 'Weco ULT plug valves that sit beside the check valves on a manifold.',
    },
    {
      type: 'faq_block',
      items: [
        {
          question: 'Can I put a flapper check valve in nitrogen service?',
          answer:
            'TechnipFMC designs the dart valve for nitrogen and carbon dioxide and recommends the flapper valves for slurry service. For a gas line, ask for the dart valve and tell us the fluid.',
        },
        {
          question: 'Which kit do I need if I do not know the valve number?',
          answer:
            'Read the part number on the nameplate. Each valve row in our listings names its repair kit and elastomer set. If the plate is unreadable, send the size, figure, pressure and a photo.',
        },
        {
          question: 'Are there sour gas check valves?',
          answer:
            'Yes. TechnipFMC lists 2 inch and 3 inch top-entry valves rated 10,000 psi for sour gas service, with Fig 1502 ends and their own kits. Standard-service and sour-service parts must never be mixed.',
        },
        {
          question: 'Does the extended-life valve need special tools?',
          answer:
            'No. TechnipFMC says the hammer-union-style cap on the 3 inch 15,000 psi valve detaches without special tools and the internals are hand-removable.',
        },
      ],
    },
    {
      type: 'related_articles',
      slugs: ['weco-ult-plug-valve', 'oilfield-check-valves-explained', 'weco-1502-1505-2002-2202', 'flow-iron-velocity-erosion'],
    },
    {
      type: 'cta_block',
      heading: 'Replacing a check valve or its kit?',
      body: 'Send the TechnipFMC part number, or the size, figure, pressure, flow direction and fluid. We match the valve with its repair kit and elastomer set.',
      quoteLabel: 'Ask for a quotation',
    },
  ],
}

export default ARTICLE
