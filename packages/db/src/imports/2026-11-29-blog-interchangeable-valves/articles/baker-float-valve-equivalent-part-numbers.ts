import type { BlogArticleSeed } from '../shared'

/**
 * Baker-type drill pipe float valves from O'Drill MCM: Model F (plunger), G and GA (flapper), with Baker
 * cross-reference for complete valves and kits, the geothermal (Viton) series, dimensions, installation and
 * float subs. Source: O'Drill MCM Heavy Duty Drill Pipe Float Valves catalogue, pp.1–4.
 */
const ARTICLE: BlogArticleSeed = {
  slug: 'baker-float-valve-equivalent-part-numbers',
  title: 'Baker float valve equivalents: Model F, G and GA part numbers cross-referenced',
  excerpt:
    'O’Drill MCM prints a Baker number beside every complete float valve and repair kit it makes. This guide gives the cross-reference for Model F plunger and Model G and GA flapper valves, the geothermal Viton series, the valve dimensions and the float sub data.',
  categorySlug: 'interchangeable-oilfield-valves',
  authorSlug: 'ayush-bhatia',
  seoTitle: 'Baker Float Valve Equivalent Part Numbers',
  seoDescription:
    'Baker Model F, G and GA float valve equivalents from O’Drill MCM: complete valve and kit part numbers, Viton geothermal series, dimensions, float subs.',
  focusKeyword: 'baker float valve part numbers',
  publishedAt: '2026-11-29T15:40:00.000Z',
  bodyBlocks: [
    {
      type: 'direct_answer',
      question: 'What is the equivalent of a Baker float valve?',
      answer:
        'O’Drill MCM makes heavy-duty drill pipe float valves — the Model F plunger type and the Model G and GA full-flow flapper types — and states they and their parts are 100% interchangeable with Baker. Its catalogue prints the Baker number beside every complete valve and kit, so a Baker 480131200 (1R Model F) is an O’Drill M-131-200.',
    },
    {
      type: 'key_takeaways',
      items: [
        'Model F is a plunger (piston) valve, sizes 1R to 6F. Models G and GA are full-flow flapper valves, 2F 3R to 5F 6R.',
        'Baker complete valves are 480 numbers (480131200); Baker kits are 015-, 016-, 017- and 051- numbers. O’Drill uses M- numbers.',
        'Each valve has a metal kit and a rubber kit. Model F metal: 3 springs, valve, guide, seal disc; rubber: 8 side seals, 2 valve seals.',
        'A geothermal / high-temperature series with Viton seals (M-3xx valves, M-08x kits) covers Model F and Model G.',
        'Models F and G share outside dimensions and use the same float body or bored drill collar.',
      ],
    },
    {
      type: 'lead',
      html: 'A float valve is the non-return valve in the drill string, just above the bit. Baker’s size codes and part numbers became the industry’s, so most rigs order by them. O’Drill MCM prints its own number beside Baker’s for every valve and kit; this article reproduces the main cross-references and the dimensions behind them. For the models themselves, see <a href="/blog/drill-pipe-float-valve-models">drill pipe float valve models</a>.',
    },
    { type: 'section_head', number: '/01', title: 'Model F, plunger type.', anchor: 'model-f' },
    {
      type: 'comparison_table',
      caption: 'Model F — O’Drill and Baker numbers',
      columns: ['Size', 'O’Drill complete', 'Baker complete', 'O’Drill metal kit', 'Baker metal kit', 'O’Drill rubber kit', 'Baker rubber kit'],
      rows: [
        { cells: ['1R', 'M-131-200', '480131200', 'M-929-800', '015929800', 'M-012-200', '016012200'] },
        { cells: ['1F 2R', 'M-131-422', '480131422', 'M-011-300', '016011300', 'M-012-300', '016012300'] },
        { cells: ['2F 3R', 'M-132-432', '480132432', 'M-011-400', '016011400', 'M-012-400', '016012400'] },
        { cells: ['3F', 'M-133-400', '480133400', 'M-011-500', '016011500', 'M-012-500', '016012500'] },
        { cells: ['3-1/2 IF', 'M-133-600', '480133600', 'M-011-500', '016011500', 'M-012-600', '016012600'] },
        { cells: ['4R', 'M-134-200', '480134200', 'M-011-700', '016011700', 'M-012-700', '016012700'] },
        { cells: ['4F', 'M-134-400', '480134400', 'M-011-800', '016011800', 'M-012-800', '016012800'] },
        { cells: ['5R', 'M-135-200', '480135200', 'M-011-900', '016011900', 'M-012-900', '016012900'] },
        { cells: ['5F 6R', 'M-135-462', '480135462', 'M-012-000', '016012000', 'M-013-000', '016013000'] },
        { cells: ['6F', 'M-136-400', '480136400', 'M-012-100', '016012100', 'M-013-100', '016013100'] },
      ],
    },
    {
      type: 'paragraph',
      html: 'The Model F metal kit holds 3 valve springs, a valve, a valve guide and a valve seal disc; the rubber kit holds 8 side seals and 2 valve seals. The 3F and 3-1/2 IF share a metal kit. Valves: <a href="/p/odrill-mcm-model-f-drill-pipe-float-valve-baker-type">Model F</a>; kits: <a href="/p/odrill-mcm-float-valve-repair-kits-baker-type">float valve repair kits</a>.',
    },
    { type: 'section_head', number: '/02', title: 'Models G and GA, full-flow flapper.', anchor: 'model-g' },
    {
      type: 'comparison_table',
      caption: 'Model G and GA — complete valves, O’Drill and Baker numbers',
      columns: ['Size', 'G, O’Drill', 'G, Baker', 'GA, O’Drill', 'GA, Baker', 'Rubber kit (G and GA)'],
      rows: [
        { cells: ['2F 3R', 'M-152-432', '480152432', 'M-162-432', '480162432', 'M-013-800 / 016013800'] },
        { cells: ['3F', 'M-153-400', '480153400', 'M-163-400', '480163400', 'M-013-900 / 016013900'] },
        { cells: ['3-1/2 IF', 'M-153-600', '480153600', 'M-163-600', '480163600', 'M-982-000 / 051982000'] },
        { cells: ['4R', 'M-154-200', '480154200', 'M-164-200', '480164200', 'M-014-000 / 016014000'] },
        { cells: ['4F', 'M-154-400', '480154400', 'M-164-400', '480164400', 'M-014-100 / 016014100'] },
        { cells: ['5R', 'M-155-200', '480155200', 'M-165-200', '480165200', 'M-014-200 / 016014200'] },
        { cells: ['5F 6R', 'M-155-462', '480155462', 'M-165-462', '480165462', 'M-014-300 / 016014300'] },
      ],
    },
    {
      type: 'paragraph',
      html: 'The G and GA metal kits differ (G: M-013-200 to M-013-700; GA: M-135-000, M-136-700 and others, Baker 017-numbers) and hold a seal retaining ring, 3 spring assemblies, 3 hinge pins and a flapper valve. The rubber kit adds a shock absorber and a seal retaining ring to the side and valve seals. One brochure misprint to note: the GA 5F 6R metal kit (Baker 017134200) carries another valve’s O’Drill number, so confirm it before ordering. Valves: <a href="/p/odrill-mcm-model-g-ga-drill-pipe-float-valve-baker-type">Model G and GA</a>; single parts: <a href="/p/odrill-mcm-float-valve-spare-parts-baker-type">float valve spare parts</a>.',
    },
    { type: 'section_head', number: '/03', title: 'Geothermal and high-temperature series.', anchor: 'geothermal' },
    {
      type: 'paragraph',
      html: 'For geothermal and high-temperature wells O’Drill MCM makes both models with Viton seals: Model F M-301-200 (1R) to M-306-400 (6F), and Model G M-312-432 (2F 3R) to M-315-462 (5F 6R), with their own metal and Viton rubber kits (M-084- to M-086-, M-081- to M-083-). O’Drill does not print Baker numbers for this series.',
    },
    { type: 'section_head', number: '/04', title: 'Dimensions, installation and float subs.', anchor: 'dimensions' },
    {
      type: 'comparison_table',
      caption: 'Valve dimensions, inches (O’Drill MCM)',
      columns: ['Size', 'Valve O.D. (D)', 'Length (L)', 'TOTCO spider recess (T)'],
      rows: [
        { cells: ['1R', '1-21/32', '5-7/8', '1-5/16'] },
        { cells: ['1F 2R', '1-29/32', '6-1/4', '1-1/2'] },
        { cells: ['2F 3R', '2-13/32', '6-1/2', '1-29/32'] },
        { cells: ['3F', '2-13/16', '10', '2-7/16'] },
        { cells: ['3-1/2 IF', '3-1/8', '10', '2-11/16'] },
        { cells: ['4R', '3-15/32', '8-5/16', '2-15/16'] },
        { cells: ['4F', '3-21/32', '12', '3-1/4'] },
        { cells: ['5R', '3-7/8', '9-3/4', '3-3/8'] },
        { cells: ['5F 6R', '4-25/32', '11-3/4', '4-9/32'] },
        { cells: ['6F', '5-11/16', '14-5/8', '5-3/16'] },
      ],
    },
    {
      type: 'paragraph',
      html: 'The float body recess is the valve O.D. plus 1/32 in. To install, lubricate the side seal rubbers and slide the valve into the float body or drilled-out collar. Fill the pipe regularly while running in: an empty string builds hydrostatic pressure that can damage the pipe and the valve. Float subs run 14 to 24 inches and are designed for two recuts — one on each end, or two on one end — keeping dimension A (valve length plus tool-joint pin length, less 1/4 in) on every recut. The sub O.D., I.D. and length for API Regular, Full Hole and IF connections are on the Model F listing.',
    },
    {
      type: 'paragraph',
      html: 'We also supply OTECO’s own float valves — <a href="/p/oteco-drill-pipe-float-valve-plunger">plunger</a> and <a href="/p/oteco-drill-pipe-float-valve-flapper">flapper</a> — so both can be quoted. All Baker numbers are searchable on <a href="/interchangeable-valves#chart-baker">the interchangeable valves chart</a>.',
    },
    {
      type: 'product_embed',
      heading: 'O’Drill MCM float valves, Baker type',
      skus: ['IH-ODM-FV-F', 'IH-ODM-FV-G', 'IH-ODM-FV-KITS', 'IH-ODM-FV-PARTS'],
    },
    {
      type: 'faq_block',
      items: [
        { question: 'How do I convert a Baker float valve number to O’Drill?', answer: 'For complete valves, drop the 480 and add M- with hyphens: Baker 480134200 is O’Drill M-134-200. Kits do not follow one rule, so use the tables above or our listings.' },
        { question: 'Do F and G valves fit the same float body?', answer: 'Yes. O’Drill MCM states Models F and G are identical in outside dimensions and use the same float body or bored-out drill collar.' },
        { question: 'Which side seals do I need?', answer: 'Side seals are shared between Model F and G of the same size — M-03939 for 2F 3R, for example — and come eight to a rubber kit.' },
        { question: 'When should I use the Viton series?', answer: 'For geothermal and high-temperature wells, where Buna-N seals would not last.' },
      ],
    },
    { type: 'related_articles', slugs: ['drill-pipe-float-valve-models', 'interchangeable-oilfield-valves-buying-guide', 'demco-dm-gate-valve-equivalent'] },
    {
      type: 'cta_block',
      heading: 'Ordering float valves by Baker number?',
      body: 'Send the Baker number or the size and model, with the quantity, and we quote the O’Drill MCM equivalent and kits.',
      quoteLabel: 'Ask for a quotation',
    },
  ],
}

export default ARTICLE
