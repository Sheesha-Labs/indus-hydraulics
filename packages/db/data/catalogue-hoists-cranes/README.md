# `catalogue-hoists-cranes`

**102 listings, 592 part numbers**, unbranded, sold under Indus part numbers. The range covers electric and
manual hoists, trolleys, lifting clamps, lifting winches, crane scales, and a new **Cranes & Crane Systems**
group (`cranes-crane-systems`, position 8 under Lifting & Rigging). It uses the existing
`lifting-rigging-spec` template.

| Category | Listings | Part numbers |
|---|---|---|
| Electric Hoists (`electric-hoists`) | 13 | 114 |
| Chain Blocks & Manual Hoists (`chain-blocks-manual-hoists`) | 5 | 45 |
| Beam Trolleys (`beam-trolleys`) | 7 | 43 |
| Lifting & Beam Clamps (`lifting-beam-clamps`) | 36 | 178 |
| Snatch Blocks & Pulleys (`snatch-blocks-pulleys`) | 1 | 4 |
| Lifting Winches (`lifting-winches`, new) | 8 | 41 |
| Permanent Magnetic Lifters (`magnetic-lifters`, new) | 1 | 9 |
| Crane Scales & Dynamometers (`crane-scales-dynamometers`, new) | 14 | 90 |
| Overhead Cranes (`overhead-cranes`, new) | 2 | 5 |
| Jib Cranes (`jib-cranes`, new) | 2 | enquiry |
| Light Crane Systems (`light-crane-systems`, new) | 5 | 9 |
| End Carriages & Wheel Blocks (`crane-end-carriages`, new) | 3 | 21 |
| Conductor Bars & Festoon Systems (`crane-electrification`, new) | 4 | 27 |
| Crane Radio Remote Controls (`crane-radio-remote-controls`, new) | 1 | 6 |

## Replaces 22 existing listings in place

22 listings that were already live are the same product as a family in this range. This payload rewrites
them **in place**, keeping the same SKU, slug and title, with the new size tables and copy. Where a title
carried a capacity range, the range is updated. Where a size has the same capacity as an existing row, the
existing part number is kept.

Those SKUs were taken out of the four older `lifting-*` payloads that carried them, so re-running an older
payload cannot revert them. Every other entry in those files is unchanged.

Some replaced listings gain sizes, and a few lose sizes the new range does not make. The build report outside
the repo lists both.

## How the tables render

The new lifting keys in `@indus/domain` `variant-columns` are `travelSpeedMpm`, `travelMotorKw`,
`dutyRatingEd`, `testLoadKn`, `wheelDiaMm`, `phase`, `frequencyHz`, `currentA` and `divisionKg`. Columns
that only one or two families print go into a "Further data by size" table in the description, not new keys.
**Load only after this PR is deployed.**

## Availability

`cranes-crane-systems` is exempt from the catalogue-wide ex-stock claim (`stock-posture.ts`). Cranes and
crane components are configured per job and built to order. Complete cranes are enquiry pages. Hoists,
clamps, trolleys, winches and scales keep the claim until told otherwise.

## Held

`hold` keeps 14 listings as drafts. Each one waits on a question the maker has to answer:

- **Explosion-proof hoist:** no Ex marking or certificate is printed. It must not be published without one.
- **Heat-shielded scales (2):** no temperature rating is printed.
- **Double girder crane:** two tables give different top sizes.
- **Portable gantry:** imperial-only data, and the capacities contradict each other.
- **Compact hoists (2), stage hoist, double-girder trolley, wire rope hoist with travel trolley:** the
  capacity, model or chain data contradict each other.
- **Two drum clamps and one plate lever:** the product the page describes is unclear.
- **Spring-locking vertical plate clamp:** the rating is not stated per clamp or per pair.

## Claims rules

- No maker or trade names, no maker model codes, no country-of-origin badge.
- Claim no CE, ISO or other conformity mark unless the maker's data states it for that family.
- Never call a hoist explosion-proof without the certificate. Never call a scale heat-proof without a
  temperature rating.
- Plate-clamp ratings say whether they are per clamp or per pair, and at what sling angle, as published.

## Images

None yet. Every maker photo carries a maker watermark, and most hoist bodies carry the maker's name, so
none can be used as they are. New listings load without images. The 22 replaced listings keep their current
photos, which show the same products. Clean originals and written permission are being requested. Add them
with alt text per §13 and re-run with `--image-dir=`.

## Load (after deploy)

```bash
pnpm --filter @indus/db exec tsx src/scripts/import-lifting-catalogue.ts \
  --payload=catalogue-hoists-cranes --image-dir=<folder> --dry-run
pnpm --filter @indus/db exec tsx src/scripts/import-lifting-catalogue.ts \
  --payload=catalogue-hoists-cranes --image-dir=<folder>
```

Without `--publish`, new listings load as drafts and the 22 replaced listings are rewritten while they stay
live. Publish with `--publish` once images are in. Then add the megamenu links for the new categories, run
IndexNow and resubmit the sitemap.
