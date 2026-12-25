# Crosby rigging hardware (`catalogue-crosby-rigging`)

**154 listings, 2,486 part-number rows**, brand `crosby`, 18 lifting shelves, spec template `lifting-rigging-spec`. Loaded LIVE 2026-12-25 with 392 images, 857 FAQs and one data sheet per listing.

| Group | Listings |
|---|---|
| Shackles | 23 |
| Plate and beam clamps, magnetic lifter | 23 |
| Snatch blocks, blocks and overhaul balls | 22 |
| Hooks and snap hooks | 17 |
| Grade 80, grade 100 and transport chain fittings | 17 |
| Master links, rings and swivels | 13 |
| Wire rope sockets, thimbles, clips and sleeves | 19 |
| Lifting points, eye bolts and eye nuts | 11 |
| Turnbuckles and load binders | 9 |

## Claims

- Rows are Indus part numbers built on the maker's stock number (`IH-CRB-<stock no.>`). Working load limits and proof loads are the maker's figures.
- Where the maker's inch and metric tables give different loads for the same stock number, the lower load is listed.
- One row is corrected from the maker's inch table: stock no. 280010 is rated 7 short tons (6.35 t) with a 6 inch (152 mm) sheave.
- No authorised-distributor claim. `isAuthorizedDistributor` is false for the brand.
- Load-monitoring electronics, cameras, custom sheaves, crown and tubing blocks and ID tags are not in this payload.

## Load

```
tsx src/scripts/import-lifting-catalogue.ts --payload=catalogue-crosby-rigging --image-dir=<folder> --publish
tsx src/scripts/attach-product-documents.ts --payload=catalogue-crosby-rigging --doc-dir=<folder>
```
