/**
 * What the catalogue says about availability, in one place.
 *
 * Until 2026-08-25 every page derived its own answer from two per-product
 * columns — `stockQty`, which is set on exactly one product in 1,486, and
 * `leadTimeDays`. The result was that the whole catalogue advertised a lead
 * time and the `Offer` on every product declared `BackOrder`, which is the
 * opposite of the commercial position: the stock is in Dubai and it moves in
 * days.
 *
 * So the posture is stated ONCE, here, and every surface reads it: the pill on
 * the product page, the delivery row under it, the `Offer.availability` a
 * crawler and an AI shopping agent read, and the availability filter on
 * /search. A claim this size should be one line to change and impossible to
 * disagree with itself.
 *
 * WHAT IT ASSERTS. That a listed product ships from stock in Dubai and reaches
 * a UAE buyer inside three working days. It is a commercial promise, made by
 * the founder on 2026-08-25 on the basis of the inventory actually held. It is
 * not derived from per-product stock records, because there are none —
 * `stockQty` stays the exception that overrides, not the source.
 *
 * WHAT IT DOES NOT DO. It does not touch `leadTimeDays`. Those figures are the
 * real per-product data — 7 days on fittings, 240 on a blowout preventer — and
 * they are what the pages fall back to the moment the posture is lifted or a
 * category is exempted. Overwriting them would throw away the only record of
 * what each item actually takes.
 *
 * EXEMPTING A CATEGORY is one entry in `exemptCategories`. It is matched against
 * every category in a product's chain, so naming a root exempts the whole
 * branch, and an exempt product falls back to its own `leadTimeDays`.
 *
 * `butterfly-valves` is exempt since 2026-09-25, on the founder's instruction.
 * That shelf holds the DEMCO and Victaulic valves sourced from a supplier's
 * surplus stock, which is not held in Dubai, so "ex-stock in three days" is not
 * a promise it can keep; its pages fall back to the 14-day lead time recorded on
 * each product.
 *
 * `below-the-hook-lifting` is exempt since 2026-11-16, on the founder's instruction.
 * Spreader beams, frames and engineered lifting beams are built to order or shipped
 * from the maker's stock, not held in Dubai; their pages show the product's own
 * `leadTimeDays`, or "contact for availability" until a lead time is recorded.
 *
 * `cranes-crane-systems` is exempt since 2026-12-06, on the founder's instruction that
 * cranes are made-to-order enquiry pages: overhead, jib and light crane systems and their
 * components are configured per job (span, lift, runway) and built to order.
 *
 * Branded third-party ranges are COVERED, by decision (founder, 2026-10-11): the
 * Parker, Tompkins, Stucchi, Enerpac and other maker-branded listings added from
 * 2026-10-11 keep the ex-stock claim, because the stock will be held or air-freighted
 * to meet it. They are not an oversight; do not exempt them by brand without a new
 * instruction. The other candidates, if the claim ever needs narrowing
 * further, are the 207 products whose recorded lead time is four weeks or more:
 * `blowout-preventers` (up to 240 days), `flow-iron-wellhead-equipment-uae`
 * (168), `oilfield-valve-suppliers-uae` (84) and 69 of the industrial hose
 * lines (112).
 */

export type CatalogueStockPosture = {
  /** Does the catalogue claim ex-stock by default? */
  readonly exStock: boolean
  /** Working days to delivery, as claimed. */
  readonly deliveryDays: number
  /**
   * Category slugs the claim does NOT cover. Matched against every category in
   * a product's chain, so naming a root exempts its whole branch — the caller
   * passes the chain, not just the leaf, or a root listed here would quietly
   * exempt nothing.
   */
  readonly exemptCategories: readonly string[]
}

export const CATALOGUE_STOCK_POSTURE: CatalogueStockPosture = {
  exStock: true,
  deliveryDays: 3,
  exemptCategories: ['butterfly-valves', 'below-the-hook-lifting', 'cranes-crane-systems'],
}

/** What a page needs to know about one product to state its availability. */
export type StockFacts = {
  /** `discontinued` overrides the posture — it is a fact about the product. */
  status?: string | null
  /** Counted stock, where a product actually has a count. Beats the posture. */
  stockQty?: number | null
  stockWarehouse?: string | null
  leadTimeDays?: number | null
  /** Every category this product sits under, leaf first. For the exemptions. */
  categorySlugs?: readonly string[]
}

export type AvailabilityKind = 'ex_stock' | 'counted_stock' | 'lead_time' | 'unavailable'

export type ProductAvailability = {
  kind: AvailabilityKind
  /** Pill text. */
  label: string
  /** Sentence for the delivery row. */
  deliveryNote: string
  /** Key into the JSON-LD availability map. */
  schema: 'in_stock' | 'out_of_stock' | 'lead_time'
}

/**
 * Does the ex-stock claim reach a shelf? Pass every category in the chain,
 * leaf and ancestors, or an exempt root will not be seen. Used by the product
 * pill and by any surface that repeats the claim about a category as a whole.
 */
export function postureCoversCategories(
  categorySlugs: readonly string[],
  posture: CatalogueStockPosture = CATALOGUE_STOCK_POSTURE
): boolean {
  if (!posture.exStock) return false
  if (posture.exemptCategories.length === 0) return true
  return !categorySlugs.some((slug) => posture.exemptCategories.includes(slug))
}

function posturedCovers(facts: StockFacts, posture: CatalogueStockPosture): boolean {
  return postureCoversCategories(facts.categorySlugs ?? [], posture)
}

/**
 * The one answer, for every surface.
 *
 * Order matters: a discontinued product is unavailable whatever the posture
 * says, a counted stock figure is better information than a blanket claim, and
 * only then does the catalogue-wide position apply.
 */
export function productAvailability(
  facts: StockFacts,
  posture: CatalogueStockPosture = CATALOGUE_STOCK_POSTURE
): ProductAvailability {
  if (facts.status === 'discontinued') {
    return {
      kind: 'unavailable',
      label: 'Discontinued',
      deliveryNote: 'Discontinued — ask us for the current equivalent.',
      schema: 'out_of_stock',
    }
  }

  const qty = facts.stockQty ?? 0
  if (qty > 0) {
    return {
      kind: 'counted_stock',
      label: `In stock · ${qty} unit${qty === 1 ? '' : 's'}${
        facts.stockWarehouse ? ` · ${facts.stockWarehouse}` : ''
      }`,
      deliveryNote: `${qty} unit${qty === 1 ? '' : 's'} on the shelf${
        facts.stockWarehouse ? ` at ${facts.stockWarehouse}` : ''
      } — dispatched the same working day.`,
      schema: 'in_stock',
    }
  }

  if (posturedCovers(facts, posture)) {
    const days = posture.deliveryDays
    return {
      kind: 'ex_stock',
      label: `Ex-stock · delivery in ${days} days`,
      deliveryNote: `Ex-stock from Dubai — delivered within ${days} working days in the UAE. Export orders ship on the lane stated for the destination.`,
      schema: 'in_stock',
    }
  }

  const lead = facts.leadTimeDays
  if (typeof lead === 'number' && lead > 0) {
    return {
      kind: 'lead_time',
      label: `Lead time · ${lead} day${lead === 1 ? '' : 's'}`,
      deliveryNote: `Typically dispatched within ${lead} working day${lead === 1 ? '' : 's'}.`,
      schema: 'lead_time',
    }
  }

  return {
    kind: 'unavailable',
    label: 'Contact for availability',
    deliveryNote: 'Contact us for current lead time.',
    schema: 'lead_time',
  }
}

/**
 * How many of these products the catalogue tells a buyer are in stock right
 * now — counted stock or the ex-stock posture — exactly as each product page's
 * pill would say. Used by surfaces that summarise a set of products (the brand
 * page "SKUs in stock" stat), so the summary can never disagree with the pills.
 * Each product needs its full category chain in `categorySlugs`, or an exempt
 * root will not be seen.
 */
export function countInStock(
  products: readonly StockFacts[],
  posture: CatalogueStockPosture = CATALOGUE_STOCK_POSTURE
): number {
  return products.filter((p) => productAvailability(p, posture).schema === 'in_stock').length
}
