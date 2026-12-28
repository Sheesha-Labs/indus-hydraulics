# Gas tank valves (`catalogue-gas-tank-valves`)

**62 listings, 782 part-number rows**, own label (`indus`), five new shelves under `cryogenic-valves`, spec template `process-valve-spec`. Loaded LIVE 2026-12-28 with 140 images and one data sheet per listing.

| Shelf | Listings | Part numbers |
|---|---|---|
| `cryogenic-tank-globe-valves` | 22 | 297 |
| `cryogenic-check-valves-strainers` | 16 | 201 |
| `cryogenic-safety-diverter-valves` | 10 | 113 |
| `cryogenic-pressure-regulators` | 9 | 57 |
| `cryogenic-emergency-shut-off-valves` | 5 | 114 |

## Part numbers

`IH-CTV-<family>-<DN><version>[-S<spring>]`. `M` is a metric pipe end, `N` an NPS pipe end, and `S1` upwards the spring ranges from low to high. Each listing explains its own letters.

## Claims

- Dimensions, weights, Cv, ratings and set ranges are the published catalogue figures. Every listing says they are confirmed on the offer drawing.
- Emergency shut-off valves show the maximum working pressure beside the PN rating, because the catalogue gives a lower figure for the actuated valve.
- Short stem valves are listed for gas from -40 °C only, never for cryogenic liquid.
- No approval is claimed. The listings ask the buyer to state the approvals, oxygen cleaning and certificates.

## Left out because the catalogue table looked wrong

- NPS socket rows of the PN 63 short stem valve (heights repeat the long stem valve).
- NPS socket rows of the socket weld strainers (socket bores repeat the metric rows).
- Face-to-face length of the Class 150 emergency shut-off valve (repeats the weld end length).
- The diaphragm type emergency shut-off valve (sizes and bores are reversed).

Vacuum jacketed, 32 MPa and LNG fuelling products are not in this payload.

## Images

Supplier catalogue photos and drawings with the maker's marks retouched. No image was generated.

## Load

```
tsx src/scripts/import-lifting-catalogue.ts --payload=catalogue-gas-tank-valves --image-dir=<folder> --publish
tsx src/scripts/attach-product-documents.ts --payload=catalogue-gas-tank-valves --doc-dir=<folder>
```
