# Parker: valves (`catalogue-parker-valves`)

**18 family listings, 53 size rows**, brand `parker`, spec template `valve-spec`. Loaded LIVE 2026-12-06.

| Shelf | Listings | SKUs |
|---|---|---|
| `check-relief-selector-valves` | 12 | `IH-PK-R4U`, `IH-PK-R5U`, `IH-PK-R4R`, `IH-PK-R1E02`, `IH-PK-ZDR`, `IH-PK-R4V-R6V-TUV` … |
| `directional-control-valves` | 6 | `IH-PK-4D02V-4D03-4D06`, `IH-PK-D31-D111VW`, `IH-PK-D3FB`, `IH-PK-D1FB`, `IH-PK-D1VW`, `IH-PK-D3W` |

## Source and claims

- One listing per Parker family (including the Denison, Commercial, Nichols/Torqmotor, Oildyne, Calzoni and Olaer lines Parker owns). The size table holds every size the Parker catalogue lists, as printed, in the metric rating columns (displacement, nominal and maximum pressure in bar, flow in L/min, speed, torque, power, weight). Where a catalogue gives continuous and intermittent figures, the table shows the continuous one and the rest sits in a "Further data by size" table in the description.
- Technical data, ordering-code notes and FAQs come only from Parker catalogues and data sheets (catalogue numbers cited on each page) and Parker product pages. The copy is written for Indus. No authorised-distributor claim is made.
- Images are Parker maker photos from Parker's own image servers, converted to JPEG. Families with no Parker photo have no image.
- Part numbers on new listings are `IH-PK-<family>-<size>`: Indus row numbers, not Parker part numbers. Parker model codes are search aliases.

Load: `tsx src/scripts/import-lifting-catalogue.ts --payload=catalogue-parker-valves --image-dir=<folder> --publish`.
