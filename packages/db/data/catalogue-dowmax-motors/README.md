# Eaton DOWMAX: motors, brakes and valves (`catalogue-dowmax-motors`)

**20 listings, 208 rows**, brand `eaton`, spec template `pump-spec`. Loaded LIVE 2026-12-25.

| Shelf | Listings | What |
|---|---|---|
| `axial-piston-motors` | 17 | ME100 to ME4100, MB and BB/BC brake motors, MK two-speed, planetary gear units, flange kits |
| `counterbalance-valves` | 3 | C100, C300B and CW300A counterbalance valves with brake valves |

## Source and claims

- All data come from the maker's DOWMAX catalogue BC444081704987. The copy is written for Indus. No authorised-distributor claim is made.
- The catalogue does not label the ME photos by model, so their alt text calls them representative.
- Motors with an `S` suffix are customer specials. The copy says they are checked with the maker and does not promise a standard replacement.
- `eaton-dowmax-me-low-speed-high-torque-motors` was already live and stays as the family page.

## Load

```
tsx src/scripts/import-lifting-catalogue.ts --payload=catalogue-dowmax-motors --image-dir=<folder> --publish
tsx src/scripts/attach-product-documents.ts --payload=catalogue-dowmax-motors --doc-dir=<folder>
```
