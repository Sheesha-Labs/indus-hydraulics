import type { BlogArticleSeed } from '../shared'

/**
 * Flow iron inspection and recertification. Facts: TechnipFMC catalogue (2018) via _blog/catalogue-general.md
 * (warnings and cautions, inspection services and InteServ, TPR, sour gas, wing unions, TripleStep and sour
 * swivel sections, flow rates) and the listing facts IH-FMC-UNION-1502, IH-FMC-UNION-SUCTION, IH-FMC-TPR,
 * IH-FMC-CV-KITS, IH-FMC-SJ-TSI-3, IH-FMC-SJ-SOUR, IH-FMC-PUP-INT-1502. No inspection intervals or scrap limits
 * are printed in the catalogue, so none are stated here.
 */
const ARTICLE: BlogArticleSeed = {
  slug: 'flowline-inspection-gcc',
  title: 'Flow iron inspection and recertification: what to check, when to scrap',
  excerpt:
    'TechnipFMC says flow iron must be inspected at regularly scheduled intervals and never used when severely worn, eroded or corroded. This guide sets out what the catalogue tells you to check on unions, swivels, valves and restraints, and where the records come in.',
  categorySlug: 'frac-iron-flowline',
  authorSlug: 'ayush-bhatia',
  seoTitle: 'Flow Iron Inspection and Scrap Criteria',
  seoDescription:
    'What to check on Weco and Chiksan flow iron: unions, swivels, valves and TPR restraints, TechnipFMC warnings, InteServ records and when to remove from service.',
  focusKeyword: 'flow iron inspection',
  publishedAt: '2026-12-06T18:00:00.000Z',
  bodyBlocks: [
    {
      type: 'direct_answer',
      question: 'How often should flow iron be inspected and when must it be scrapped?',
      answer:
        'TechnipFMC does not print an interval in its catalogue. It says all equipment should be inspected at regularly scheduled intervals to confirm it is safe for continued use, and that severely worn, eroded or corroded products must never be used. Set the interval in your own procedure, from the job duty and the maker’s operating manual for the product, and keep a record against each serial number.',
    },
    {
      type: 'key_takeaways',
      items: [
        'The catalogue warns never to use severely worn, eroded or corroded products, never to mix parts of different pressure ratings, and never to use non-TechnipFMC parts in its iron.',
        'Wing union nuts with severely flattened and extruded ears must have the extruded material ground off, or be taken out of service.',
        'Threaded components are inspected before, during and after make-up, and a leaking part is removed from service.',
        'Sour-service iron is stamped and painted green so it cannot be confused with standard iron; keep the two apart in the store and on the line.',
        'TripleStep swivels wear in the elbows, which can be inspected without taking the swivel apart.',
        'TechnipFMC runs mobile inspection and keeps asset history in its InteServ database; a contractor can do the same with its own register by serial number.',
      ],
    },
    {
      type: 'lead',
      html: 'Flow iron fails in service for ordinary reasons: erosion from sand and proppant, corrosion from acid and brine, damaged threads and seals, and iron that has been mixed up or struck. The catalogue for <a href="/brands/technipfmc">TechnipFMC Weco®, Chiksan® and Coflexip® flowline equipment</a> gives no scrap dimensions, but its warnings and cautions page is clear about what the maker expects, and its inspection services page describes how the maker manages assets. This guide turns both into a checklist. For the basics of how a frac line is built, read <a href="/blog/flow-iron-explained">flow iron explained</a> first. Weco, Chiksan and Coflexip are registered trademarks of TechnipFMC.',
    },
    { type: 'section_head', number: '/01', title: 'What the maker’s warnings require.', anchor: 'warnings' },
    {
      type: 'paragraph',
      html: 'TechnipFMC states that failure to follow its warnings may result in death, serious injury or severe property damage. The ones that bear on inspection are these.',
    },
    {
      type: 'prose',
      html: '<ul><li>Never use severely worn, eroded or corroded products.</li><li>Never exceed rated working pressure. Complete and proper make-up is needed to reach it, so inspect threaded components before, during and after make-up.</li><li>Never mix components, parts or end connections with different pressure ratings, and never use non-TechnipFMC components or parts.</li><li>Never modify or repair except as TechnipFMC directs, and never strike, tighten, loosen or repair a pressurised component or connection.</li><li>Never strike wing union nuts with severely flattened and extruded ears. Grind off the extruded material or remove the nut from service.</li><li>Remove leaking parts from service. Protect people from residual hazardous fluid before disassembly.</li><li>Do not apply excessive external axial, bending or torsional loads. The design rating is valid only without external loading, and suspending iron overhead can over-stress it. Consult the factory if external loads are expected.</li><li>Never expose standard-service products to sour gas fluids, and do not interchange sour and standard components. Take care with ferrous products below freezing, because freezing lowers impact strength.</li></ul>',
    },
    {
      type: 'paragraph',
      html: 'None of this gives a number. That is deliberate: wear depends on fluid, rate and hours, and the catalogue leaves the interval to the user. TechnipFMC’s own wording is that all equipment should be inspected at regularly scheduled intervals to confirm it is safe for continued use. Your procedure fills in “regularly”.',
    },
    { type: 'section_head', number: '/02', title: 'Identification comes first.', anchor: 'identification' },
    {
      type: 'paragraph',
      html: 'Most field incidents with unions start with a mismatch, so the first inspection step is to read the iron. Every Weco nut and sub carries the Weco name, the figure number, the size and the pressure rating, and the sour-service parts are also stamped “Sour Gas”. New unions are colour coded by figure. Parts of the same figure number, size and pressure rating interchange; nothing else should. If a mark is worn away, treat the part as unidentified. The figures are explained in <a href="/blog/hammer-union-figure-numbers">hammer union figure numbers</a>, and the <a href="/p/technipfmc-weco-figure-1502-wing-union">Figure 1502 union</a> listing shows the layout of the nut, sub and seal.',
    },
    {
      type: 'paragraph',
      html: 'Sour-service iron adds two more marks: low-stress dot stamping reading “Sour Gas” or “NACE MR-01-75”, and an olive green zinc-chromate primer that TechnipFMC describes as unique to sour gas equipment. The catalogue warns that sour parts can physically interchange with standard parts, so identification, installation, use, maintenance and storage all need a safe practice. Check the stamp and the paint at every inspection, and do not repaint over the green. More on the ratings is in <a href="/blog/sour-gas-flowline-nace">sour gas flowline under NACE MR0175</a>.',
    },
    { type: 'section_head', number: '/03', title: 'What to check, by component.', anchor: 'by-component' },
    {
      type: 'comparison_table',
      caption: 'Inspection points drawn from TechnipFMC’s catalogue and listing data',
      columns: ['Component', 'What to look at', 'Why, according to the catalogue'],
      rows: [
        { cells: ['Wing union nut', 'Ears for flattening and extruded metal; lugs; ACME thread', 'Flattened, extruded ears: grind off or remove from service'] },
        { cells: ['Wing union seal', 'Lip-type seal ring in the female sub (high-pressure figures); O-ring in the male sub (medium pressure)', 'The seal ring and O-ring are replaceable; the ring protects the metal-to-metal seal from abrasion and corrosion'] },
        { cells: ['Suction-hose union', 'O-ring and nut lugs at every rig-up', 'Stated on the listing; the union is low-pressure and must not go on discharge iron'] },
        { cells: ['Threads and ends', 'Before, during and after make-up; line pipe threads need power make-up to reach rating', 'Complete make-up is needed to attain rated working pressure'] },
        { cells: ['Chiksan swivel', 'Packing leakage, ball races, bearing wear, end connections', 'Field repair kits exist for packing, bearings and ball plugs; the sour swivel has a leak-detection port that signals packing replacement'] },
        { cells: ['TripleStep swivel', 'Elbows (the wear point); identification marks on the bell', 'Wear is in the elbows and can be inspected without disassembly; TSi and TSi+ are never cross-assembled'] },
        { cells: ['Plug and check valves', 'Seals, seats, flapper, dart, pins; body erosion', 'Genuine repair kits and elastomer sets exist for every Weco check valve'] },
        { cells: ['Fittings and pup joints', 'Bore wear at bends and tees; retention shoulder and detachable nut where fitted', 'Longsweep elbows and angled laterals are used at high-wear points; the retention shoulder stops the nut sliding down the pup'] },
        { cells: ['TPR restraint', 'Warning tag, red inner cover, overload indicator, fibre-optic core check (Premium)', 'The Premium model shows prior misuse and outer cover damage'] },
      ],
    },
    { type: 'section_head', number: '/04', title: 'Swivels, valves and the parts that wear.', anchor: 'wear' },
    {
      type: 'paragraph',
      html: 'Chiksan swivel joints are field repairable, with kits for packing, bearings or ball plugs, and TechnipFMC’s <a href="/blog/chiksan-swivel-joint-styles">style system</a> lets one swivel be rebuilt in place. A swivel can be rotated under pressure, but the catalogue says it is not recommended for continuous rotary motion and the warnings tell you to keep external axial, bending and torsional loads off the iron. The <a href="/p/technipfmc-chiksan-triplestep-swivel-joint-3-inch">3-inch TripleStep</a> is built so that wear collects in the long-radius elbows rather than the ball races, which TechnipFMC says avoids rejections for ball-race wear and seizure. Read the marks on the bell to tell a TSi from a TSi+: TSi+ has two marks on the bell front and two on the male, plus three on the bell end; TSi has three marks on the bell end. The two are not assembled together.',
    },
    {
      type: 'paragraph',
      html: 'Plug valves such as the <a href="/p/technipfmc-weco-ult-plug-valve-3-inch">3-inch ULT</a> are bottom entry, so the internals come out without removing the operator or actuator; TechnipFMC says wear is limited to replaceable parts instead of washing out the body. Top-entry check valves are rebuilt in the line through the body cap. For both, buy <a href="/p/technipfmc-weco-check-valve-repair-kits-elastomer-sets">the genuine repair kit or elastomer set</a>: the warnings rule out non-TechnipFMC parts in its pressure-containing products, and a repair kit renews the wearing parts while an elastomer set renews only seals and O-rings.',
    },
    {
      type: 'paragraph',
      html: 'Pup joints and fittings wear at bends, crossovers and where flow combines. The <a href="/p/technipfmc-weco-integral-pup-joint-fig-1502">integral pup joint</a> has a detachable union nut and a patented retention shoulder that stops the nut sliding down the pup. That makes the nut easy to inspect and replace, and the shoulder is part of what you check for damage.',
    },
    { type: 'section_head', number: '/05', title: 'Restraints, records and recertification.', anchor: 'records' },
    {
      type: 'paragraph',
      html: 'The <a href="/p/technipfmc-temporary-pipe-restraint-tpr">Temporary Pipe Restraint</a> limits sudden movement of iron if a connection fails. Every restraint carries a warning tag with its serial number and date of manufacture. On the Premium models, a red inner cover shows outer-cover damage at a glance, a patented overload indicator reveals prior misuse, and a fibre-optic check reveals core yarn damage. The Standard models have none of these three features, so inspection there is visual and by tag. TechnipFMC also lists chemicals that its Standard polyester yarn and covers do not tolerate, such as saturated steam, and limits hydrochloric and hydrofluoric acid contact to 8 hours maximum; check that history before the restraint goes back on a job.',
    },
    {
      type: 'paragraph',
      html: 'For records, TechnipFMC describes its own approach. Its mobile inspection and repair service started in 1996 and performs inspection, testing, repair, documentation and certification at customer locations. Its service centres rebuild iron, including butterfly valve and cement head inspection and repair. InteServ is its web-based asset database holding asset lifecycles and inspection history, and it links to ultrasonic thickness testing software, automated pressure testing software and RFID. The catalogue prints no intervals or acceptance limits for any of this. What it shows is the shape of a good system: every piece has a serial number, every inspection and test is recorded against it, and the history decides whether the piece goes back to work. A contractor can run the same logic in its own register. Ask for the maker’s operating manual for each product, and for material certification and traceability, which we can supply with the iron.',
    },
    {
      type: 'callout',
      tone: 'warning',
      title: 'Never repair a part under pressure',
      body: 'TechnipFMC’s warnings say never to strike, tighten, loosen or repair pressurised components or connections. Bleed down, drain residual fluid, and only then disassemble.',
    },
    {
      type: 'category_link',
      slug: 'flow-iron-pup-joints',
      label: 'Flow iron pup joints',
      blurb: 'Integral and NPS pup joints with detachable nuts and retention shoulders.',
    },
    {
      type: 'category_link',
      slug: 'flow-iron-swivel-joints',
      label: 'Flow iron swivel joints',
      blurb: 'Chiksan Longsweep and TripleStep swivels, high-pressure and sour-service.',
    },
    {
      type: 'product_embed',
      heading: 'Parts and equipment mentioned in this guide',
      skus: ['IH-FMC-UNION-1502', 'IH-FMC-SJ-TSI-3', 'IH-FMC-SJ-SOUR', 'IH-FMC-CV-KITS', 'IH-FMC-PUP-INT-1502', 'IH-FMC-TPR'],
    },
    {
      type: 'faq_block',
      items: [
        {
          question: 'Does TechnipFMC publish scrap limits for wall thickness?',
          answer:
            'Not in the catalogue we hold. It says never to use severely worn, eroded or corroded products and that equipment should be inspected at regularly scheduled intervals. For a dimensional limit on a specific product, ask for the operating manual.',
        },
        {
          question: 'Can a damaged wing union nut be repaired?',
          answer:
            'Only in the way the catalogue allows: if the ears are flattened and extruded, the extruded material can be ground off, otherwise the nut is removed from service. Never strike a nut that is already in that condition.',
        },
        {
          question: 'Can we use another maker’s parts to rebuild a Weco valve?',
          answer:
            'TechnipFMC’s warnings say never to use non-TechnipFMC components or parts. We supply the genuine repair kits and elastomer sets for the Weco check valves.',
        },
        {
          question: 'What should the inspection record hold?',
          answer:
            'At least the serial or part number, the figure and pressure rating, the date and result of each inspection and pressure test, repairs, and the service the iron has seen. TechnipFMC’s InteServ tracks asset lifecycles and inspection history in the same way.',
        },
      ],
    },
    {
      type: 'related_articles',
      slugs: ['flow-iron-explained', 'hammer-union-figure-numbers', 'sour-gas-flowline-nace', 'weco-part-number-decode', 'integral-vs-nps-pup-joints'],
    },
    {
      type: 'cta_block',
      heading: 'Replacing worn flow iron?',
      body: 'Send the part number from the nameplate or the figure number, size and service, and we confirm the genuine TechnipFMC part and its repair kit.',
      quoteLabel: 'Ask for a quotation',
    },
  ],
}

export default ARTICLE
