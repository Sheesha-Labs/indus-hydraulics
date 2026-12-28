# Cryogenic control, vacuum jacketed, high pressure and LNG valves (`catalogue-cryogenic-control-lng`)

**56 listings, 382 part-number rows**, own label (`indus`), five new shelves under `cryogenic-valves`, spec template `process-valve-spec`. Loaded LIVE 2026-12-28 with 96 images and one data sheet per listing. Phases 2 and 3 of the cryogenic range; phase 1 is `catalogue-gas-tank-valves`.

| Shelf | Listings | Part numbers |
|---|---|---|
| `cryogenic-control-valves` | 8 | 163 |
| `vacuum-jacketed-cryogenic-valves` | 11 | 52 |
| `high-pressure-cryogenic-valves` | 8 | 39 |
| `lng-fuelling-equipment` | 18 | 64 |
| `liquid-cylinder-valves-fittings` | 11 | 64 |

## Part numbers

`IH-CTV-<family>-<version>`. The letters and figures after the family are explained on each listing. On the globe control valves they are the size and then the seat diameter.

## Claims

- Dimensions, Kv, set ranges and closing flows are published catalogue figures. Every listing says they are confirmed on the offer drawing.
- No approval is claimed. Actuated shut-off valves tell the buyer to ask for the maximum working pressure, because the catalogue gives only the body rating.
- Kv is in the type column, because the size table has no Kv column.

## Corrected or left out because the catalogue table looked wrong

- Vacuum jacketed angle globe valve, vent nozzles and one angled breakaway: the table headings did not match the drawing, so the values follow the drawing letters.
- DN50 butt weld breakaway: one length (905 mm on a 203 mm coupling) left out.
- 300 bar gas globe valve: the two thread sizes looked swapped, so it is not listed.
- Bellows sealed and electric control valves stop at DN300, because the lengths above that do not rise with the size.
- Manual bellows sealed globe valves are not listed. No size table was available.

## Images

Supplier catalogue photos and drawings with the maker's marks removed. No image was generated.

## Load

```
tsx src/scripts/import-lifting-catalogue.ts --payload=catalogue-cryogenic-control-lng --image-dir=<folder> --publish
tsx src/scripts/attach-product-documents.ts --payload=catalogue-cryogenic-control-lng --doc-dir=<folder>
```
