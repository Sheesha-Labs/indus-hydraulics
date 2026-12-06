# Parker: monitoring (`catalogue-parker-monitoring`)

**2 family listings, 18 size rows**, brand `parker`, spec template `filter-spec`. Loaded LIVE 2026-12-06.

| Shelf | Listings | SKUs |
|---|---|---|
| `fluid-condition-monitors` | 2 | `IH-PK-SYSTEM20`, `IH-PK-ICOUNTOS` |

## Source and claims

- One listing per Parker family (including the Denison, Commercial, Nichols/Torqmotor, Oildyne, Calzoni and Olaer lines Parker owns). The size table holds every size the Parker catalogue lists, as printed, in the metric rating columns (displacement, nominal and maximum pressure in bar, flow in L/min, speed, torque, power, weight). Where a catalogue gives continuous and intermittent figures, the table shows the continuous one and the rest sits in a "Further data by size" table in the description.
- Technical data, ordering-code notes and FAQs come only from Parker catalogues and data sheets (catalogue numbers cited on each page) and Parker product pages. The copy is written for Indus. No authorised-distributor claim is made.
- Images are Parker maker photos from Parker's own image servers, converted to JPEG. Families with no Parker photo have no image.
- Part numbers on new listings are `IH-PK-<family>-<size>`: Indus row numbers, not Parker part numbers. Parker model codes are search aliases.

Load: `tsx src/scripts/import-lifting-catalogue.ts --payload=catalogue-parker-monitoring --image-dir=<folder> --publish`. Megamenu entry for the new shelf: `src/scripts/add-parker-nav-entries.ts`.
