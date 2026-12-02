import type { BlogArticleSeed } from '../shared'

/**
 * Potable water press systems: Sanpress Inox, Sanpress, Profipress, Raxofix, Smartpress, Sanfix Fosta, Pexfit Pro
 * (metric), and ProPress, MegaPress 316, PureFlow Press (inch).
 * Sources: Viega international range pages (viega.com, fetched 2026-12-02) and Viega US Catalog 2026 system
 * introductions, via _scripts/w2_ranges.py. The inch systems carry no pressure or temperature figure on Viega's
 * range pages, so none is quoted for them.
 */
const ARTICLE: BlogArticleSeed = {
  slug: 'potable-water-press-systems-stainless-copper-multilayer',
  title: 'Potable water piping: stainless, copper or multilayer press systems from Viega',
  excerpt:
    'Viega offers press systems for drinking water in stainless steel, copper, bronze and multilayer pipe. This guide compares what each is made of, the temperature and pressure limits Viega states, and which carbon steel and gas systems must never be used for potable water.',
  categorySlug: 'building-services-press-fittings',
  authorSlug: 'ayush-bhatia',
  seoTitle: 'Potable Water Press Fittings Compared',
  seoDescription:
    'Viega potable water press systems compared: Sanpress Inox, Profipress, Raxofix, Smartpress and the inch ProPress, with stated limits and what to avoid.',
  focusKeyword: 'potable water press fittings',
  publishedAt: '2026-12-02T18:00:00.000Z',
  bodyBlocks: [
    {
      type: 'direct_answer',
      question: 'Which press fittings can be used for potable water?',
      answer:
        'Viega lists Sanpress Inox (stainless), Sanpress and Profipress (bronze and copper), and the multilayer systems Raxofix, Smartpress, Sanfix Fosta and Pexfit Pro for potable water. Stainless, bronze and copper systems state potable water up to 80 °C (95 °C for 60 min); the multilayer systems state up to 70 °C and 10 bar. Carbon steel systems such as Megapress and Prestabo, FKM seals and all gas systems are excluded.',
    },
    {
      type: 'key_takeaways',
      items: [
        'Pick the pipe first: stainless (Sanpress Inox, Sanpress), copper (Profipress) or multilayer (Raxofix, Smartpress, Sanfix Fosta, Pexfit Pro). Each press fitting belongs to one pipe.',
        'Stainless, bronze and copper systems: potable water up to 80 °C, with 95 °C for 60 min. Multilayer systems: potable water up to 70 °C and 10 bar.',
        'Viega says never use FKM in potable water. EPDM is the potable-water seal; HNBR is for gas.',
        'Carbon steel systems (Megapress, Megapress S, Prestabo, Temponox) are for closed circuits and are not for potable water.',
        'Inch systems (ProPress, MegaPress 316, PureFlow Press) are listed for potable water, but Viega’s range pages give no limits; check the tech data sheet.',
      ],
    },
    {
      type: 'lead',
      html: 'Drinking-water pipework is the one building service where the wrong material cannot be corrected by a commissioning test. A system that passes pressure can still be the wrong metal, the wrong seal or the wrong pipe. Viega sells three families of press connections for potable water, and which one fits depends on the pipe the engineer has specified and the temperature the system sees. This guide sets them side by side using Viega’s own range pages; for the stainless grades behind them, see <a href="/blog/304-vs-316-stainless-steel-fittings">304 against 316 stainless fittings</a>.',
    },
    { type: 'section_head', number: '/01', title: 'Stainless, copper or multilayer: the three routes.', anchor: 'routes' },
    {
      type: 'comparison_table',
      caption: 'Viega metric potable water press systems, as Viega states them',
      columns: ['System', 'Connector material', 'Pipe', 'Sizes', 'Potable water limit'],
      rows: [
        { cells: ['Sanpress Inox', 'Stainless steel 1.4401', 'Sanpress stainless pipe 1.4401 or 1.4521', 'd15–108.0 mm', 'Up to 80 °C (95 °C for 60 min)'] },
        { cells: ['Sanpress', 'Silicon bronze CC246E / CW246E, or copper', 'Sanpress stainless pipe 1.4401 or 1.4521', 'd12–108.0 mm', 'Up to 80 °C (95 °C for 60 min)'] },
        { cells: ['Profipress', 'Copper (Cu-DHP), gunmetal or silicon bronze', 'Copper pipe to DIN EN 1057, DVGW GW 392', 'd12–108.0 mm', 'Up to 80 °C (95 °C for 60 min)'] },
        { cells: ['Raxofix', 'Silicon bronze with PPSU support body', 'Raxofix multilayer and solid plastic pipe', 'd16–63 mm', 'Up to 70 °C and 10 bar'] },
        { cells: ['Smartpress', 'Gunmetal or stainless 1.4401, PPSU support body', 'Smartpress white multilayer pipe', 'd16–63 mm', 'Up to 70 °C and 10 bar'] },
        { cells: ['Sanfix Fosta', 'Gunmetal CC499K', 'Fosta multilayer pipe', 'd16–63 mm', 'Up to 70 °C and 10 bar'] },
        { cells: ['Pexfit Pro', 'Gunmetal with stainless press sleeves', 'Pexfit Pro multilayer pipe', 'd16–63 mm', 'Up to 70 °C and 10 bar'] },
      ],
    },
    {
      type: 'paragraph',
      html: 'The stainless, bronze and copper systems carry the DVGW W 534 test mark and an EPDM seal, and are designed for PN 16 (PN 10 under the Pressure Equipment Directive; Sanpress Inox is PN 16 with 1.4521 pipe and PN 10 with 1.4401 under the PED). Heating water is listed to 105 °C in the same systems. Typical fittings are the <a href="/p/viega-sanpress-inox-coupling-2315">Sanpress Inox coupling</a>, the <a href="/p/viega-sanpress-coupling-2215">Sanpress coupling</a> and the <a href="/p/viega-profipress-coupling-2415">Profipress coupling</a>.',
    },
    { type: 'section_head', number: '/02', title: 'Choosing between them.', anchor: 'choose' },
    {
      type: 'prose',
      html: '<ul><li><strong>Stainless (Sanpress Inox).</strong> The usual choice for risers and plantroom distribution in larger sizes, running to d108.0 mm. Where the water chemistry, a coastal site or a specifier calls for stainless, this is the system. Viega’s system notes say press connector components should be protected against high concentrations of chloride from the medium and from outside, so state the site conditions when you ask for a quote.</li><li><strong>Copper (Profipress).</strong> For copper pipework to DIN EN 1057. Sizes d12 to 108.0 mm. The same copper family has gas and high-temperature variants, so check that the delivered fitting is the potable-water Profipress, not Profipress G or S.</li><li><strong>Bronze on stainless pipe (Sanpress).</strong> Bronze connectors on stainless pipe, for the same potable-water duty.</li><li><strong>Multilayer (Raxofix, Smartpress, Sanfix Fosta, Pexfit Pro).</strong> Lighter pipe for apartment distribution, risers and heating, d16 to 63 mm, without welding or soldering. Raxofix and Smartpress use O-ring-free press technology and need no widening or calibrating of the pipe end. Raxofix fittings suit its grey multilayer and solid plastic pipe; Smartpress suits white multilayer pipe.</li></ul>',
    },
    { type: 'section_head', number: '/03', title: 'What must not be used for drinking water.', anchor: 'avoid' },
    {
      type: 'callout',
      tone: 'warning',
      title: 'Wrong family, wrong seal.',
      body: 'Viega excludes potable water for Megapress, Megapress S, Prestabo, Temponox, Profipress S and the gas systems Profipress G and Sanpress Inox G. It says never to use FKM seals in potable water or gas installations. One Megapress exception exists: Models 4211.4, 4212.4 and 4213.2 are approved for potable water.',
    },
    {
      type: 'paragraph',
      html: 'The risk on site is a mixed delivery: carbon steel and potable-water fittings share colours, sizes and packaging styles, and the seal is a small black ring. Keep each system in labelled packs and follow <a href="/blog/storing-fittings-and-seals-on-site">storing fittings and seals on site</a>. For seal choice by medium, see <a href="/blog/epdm-hnbr-fkm-press-fitting-seals">EPDM, HNBR or FKM</a>. For drinking-water hose rather than pipe, the NSF 61 article is <a href="/blog/drinking-water-hose-nsf-61">here</a>.',
    },
    { type: 'section_head', number: '/04', title: 'Inch systems: ProPress, MegaPress 316 and PureFlow.', anchor: 'inch' },
    {
      type: 'paragraph',
      html: 'Projects specified in North American units use the inch family. ProPress is Viega’s copper press system for copper tube, ½ to 4", with EPDM (green dot) seals and Zero Lead bronze parts tested to NSF/ANSI/CAN 372. MegaPress 316 puts 316 stainless on Schedule 5 to 40 stainless pipe with an NSF-61 potable water rating. PureFlow Press joins PEX tubing with factory-attached stainless sleeves in ⅜ to 2". Viega’s US range pages state no pressure or temperature for these systems, so they are not quoted here; the tech data sheet for each part number gives them. See <a href="/blog/metric-vs-inch-viega-press-systems">metric against inch</a> for the family differences.',
    },
    { type: 'section_head', number: '/05', title: 'What to send for a quote.', anchor: 'quote' },
    {
      type: 'paragraph',
      html: 'Send the pipe material and standard, sizes with quantities, the water temperature range, and the standard the consultant names. We match the system, check the seal, and send the Viega certificates and tech data sheets with the offer. Press tools are chosen by system and size, so list the tools you already hold; <a href="/blog/viega-press-tools-jaws-rings-guide">the press tools guide</a> explains the fit.',
    },
    {
      type: 'product_embed',
      heading: 'Viega potable water press fittings',
      skus: ['IH-VGA-2315', 'IH-VGA-2215', 'IH-VGA-2415', 'IH-VGA-5311', 'IH-VGA-6715', 'IH-VGA-0915-5XL', 'IH-VGA-2375'],
    },
    { type: 'category_link', slug: 'stainless-steel-press-fittings', label: 'Stainless steel press fittings', blurb: 'Sanpress Inox, Temponox, MegaPress 316 and ProPress 316.' },
    { type: 'category_link', slug: 'copper-press-fittings', label: 'Copper press fittings', blurb: 'Profipress, Sanpress and ProPress.' },
    { type: 'category_link', slug: 'pex-multilayer-press-fittings', label: 'Multilayer press fittings', blurb: 'Raxofix, Smartpress, Sanfix Fosta, Pexfit Pro and PureFlow.' },
    {
      type: 'faq_block',
      items: [
        { question: 'What temperature can a Viega potable water system carry?', answer: 'Viega states up to 80 °C, and 95 °C for 60 minutes, for Sanpress Inox, Sanpress and Profipress, and up to 70 °C and 10 bar for the multilayer systems Raxofix, Smartpress, Sanfix Fosta and Pexfit Pro.' },
        { question: 'Can I use Megapress or Prestabo for a cold water main?', answer: 'No. Viega excludes potable water for both, apart from three Megapress models approved for it. Use a system listed for potable water.' },
        { question: 'Is a gas press fitting acceptable for water if the pipe size matches?', answer: 'No. Profipress G and Sanpress Inox G carry a yellow HNBR seal and are for gas and fuel oil; Viega lists them as not for potable water.' },
        { question: 'Can I mix Sanpress Inox and Profipress fittings on one pipe?', answer: 'Each fitting is made for its own pipe: Sanpress Inox for stainless pipe, Profipress for copper. Some adapters join the two systems; the Profipress sanpress couplings are an example. Ask us for the adapter that matches both pipes.' },
      ],
    },
    {
      type: 'related_articles',
      slugs: ['metric-vs-inch-viega-press-systems', 'epdm-hnbr-fkm-press-fitting-seals', '304-vs-316-stainless-steel-fittings', 'press-fittings-chilled-water-fire-protection', 'storing-fittings-and-seals-on-site'],
    },
    {
      type: 'cta_block',
      heading: 'Specifying drinking-water pipework?',
      body: 'Send the pipe type, sizes and temperature range. We quote the matching Viega system from Dubai for UAE and GCC delivery and send the Viega certificates with the offer.',
      quoteLabel: 'Ask for a quotation',
    },
  ],
}

export default ARTICLE
