import type { BlogArticleSeed } from '../shared'

/**
 * EPDM, HNBR or FKM: choosing the press-fitting seal for the medium. Sources (Viega): sealing-element
 * facts from the Viega range pages and the Viega US catalogue 2026 (EPDM black, green dot on US parts;
 * FKM matt black, white dot; HNBR yellow); Megapress seal Model 4289 (EPDM, heating, to 105 °C);
 * Megapress S seal Model 4386 (FKM, to 140 °C) and range limits (-5 °C to +140 °C, PN 16); Profipress
 * (potable water up to 80 °C, 95 °C for 60 min; heating up to 105 °C); Profipress S (solar max. 140 °C
 * 6 bar; district heat max. 140 °C 16 bar; low-pressure steam max. 120 °C 1 bar); MegaPressG (HNBR,
 * -40 °F to 180 °F, fuel gas 0 to 125 psi, PI-MP 531441); Profipress G and Sanpress Inox G (gas and LPG
 * -20 °C to +70 °C, max. 5 bar; heating oil and diesel up to 40 °C, -0.5 to +5 bar); Viega statements
 * that FKM is never for potable water or gas and EPDM is not for gas or fuel; Viega's note on thermal
 * ageing of sealing materials.
 */
const ARTICLE: BlogArticleSeed = {
  slug: 'epdm-hnbr-fkm-press-fitting-seals',
  title: 'EPDM, HNBR or FKM: choosing the press-fitting seal for the medium',
  excerpt:
    'A press fitting seals with a rubber element, and the rubber decides what the system can carry. How Viega uses EPDM, HNBR and FKM, the colour codes, the temperature and pressure limits it publishes, and the combinations it rules out.',
  categorySlug: 'building-services-press-fittings',
  authorSlug: 'ayush-bhatia',
  seoTitle: 'EPDM, HNBR or FKM Press Fitting Seal',
  seoDescription:
    'Choosing the Viega press-fitting seal: EPDM for water, heating and air, HNBR for gas and fuel, FKM for heat and chemicals, and where each is ruled out.',
  focusKeyword: 'press fitting seal',
  publishedAt: '2026-12-02T15:00:00.000Z',
  bodyBlocks: [
    {
      type: 'direct_answer',
      question: 'Which seal should a press fitting have: EPDM, HNBR or FKM?',
      answer:
        'Choose by the medium. Viega fits EPDM for water, heating, cooling and compressed air; HNBR (yellow) for natural gas, LPG, heating oil and diesel; and FKM for higher temperatures, solar, district heat and chemicals. Viega states that FKM is never for potable water or gas, and that EPDM is not for gas or fuel. Check the temperature and pressure limit of the system you are buying, not only the rubber.',
    },
    {
      type: 'key_takeaways',
      items: [
        'The seal is set by the medium, then checked against temperature and pressure. A fitting with the wrong rubber can look identical and fail in service.',
        'EPDM (black; green dot on North American parts) is for water, heating, cooling and compressed air. It is not for gas or fuel.',
        'HNBR (yellow; yellow dot on MegaPressG) is the gas and fuel seal: natural gas, LPG, heating oil and diesel.',
        'FKM (matt black; white dot on North American parts) is for higher temperatures, solar, district heat and chemicals. Viega says never in potable water or gas installations.',
        'Do not swap sealing elements between systems. Viega’s replacement elements are listed for exchange within their own system only.',
      ],
    },
    {
      type: 'lead',
      html: 'Two press fittings from the same range can be identical in steel and different in the one component that decides where they can be used: the sealing element. It is a small ring of rubber, factory fitted, and it is the reason a heating fitting must never go into a gas line and a gas fitting is not a drinking-water fitting. Viega uses three compounds. This article sets out what each is for, the limits Viega publishes, and how to avoid the mismatches that cause site problems.',
    },

    { type: 'section_head', number: '/01', title: 'The three seals side by side.', anchor: 'compare' },
    {
      type: 'comparison_table',
      caption: 'Viega press-fitting seals: colour, use and published limits',
      columns: ['Seal', 'Colour', 'Used for', 'Published limits (examples)', 'Viega rules it out for'],
      rows: [
        { cells: ['EPDM', 'Black (green dot on US parts)', 'Water, heating, cooling, compressed air', 'Megapress heating to 105 °C; Profipress potable water to 80 °C (95 °C for 60 min), heating to 105 °C', 'Gas and fuel'] },
        { cells: ['HNBR', 'Yellow (yellow dot on MegaPressG)', 'Natural gas, LPG, heating oil, diesel', 'MegaPressG −40 °F to 180 °F, fuel gas 0 to 125 psi; Profipress G and Sanpress Inox G gas −20 to +70 °C, max. 5 bar', 'Potable water'] },
        { cells: ['FKM', 'Matt black (white dot on US parts)', 'Higher temperatures, solar, district heat, chemicals', 'Megapress S −5 to +140 °C, PN 16; Profipress S solar 140 °C, 6 bar; district heat 140 °C, 16 bar; low-pressure steam 120 °C, 1 bar', 'Potable water and gas'] },
      ],
    },

    { type: 'section_head', number: '/02', title: 'EPDM: water, heating, cooling, air.', anchor: 'epdm' },
    {
      type: 'paragraph',
      html: 'EPDM is the default seal across Viega’s building-services systems, and the right one for most chilled water, heating and compressed air work. Megapress carries an EPDM seal for heating up to 105 °C at PN 16; the replacement element, <a href="/p/viega-megapress-sealing-element-4289">Model 4289</a>, is listed for heating installations to 105 °C and only for exchange of EPDM Megapress sealing elements. Profipress copper is rated for potable water up to 80 °C, or 95 °C for 60 minutes, and heating up to 105 °C. Viega is clear about the limits of EPDM: it is not for gas or fuel. Potable water is a separate approval question: it depends on the system and on the model, not on the rubber alone. Our guide to <a href="/blog/potable-water-press-systems-stainless-copper-multilayer">potable water press systems</a> covers it.',
    },

    { type: 'section_head', number: '/03', title: 'HNBR: gas and fuel.', anchor: 'hnbr' },
    {
      type: 'paragraph',
      html: 'HNBR, hydrogenated nitrile rubber, is Viega’s gas and fuel seal, and it is yellow on the metric systems and marked with a yellow dot on MegaPressG. In the inch system, MegaPressG carries an HNBR seal for natural gas and LPG on carbon steel pipe, rated by Viega for fuel gas at 0 to 125 psi, with an operating temperature of −40 °F to 180 °F. In the metric system, Profipress G (copper) and Sanpress Inox G (stainless) carry HNBR for gas and LPG from −20 °C to +70 °C at up to 5 bar, and for heating oil and diesel up to 40 °C, −0.5 to +5 bar. The Profipress G replacement element is <a href="/p/viega-profipress-g-sealing-element-2687">Model 2687</a>. The two families have different limits, which is why the <a href="/blog/lpg-gas-piping-press-fittings-uae">LPG and natural gas piping guide</a> keeps them apart.',
    },
    {
      type: 'callout',
      tone: 'danger',
      title: 'No EPDM or FKM in gas.',
      body: 'Viega states that EPDM is not for gas or fuel, and that FKM is never for gas or potable water. A water or heating fitting must not be used on a gas line, whatever the steel looks like. Gas work uses the yellow HNBR range.',
    },

    { type: 'section_head', number: '/04', title: 'FKM: heat and chemicals.', anchor: 'fkm' },
    {
      type: 'paragraph',
      html: 'FKM, a fluoroelastomer, is for service beyond EPDM’s range. Megapress S runs from −5 °C to +140 °C at PN 16, and its replacement element, <a href="/p/viega-megapress-s-sealing-element-4386">Model 4386</a>, is rated to 140 °C. On copper, Profipress S covers solar up to 140 °C at 6 bar, district heat up to 140 °C at 16 bar, and low-pressure steam up to 120 °C at 1 bar; the Profipress sealing element <a href="/p/viega-profipress-sealing-element-2286xl">Model 2286XL</a> is the FKM element for the large sizes. In the inch range, MegaPress FKM (white dot) is for higher temperature and chemical service on carbon steel pipe, for example the <a href="/p/viega-megapress-fkm-coupling-4815-5xl">MegaPress FKM coupling</a>. Viega’s rule is firm: never in potable water or gas installations.',
    },
    {
      type: 'paragraph',
      html: 'Ratings are only part of the story. Viega notes that sealing materials are subject to thermal ageing, which depends on the medium temperature and the operating time: the higher the temperature, the faster the ageing. For special conditions, such as industrial heat recovery, compare the specification of the appliance with the specification of the press connector system. Where the application is outside the described areas, or the choice of material is in doubt, send us the medium, temperature and pressure and we will check it against the Viega documents before you order.',
    },

    { type: 'section_head', number: '/05', title: 'Avoiding mix-ups on site.', anchor: 'site' },
    {
      type: 'prose',
      html: '<ul><li><strong>Read the colour before pressing.</strong> Yellow is gas. Matt black with a white dot is FKM. Black with a green dot is EPDM. Check that the sealing element is present, clean and undamaged, and that no oil or lubricant has reached it.</li><li><strong>Buy by system, not by size.</strong> A replacement element is for the system on its label: Model 4289 for EPDM Megapress, Model 4386 for FKM Megapress S, Model 2687 for Profipress G.</li><li><strong>Keep valves in the same logic.</strong> Viega’s Easytop valves are mostly EPDM — such as the <a href="/p/viega-megapress-easytop-ball-valve-4275-8">Megapress Easytop ball valve</a> with EPDM sealing elements, up to 105 °C — and some models are FKM, never for potable water or gas. Check the model.</li><li><strong>Store the seals properly.</strong> Rubber ages in sun, heat and the wrong chemicals: see <a href="/blog/storing-fittings-and-seals-on-site">storing fittings and seals on site</a>.</li><li><strong>Compressed air is not one medium.</strong> Viega lists compressed air for EPDM systems. If your air carries anything beyond dry, clean air, see <a href="/blog/compressed-air-quality-iso-8573-1">compressed air quality to ISO 8573-1</a> and send us the specification.</li></ul>',
    },

    {
      type: 'faq_block',
      heading: 'Common questions',
      items: [
        { question: 'Can I use a heating press fitting on a gas line?', answer: 'No. Viega states that EPDM is not for gas or fuel. Gas uses the yellow HNBR range: MegaPressG in inch sizes, or Profipress G and Sanpress Inox G in metric.' },
        { question: 'Is FKM safe for drinking water?', answer: 'No. Viega states that FKM must never be used in potable water or gas installations.' },
        { question: 'How do I tell the seals apart?', answer: 'By colour and marking. EPDM is black, with a green dot on North American parts. HNBR is yellow, with a yellow dot on MegaPressG. FKM is matt black, with a white dot on North American parts.' },
        { question: 'Can I change the seal to a different rubber to suit the medium?', answer: 'Viega’s replacement sealing elements are listed for exchange within the same system, for example EPDM for EPDM Megapress and FKM for Megapress S. Choose the system for the medium rather than swapping the rubber in a fitting.' },
        { question: 'How do I get the seal limits for a specific fitting?', answer: 'Send us the Viega article number or the system, the medium and the operating temperature and pressure. As an authorised Viega distributor we check them against the Viega documents and quote.' },
      ],
    },
    {
      type: 'product_embed',
      heading: 'Viega sealing elements and fittings by seal type',
      skus: ['IH-VGA-4289', 'IH-VGA-4386', 'IH-VGA-2687', 'IH-VGA-2286XL', 'IH-VGA-6616', 'IH-VGA-4815-5XL', 'IH-VGA-4275-8'],
    },
    { type: 'category_link', slug: 'gas-press-fittings', label: 'Gas press fittings', blurb: 'Yellow HNBR seals: MegaPressG, Profipress G and Sanpress Inox G for gas and LPG.' },
    { type: 'category_link', slug: 'carbon-steel-press-fittings', label: 'Carbon steel press fittings', blurb: 'EPDM Megapress and MegaPress, FKM Megapress S and MegaPress FKM.' },
    { type: 'category_link', slug: 'press-fitting-valves', label: 'Press valves', blurb: 'Easytop and press-end valves, with EPDM and FKM seals by model.' },
    {
      type: 'related_articles',
      slugs: ['lpg-gas-piping-press-fittings-uae', 'metric-vs-inch-viega-press-systems', 'potable-water-press-systems-stainless-copper-multilayer', 'press-fittings-chilled-water-fire-protection', 'storing-fittings-and-seals-on-site'],
    },
    {
      type: 'cta_block',
      heading: 'Not sure which seal your service needs?',
      body: 'Send the medium, the operating temperature and pressure, and the pipe. We quote the matching Viega system from Dubai for UAE and GCC delivery, and send the Viega data sheets and certificates with it.',
      quoteLabel: 'Request a quote',
    },
  ],
}

export default ARTICLE
