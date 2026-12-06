# TechnipFMC flowline — `catalogue-technipfmc-*`

Five payloads built from TechnipFMC's *Flowline products and services* catalogue (2018), branded TechnipFMC
(`brandSlug: technipfmc`). **57 listings, 1,250 part-number rows** (TechnipFMC part numbers plus their `-LT`
low-temperature twins). LIVE 2026-12-06.

| Payload | Spec template | Listings | Rows | Shelves |
|---|---|---|---|---|
| `catalogue-technipfmc-valves` | oilfield-valve-spec | 10 | 123 | plug, check, pressure relief valves |
| `catalogue-technipfmc-butterfly` | butterfly-valve-spec | 6 | 103 | butterfly-valves |
| `catalogue-technipfmc-unions` | hammer-union-spec | 13 | 105 | hammer unions (standard, sour gas) |
| `catalogue-technipfmc-flowline` | flow-iron-spec | 25 | 906 | **new** flow-iron-swivel-joints, **new** flow-iron-pup-joints, fittings, flow line, manifolds |
| `catalogue-technipfmc-coflexip` | oil-gas-hose-spec | 3 | 13 | well-service-hoses |

## Part numbers

Rows are `IH-FMC-<TechnipFMC P/N>`; the low-temperature build is `IH-FMC-<P/N>-LT` (TechnipFMC: standard number +
`-LT`, Charpy tested to −40 °F, low-temperature seals). Rows the catalogue rates but prints no part number for
(sour gas unions and swivels, low-pressure and coiled-tubing swivels, TPR, manifold trailers) carry Indus
reference numbers (`IH-FMC-SG-…`, `IH-FMC-SJSG-…`, `IH-FMC-SJLP-…`, `IH-FMC-CT-…`, `IH-FMC-TPR-…`) and say so on
the listing.

## Claims

- No "authorised distributor/representative" wording for TechnipFMC (Ayush 2026-10-10, re-confirmed 2026-12-06).
  Brand `isAuthorizedDistributor` stays false.
- Ratings, services, temperature ranges and sour-gas limits only as TechnipFMC prints them. Swivel style
  geometry is described only for Styles 20 (straight) and 30 (single elbow); the rest point at the drawing.

## Catalogue problems handled (not published as fact)

- Check valves p.12: in-line flapper 1" P524738 and 1½" P519734 printed 20K Fig 2002; the -LT list says 15K Fig
  1502 — rows use the -LT description and the listing says so. `P3269158` normalised to `3269158`.
- Relief valve P526296 printed "1000" psi — listed as printed with a confirm note.
- Fig 1505 union table is a copy of Fig 1502 (1505 is integral-only) — no 1505 union rows.
- Duplicate part numbers kept once: 3207741, 3207762, 3207763 (HP swivels), P506175 (longsweep elbows),
  P506161 (laterals), 3265739 and P525541 (pups).
- Butterfly 22L 4" printed 3222751; the -LT list gives 3225751 — row note.
- Misprinted weights dropped: 102284390, 102107819, 102130108 (Coflexip), P508603, P510408, P517401,
  3111292, 3111316.
- Fitting M/F configurations come from the -LT descriptions where one exists, otherwise from the drawn icons.

## Images

108 attachments from 61 JPEGs: TechnipFMC catalogue renders and photos (maker image permission, Ayush
2026-10-08), AI-upscaled 2k with geometry unchanged, plus vector crops of the swivel style chart and fitting
dimension drawings. No image for the Weco relief valves (the catalogue has none). Images, extracts and the
generator live with the research export, outside the repo (`--image-dir=`).

## Load

```
tsx src/scripts/import-lifting-catalogue.ts --payload=catalogue-technipfmc-<name> --image-dir=<folder> --publish
tsx src/imports/2026-12-06-technipfmc-flowline/brand.ts --write --logo=<png>   # rename fmc-technologies → technipfmc + 301
tsx src/imports/2026-12-06-technipfmc-flowline/shelves.ts --write              # shelf moves, 14 seed retirements, megamenu
```
FAQs are in the payloads (a reload rewrites them).
