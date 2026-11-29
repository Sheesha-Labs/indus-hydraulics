import { area, eyebrow, faqList, heading, richText, text } from '../fields'
import type { ListFieldDef, MasterPageDef } from '../types'

/**
 * `/interchangeable-valves` — DEMCO, OTECO, Cameron, Baker and Halliburton-type valves in one place.
 *
 * The copy, the equivalence rows and the FAQ are here, editable in Pages & Blocks. What the page
 * computes is live: each row's listings are resolved by SKU (an inactive SKU drops out), the
 * part-number chart is read from `product_cross_references` for the interchangeable brands, and the
 * articles are the published posts of the blog category named below.
 *
 * Interchange wording follows what each maker publishes — see `data/catalogue-odrill-mcm/README.md`.
 */

/** One design and its two sources: the interchangeable range and the genuine one. */
const matrixRows: ListFieldDef = {
  key: 'rows',
  label: 'Equivalence rows',
  kind: 'list',
  itemLabel: 'design',
  max: 16,
  fields: [
    text('design', 'OEM design', { max: 80 }),
    text('oem', 'OEM brand(s)', { max: 80 }),
    text('equivalent', 'Interchangeable range', { max: 80 }),
    area('basis', 'Interchange basis (what the maker states)', { max: 300, optional: true }),
    text('equivalent_skus', 'Interchangeable listings (SKUs, comma-separated)', { max: 300 }),
    text('oem_skus', 'Genuine OEM listings (SKUs, comma-separated)', { max: 300, optional: true }),
  ],
}

export const INTERCHANGEABLE_BLOG_CATEGORY = 'interchangeable-oilfield-valves'
/** Brands whose cross-references make the part-number chart. */
export const INTERCHANGEABLE_BRANDS = ['odrill-mcm'] as const

export const INTERCHANGEABLE_PAGE: MasterPageDef = {
  key: 'interchangeable-valves',
  label: 'Interchangeable valves',
  path: '/interchangeable-valves',
  description:
    'DEMCO, OTECO, Cameron, Baker and Halliburton-type interchangeable valves, with the genuine OEM ranges beside them.',
  sections: [
    {
      key: 'hero',
      label: 'Hero',
      description: 'Headline and standfirst.',
      locked: true,
      fields: [
        eyebrow(),
        heading({ max: 140 }),
        text('heading_emphasis', 'Headline (italic ending)', { max: 100, optional: true }),
        area('body', 'Standfirst', { max: 700 }),
      ],
      defaults: {
        eyebrow: 'Interchangeable oilfield valves',
        heading: 'DEMCO and OTECO-type valves,',
        heading_emphasis: 'and the genuine ones beside them.',
        body: "Mud gate valves, shear and reset relief valves, drill pipe float valves, plug valves and butterfly valves made to fit DEMCO, OTECO, Cameron, Retsco, Baker and Halliburton designs — with every OEM part number the maker prints, matched to ours. We are an authorised O'Drill MCM distributor and also supply the genuine DEMCO and OTECO ranges, so you can choose either from one quote in Dubai.",
      },
    },
    {
      key: 'guide',
      label: 'How interchangeable valves work',
      description: 'The long explanation, with links.',
      fields: [eyebrow(), heading({ max: 160 }), richText('body', 'Body')],
      defaults: {
        eyebrow: 'Before you buy',
        heading: 'What “100% interchangeable” means, and what it does not.',
        body:
          '<p>An interchangeable valve is built to an established OEM design so that it fits where the original fits and its parts swap with the original\'s parts. <a href="/brands/odrill-mcm">O\'Drill MCM</a> of Houston, established in 1982 and ISO 9001:2015 certified, makes its gate, relief, float and plug valves this way and prints the OEM part number beside its own for identification.</p>' +
          '<p>Three things decide whether an equivalent is the right buy:</p>' +
          '<ul><li><strong>The interchange claim is the maker’s, per family.</strong> O’Drill MCM states 100% interchangeability with the DEMCO DM type for its DGV gate valves, with OTECO Model 72 and Cameron Type ‘S’ Flex-Seal for its GV gate valves, with DEMCO for its DRV shear relief valves, with Cameron and OTECO for its PRV shear relief valves, with Cameron and Retsco for its Type B and C reset relief valves, with Baker for its float valves and with Halliburton for its plug valves. The table below lists each one and nothing more.</li>' +
          '<li><strong>The specification decides, not the price.</strong> Where a contract names the OEM — or asks for an API monogram the equivalent does not carry — buy the genuine valve. Where it names the design (a DM-type mud gate valve, a Type B reset relief valve), the equivalent is a fair choice.</li>' +
          '<li><strong>Match by number, then by size and pressure.</strong> Send the OEM part number from the nameplate or parts list; the <a href="#chart">part-number chart</a> on this page finds the equivalent. Without a number, the size, working pressure or set range, end connection and service are enough.</li></ul>' +
          '<p>The genuine ranges are on our <a href="/brands/demco">DEMCO</a> and <a href="/brands/oteco">OTECO</a> brand pages, and the shelves for <a href="/c/oilfield-gate-valves">gate valves</a>, <a href="/c/gate-valve-repair-kits">gate valve repair kits</a>, <a href="/c/oilfield-pressure-relief-valves">pressure relief valves</a>, <a href="/c/oilfield-float-valves">float valves</a>, <a href="/c/oilfield-plug-valves">plug valves</a> and <a href="/c/butterfly-valves">butterfly valves</a> carry both side by side.</p>',
      },
    },
    {
      key: 'matrix',
      label: 'Equivalence table',
      description: 'One row per OEM design: the interchangeable listings and the genuine ones.',
      dataNote: 'Listings are resolved by SKU; a SKU that is not active is dropped from the row.',
      fields: [
        eyebrow(),
        heading({ max: 160 }),
        area('body', 'Introduction', { max: 500 }),
        matrixRows,
      ],
      defaults: {
        eyebrow: 'Design by design',
        heading: 'Every interchangeable range, with the genuine one next to it.',
        body: 'The basis column quotes what the maker states. Listings link to the size tables, where each row carries the OEM number.',
        rows: [
          {
            design: 'DEMCO DM mud gate valve, 2–4 in',
            oem: 'DEMCO',
            equivalent: "O'Drill MCM DGV",
            basis: "O'Drill MCM: 100% interchangeable with DEMCO DM type, valves and parts.",
            equivalent_skus:
              'IH-ODM-DGV-2, IH-ODM-DGV-3, IH-ODM-DGV-4, IH-ODM-DGV-KITS, IH-ODM-DGV-PARTS',
            oem_skus:
              'IH-VAL-DM5000-2, IH-VAL-DM5000-3, IH-VAL-DM5000-4, IH-GVRK-DM5K-KIT-2, IH-GVRK-DM5K-KIT-3',
          },
          {
            design: "OTECO Model 72 / Cameron Type 'S' Flex-Seal gate valve, 2–5 in",
            oem: 'OTECO, Cameron',
            equivalent: "O'Drill MCM GV",
            basis:
              "O'Drill MCM: 100% interchangeable with OTECO Model 72 (and 66) and Cameron Type 'S' Flex-Seal valves and parts.",
            equivalent_skus: 'IH-ODM-GV-2, IH-ODM-GV-3, IH-ODM-GV-4, IH-ODM-GV-PARTS',
            oem_skus:
              'IH-OTC-M72-2, IH-OTC-M72-3, IH-OTC-M72-4, IH-OTC-M72-5, IH-OTC-M72-KITS, IH-OTC-M72-PARTS',
          },
          {
            design: 'DEMCO shear relief valve, 2 and 3 in',
            oem: 'DEMCO',
            equivalent: "O'Drill MCM DRV",
            basis: "O'Drill MCM: 100% interchangeable with DEMCO.",
            equivalent_skus: 'IH-ODM-DRV-2, IH-ODM-DRV-3, IH-ODM-DRV-PARTS',
            oem_skus: '',
          },
          {
            design: 'OTECO / Cameron PRV shear relief valve, 2 and 3 in',
            oem: 'OTECO, Cameron',
            equivalent: "O'Drill MCM PRV",
            basis:
              "O'Drill MCM: 100% interchangeable with Cameron and OTECO; parts cross-referenced to both part-number systems.",
            equivalent_skus: 'IH-ODM-PRV-2, IH-ODM-PRV-3, IH-ODM-PRV-PARTS',
            oem_skus: 'IH-OTC-PRV-2, IH-OTC-PRV-3, IH-OTC-PRV-SPARES, IH-OTC-PRV-PINS',
          },
          {
            design: "Type 'B' and 'C' reset relief valve, 2 and 3 in, up to 7,500 psi",
            oem: 'Cameron, Retsco',
            equivalent: "O'Drill MCM Type B / Type C",
            basis:
              "O'Drill MCM: completely interchangeable with Cameron and Retsco Type 'B' and 'C' reset relief valves and parts.",
            equivalent_skus:
              'IH-ODM-RRV-2B, IH-ODM-RRV-3B, IH-ODM-RRV-3C, IH-ODM-RRV-3C-7500, IH-ODM-RRV-KITS, IH-ODM-RRV-PARTS',
            oem_skus: 'IH-OTC-RRV-2-5K, IH-OTC-RRV-3-5K, IH-OTC-RRV-3-8K',
          },
          {
            design: 'Baker Model F, G and GA drill pipe float valve',
            oem: 'Baker',
            equivalent: "O'Drill MCM Model F / G / GA",
            basis:
              "O'Drill MCM: float valves and parts 100% interchangeable with Baker; Baker numbers printed for every valve and kit.",
            equivalent_skus: 'IH-ODM-FV-F, IH-ODM-FV-G, IH-ODM-FV-KITS, IH-ODM-FV-PARTS',
            oem_skus: 'IH-OTC-FV-PLUNGER, IH-OTC-FV-FLAPPER, IH-OTC-FV-KITS',
          },
          {
            design: 'Halliburton plug valve, 1 and 2 in, 10,000–15,000 psi',
            oem: 'Halliburton',
            equivalent: "O'Drill MCM plug valve",
            basis:
              "O'Drill MCM: 100% interchangeable with Halliburton plug valves and parts (bottom-load style).",
            equivalent_skus: 'IH-ODM-PV, IH-ODM-PV-PARTS',
            oem_skus: '',
          },
          {
            design: 'DEMCO NE-C long-neck butterfly valve, 2–12 in',
            oem: 'DEMCO',
            equivalent: "O'Drill MCM NE-C",
            basis:
              "O'Drill MCM website: interchangeable with the DEMCO NE-C style butterfly valve. The NE-I and NE-D short-neck valves carry no interchange claim.",
            equivalent_skus: 'IH-ODM-NEC, IH-ODM-NEI, IH-ODM-NED',
            oem_skus: 'IH-VAL-BFLY-NEC, IH-VAL-BFLY-NED',
          },
        ],
      },
    },
    {
      key: 'chart',
      label: 'Part-number chart',
      description: 'OEM part number → interchangeable part, read live from the cross-references.',
      dataNote:
        'The rows are the per-size cross-references of the interchangeable listings. Edit them on the listing, not here.',
      fields: [eyebrow(), heading({ max: 160 }), area('body', 'Introduction', { max: 500 })],
      defaults: {
        eyebrow: 'Part-number chart',
        heading: 'Look up an OEM number, find the interchangeable part.',
        body: "Every OEM number O'Drill MCM prints beside its own — Baker float valves and kits, OTECO and Cameron PRV parts, Cameron Flex-Seal assemblies and parts, OTECO Model 72 models. Use your browser's find (Ctrl+F) on this page.",
      },
    },
    {
      key: 'range',
      label: 'The full range',
      description: 'Every active listing of the interchangeable brands, by shelf.',
      dataNote: 'Read live from the catalogue.',
      fields: [eyebrow(), heading({ max: 160 })],
      defaults: { eyebrow: 'The range', heading: "Every O'Drill MCM listing, by shelf." },
    },
    {
      key: 'guides',
      label: 'Articles',
      description: 'The published posts of the interchangeable-valves blog category.',
      fields: [eyebrow(), heading({ max: 160 })],
      defaults: {
        eyebrow: 'Read before you order',
        heading: 'Guides to the interchangeable ranges.',
      },
    },
    {
      key: 'faq',
      label: 'FAQ',
      description: 'Questions and answers, also published as FAQ structured data.',
      fields: [eyebrow(), heading({ max: 160 }), faqList(10)],
      defaults: {
        eyebrow: 'FAQ',
        heading: 'Buying interchangeable valves from Indus Hydraulics',
        items: [
          {
            q: 'Are O’Drill MCM valves genuine DEMCO or OTECO parts?',
            a: 'No. They are O’Drill MCM’s own valves and parts, made in Houston to the DEMCO, OTECO, Cameron, Retsco, Baker and Halliburton designs and stated by O’Drill MCM to be 100% interchangeable with them. Those names are trademarks of their owners, and O’Drill MCM is not affiliated with them. We supply the genuine DEMCO and OTECO ranges as well.',
          },
          {
            q: 'Can I mix interchangeable parts with OEM parts in one valve?',
            a: 'That is what interchangeability means: O’Drill MCM states its parts swap with the OEM parts of the same size and pressure. For valves under certification or warranty with the OEM, check that the contract allows it first.',
          },
          {
            q: 'How do I find the equivalent of an OEM part number?',
            a: 'Use the part-number chart on this page, or search the number on the site — every OEM number printed by O’Drill MCM is on its listing. If it is not there, send it to us and we match it.',
          },
          {
            q: 'Do interchangeable valves carry API monograms?',
            a: 'O’Drill MCM makes no API monogram or NACE claim for these valves. Where a specification requires either, buy the OEM valve that carries it.',
          },
          {
            q: 'What documentation comes with O’Drill MCM valves?',
            a: 'O’Drill MCM is ISO 9001:2015 certified. Its reset relief and plug valves come with data books, its Model 72-type gate valve parts and reset relief valves with material certification and traceability, and its gate valves are hydrostatically tested after assembly. Each product carries a one-year warranty.',
          },
          {
            q: 'Which is cheaper, the OEM valve or the equivalent?',
            a: 'Usually the equivalent. We quote both on request so the choice is made on price, lead time and the specification together.',
          },
        ],
      },
    },
  ],
}
