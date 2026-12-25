# Green Pin rigging hardware (`catalogue-green-pin-rigging`)

**139 listings, 1,618 part-number rows**, brand `green-pin`, 16 lifting shelves, spec template `lifting-rigging-spec`. Loaded LIVE 2026-12-25 with 372 images, 918 FAQs and one data sheet per listing.

| Group | Listings |
|---|---|
| Shackles | 41 |
| Grade 80 and grade 100 chain fittings, chain | 40 |
| Hooks, rings, swivels and lifting points | 24 |
| Sockets, clips and turnbuckles | 14 |
| Clamps, blocks, load binders | 12 |
| Eye bolts, eye nuts, anchor chain accessories | 8 |

## Claims

- Rows are Indus part numbers built on the maker's code (`IH-GP-…`). Working load limits, breaking loads and lashing capacities are the maker's figures. They are never converted into each other.
- No authorised-distributor claim. `isAuthorizedDistributor` is false for the brand.
- Goods in the maker's catalogue that carry another name (DIN and commercial pattern hardware, thimbles, split pins, quick links) are not in this payload.

## Load

```
tsx src/scripts/import-lifting-catalogue.ts --payload=catalogue-green-pin-rigging --image-dir=<folder> --publish
tsx src/scripts/attach-product-documents.ts --payload=catalogue-green-pin-rigging --doc-dir=<folder>
```
