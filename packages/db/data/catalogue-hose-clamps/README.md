# Hose clamps (`catalogue-hose-clamps`)

**124 listings, 3,200 part-number rows**, brands `mikalor` (56), `jubilee` (33) and `dixon-valve` (35), five new shelves under `hose-clamps-sleeves-ferrules`, spec template `industrial-coupling-spec`. Loaded LIVE 2026-12-27 with 183 images and one data sheet per listing.

| Shelf | Listings |
|---|---|
| Worm drive hose clamps | 41 |
| Ear clips and band clamps | 31 |
| T-bolt and heavy duty hose clamps | 23 |
| P clips, straps and banding | 15 |
| Hose clamp tools and kits | 14 |

## Claims

- Rows carry the maker's part number. Dixon part numbers that are only digits are prefixed `Dixon ` because part numbers are unique across the catalogue. The two Mikalor bridge clamp listings use Indus numbers (`IH-MIK-BRL-<from>-<to>`), because the maker publishes no code per size.
- Clamping range, torque, pressure and salt spray figures are the maker's figures for the clamp. No listing uses them to rate a hose assembly, and every hose clamp listing says so or excludes steam hose.
- The maker prints an unlikely lower limit for Dixon MGC40 and the same diameter for DualHook 0266R and 0267R. Both listings ask the buyer to confirm.
- No authorised-distributor claim. `isAuthorizedDistributor` is false for the two new brands.
- Mikalor anti-rotation and pre-assembly clamps are not in this payload.

## Load

```
tsx src/scripts/import-lifting-catalogue.ts --payload=catalogue-hose-clamps --image-dir=<folder> --publish
tsx src/scripts/attach-product-documents.ts --payload=catalogue-hose-clamps --doc-dir=<folder>
```
