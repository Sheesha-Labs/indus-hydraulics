import type { BlogArticleSeed } from '../shared'

/**
 * Shear relief valves: DEMCO type (O'Drill MCM DRV) and Cameron/OTECO type (O'Drill MCM PRV). Sources:
 * O'Drill MCM catalog DRV 2" & 3" (parts, pin kits, settings, assembly numbers, Cv, dimensions) and the
 * Cameron/OTECO-type shear relief valve catalogue (complete valves, parts, nail chart, cross-over chart).
 */
const ARTICLE: BlogArticleSeed = {
  slug: 'shear-relief-valve-demco-oteco-equivalents',
  title: 'DEMCO and OTECO shear relief valve equivalents: pins, nails, settings and part numbers',
  excerpt:
    'Two shear relief valve designs dominate rig mud lines: the DEMCO type, set by a controlled steel wire pin, and the OTECO/Cameron type, set by a common nail. O’Drill MCM makes both. Here are the settings, the part numbers on both sides and how to choose.',
  categorySlug: 'interchangeable-oilfield-valves',
  authorSlug: 'ayush-bhatia',
  seoTitle: 'DEMCO & OTECO Shear Relief Valve Equivalents',
  seoDescription:
    'DEMCO-type DRV and OTECO/Cameron-type PRV shear relief valves from O’Drill MCM: pin and nail settings, Cv, OTECO and Cameron part-number cross-reference.',
  focusKeyword: 'demco shear relief valve',
  publishedAt: '2026-11-29T15:20:00.000Z',
  bodyBlocks: [
    {
      type: 'direct_answer',
      question: 'What is the equivalent of a DEMCO or OTECO shear relief valve?',
      answer:
        'O’Drill MCM makes both designs. Its DRV, set by a controlled steel wire shear pin, is stated to be 100% interchangeable with DEMCO, in 2 inch (1,000 to 5,000 psi series) and 3 inch (4,000 to 7,500 psi). Its PRV, set by a common nail, is stated to be 100% interchangeable with Cameron and OTECO, in 2 inch (125 to 5,000 psi) and 3 inch (500 to 5,000 psi).',
    },
    {
      type: 'key_takeaways',
      items: [
        'Both are shear-type relief valves: at the set pressure a pin or nail shears, the valve opens fully and the pressure dumps; a new pin or nail resets it.',
        'DEMCO-type (DRV): one controlled steel wire pin — #6 or #10 in the 2-inch, #30 to #60 in the 3-inch — and an assembly number that encodes pressure series, body, stem and sub material.',
        'Cameron/OTECO-type (PRV): US common nails, 3-penny to 60-penny, one nail or two; shear pressure may vary ±5% with the nail.',
        'O’Drill MCM prints the OTECO and the Cameron part number for every PRV part, and uses OTECO’s model numbers (PRV-20513 and so on).',
        'Neither family carries an API monogram claim. Choose by the design already installed, then by the set pressure you need.',
      ],
    },
    {
      type: 'lead',
      html: 'A shear relief valve is the cheapest insurance on a mud pump: a fixed setting, a clean full-bore release and a reset that costs a pin. Rigs run two designs, and the parts do not cross between them. This article sets out both as O’Drill MCM makes them — the <a href="/p/odrill-mcm-drv-shear-relief-valve-2-inch-demco-type">DEMCO-type DRV</a> and the <a href="/p/odrill-mcm-prv-shear-relief-valve-2-inch-oteco-cameron-type">Cameron/OTECO-type PRV</a> — with the settings and the cross-references. When a reset valve is the better choice, see <a href="/blog/shear-pin-vs-reset-relief-valve">shear-pin vs reset relief valves</a>.',
    },
    { type: 'section_head', number: '/01', title: 'DEMCO type: the DRV and its pins.', anchor: 'drv' },
    {
      type: 'comparison_table',
      caption: 'O’Drill MCM DRV pressure settings (one shear pin) and Cv',
      columns: ['Valve', 'Pin', 'Set pressures, psi', 'Cv'],
      rows: [
        { cells: ['2" 1,000', '#6 (olive)', '400, 600, 800, 1,000', '92'] },
        { cells: ['2" 2,750', '#10 (copper)', '1,250, 1,750, 2,250, 2,750', '52'] },
        { cells: ['2" 5,000', '#10 (copper)', '2,300, 3,200, 4,100, 5,000', '23'] },
        { cells: ['3" 4,000', '#30 / #40 / #50 / #60', '2,400, 3,100, 3,600, 4,000', '66'] },
        { cells: ['3" 5,000', '#30 / #40 / #50 / #60', '2,800, 3,200, 4,100, 5,000', '56'] },
        { cells: ['3" 7,500', '#30 / #40 / #50 / #60', '5,000, 5,400, 6,120, 6,750', '—'] },
      ],
    },
    {
      type: 'paragraph',
      html: 'The assembly number is built from a base and four codes: pressure series (10, 27, 40, 50, 75), body material (2 = steel), stem material (3 = stainless) and sub material (2 = C1213 steel, 3 = 303 stainless). The 2-inch base is 2656 for 1,000 psi and 1735 for 2,750 and 5,000 psi; the 3-inch is 2404, and 3750 for 7,500 psi, which comes with the stainless sub only. Flow is Q = Cv × √(ΔP × 8.34 / D), with Q in US gpm, ΔP in psi and D the fluid density in lb/gal — so the 2-inch 5,000 psi valve (Cv 23) dumps far less than the 1,000 psi valve (Cv 92).',
    },
    {
      type: 'paragraph',
      html: 'Pins are controlled steel wire, colour coded, ten to a kit: 17458 (#6) and 17459 (#10) for the 2-inch valves, and 2955 with ten each of #30 to #60 for the 3-inch. Two 3-inch parts were renumbered — the shear bar is now 17067 (was 2672) and the shear bar pin 5418-37527 (was 5418-43735). All of it is on <a href="/p/odrill-mcm-drv-shear-relief-valve-parts-pins-demco-type">DRV parts and pins</a>.',
    },
    { type: 'section_head', number: '/02', title: 'Cameron and OTECO type: the PRV and its nails.', anchor: 'prv' },
    {
      type: 'comparison_table',
      caption: 'O’Drill MCM PRV complete valves and nail settings (US common nails)',
      columns: ['Valve', 'Size', 'Range', 'Lightest setting', 'Heaviest setting'],
      rows: [
        { cells: ['PRV-20015', '2"', '125–500 psi', '125 psi, one 3d nail', '500 psi, one 16d nail'] },
        { cells: ['PRV-20210', '2"', '250–1,000 psi', '250 psi, one 3d', '1,000 psi, one 16d'] },
        { cells: ['PRV-20513', '2"', '500–1,375 psi', '500 psi, one 16d', '1,375 psi, one 60d'] },
        { cells: ['PRV-21027', '2"', '1,000–2,750 psi', '1,000 psi, one 16d', '2,750 psi, one 60d'] },
        { cells: ['PRV-21050', '2"', '1,000–5,000 psi', '1,000 psi, one 16d', '5,000 psi, two 60d'] },
        { cells: ['PRV-30525', '3"', '500–2,750 psi', '500 psi, one 16d', '2,500 psi, two 60d'] },
        { cells: ['PRV-30550', '3"', '500–5,000 psi', '1,000 psi, one 16d', '5,000 psi, two 60d'] },
      ],
    },
    {
      type: 'callout',
      tone: 'warning',
      title: 'Nails are not precision parts',
      body: 'O’Drill MCM notes that shear pressures may vary ±5% because common nails are not perfectly uniform. Set the valve with margin above the working pressure and below the rating of the line it protects.',
    },
    {
      type: 'paragraph',
      html: 'The PRV numbers are OTECO’s, and O’Drill MCM’s cross-over chart gives three numbers for every part: its own descriptive code, the OTECO part number and the Cameron part number. Bodies, for example, are BV-2110 (OTECO 140121, Cameron 2139) for the low-pressure 2-inch valves and BV-2550 (OTECO 140125, Cameron 2160) for the high-pressure ones. The chart also covers PRV-26010, for which O’Drill supplies parts but not the complete valve. Everything is on <a href="/p/odrill-mcm-prv-shear-relief-valve-spare-parts-oteco-cameron-type">PRV spare parts</a> and in <a href="/interchangeable-valves#chart">the part-number chart</a>.',
    },
    {
      type: 'comparison_table',
      caption: 'PRV cross-over, selected parts (O’Drill descriptive no. / OTECO / Cameron)',
      columns: ['Part', 'Fits', 'O’Drill', 'OTECO', 'Cameron'],
      rows: [
        { cells: ['Piston', 'All 2" and PRV-30550', 'SP-4710', '141025', '2161'] },
        { cells: ['Stem', 'PRV-20513, 21027', 'SS-4104', '141224', '2162'] },
        { cells: ['Cushion ring', 'PRV-20513, 21027, 21050', 'SC-4110', '140325', '2138'] },
        { cells: ['Liner sub', 'PRV-20513, 21027, 21050', 'LS-255', '140425', '2131-1'] },
        { cells: ['Liner sub O-ring', 'PRV-20513, 21027, 21050', 'RO-255', '140725', '6227-30-13-90'] },
        { cells: ['Safety cover', 'All 2"', 'STC-2125', '141125', '16397'] },
        { cells: ['Body', 'PRV-30525, 30550', 'BV-3550', '140135', '18663'] },
      ],
    },
    { type: 'section_head', number: '/03', title: 'Which one do you have?', anchor: 'identify' },
    {
      type: 'decision_tree',
      heading: 'Identify the design before ordering',
      branches: [
        { condition: 'Aluminium or alloy hinged cover over a shear bar, set with a coloured wire pin', outcome: 'DEMCO type — order DRV parts and pins.', sku: 'IH-ODM-DRV-PARTS' },
        { condition: 'Tall cylindrical safety cover over the stem, set with a common nail', outcome: 'Cameron/OTECO type — order PRV parts by OTECO or Cameron number.', sku: 'IH-ODM-PRV-PARTS' },
        { condition: 'The valve resets with a handle and has load springs', outcome: 'That is a reset relief valve — see the Type B and C guide.' },
      ],
    },
    {
      type: 'paragraph',
      html: 'We also supply genuine OTECO relief valves — <a href="/p/oteco-prv-shear-pin-relief-valve-2-inch">OTECO PRV 2-inch</a> and <a href="/p/oteco-prv-relief-valve-spare-parts">OTECO PRV spares</a> — so either source can be quoted. Background on the wider family is in <a href="/blog/oilfield-pressure-relief-valves">oilfield pressure relief valves</a>.',
    },
    {
      type: 'product_embed',
      heading: 'O’Drill MCM shear relief valves',
      skus: ['IH-ODM-DRV-2', 'IH-ODM-DRV-3', 'IH-ODM-DRV-PARTS', 'IH-ODM-PRV-2', 'IH-ODM-PRV-3', 'IH-ODM-PRV-PARTS'],
    },
    {
      type: 'faq_block',
      items: [
        { question: 'Can I use a DEMCO pin in an OTECO-type valve?', answer: 'No. The DEMCO type shears a controlled steel wire pin in a shear bar; the OTECO/Cameron type shears a common steel nail. Parts do not cross between the two designs.' },
        { question: 'Why does the 2-inch DRV 5,000 psi have a low Cv?', answer: 'Its stem and seat are sized for the higher pressure. O’Drill MCM gives Cv 23 against 92 for the 1,000 psi valve; size the relief for the flow you must dump.' },
        { question: 'When does a PRV need two nails?', answer: 'Only in the valves O’Drill’s chart shows a two-nail column for — the PRV-21050 and the 3-inch valves — to reach their upper settings.' },
        { question: 'Is the PRV-26010 available?', answer: 'Parts only. O’Drill MCM lists its parts with OTECO and Cameron numbers but does not supply the complete valve.' },
      ],
    },
    { type: 'related_articles', slugs: ['shear-pin-vs-reset-relief-valve', 'oilfield-pressure-relief-valves', 'reset-relief-valve-type-b-type-c-equivalent', 'interchangeable-oilfield-valves-buying-guide'] },
    {
      type: 'cta_block',
      heading: 'Pins, nails or a whole valve?',
      body: 'Send the valve type and setting, or the DEMCO, OTECO or Cameron number, and we quote the part from stock or the O’Drill MCM equivalent.',
      quoteLabel: 'Ask for a quotation',
    },
  ],
}

export default ARTICLE
