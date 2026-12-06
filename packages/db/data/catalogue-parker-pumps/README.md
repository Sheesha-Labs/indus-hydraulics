# Parker: pumps (`catalogue-parker-pumps`)

**71 family listings, 658 size rows**, brand `parker`, spec template `pump-spec`. Loaded LIVE 2026-12-06.

| Shelf | Listings | SKUs |
|---|---|---|
| `hydraulic-piston-pumps` | 35 | `IH-PK-PC3`, `IH-PK-EP2-EP3`, `IH-PK-GOLD-CUP-PORT-BLOCK`, `IH-PK-GOLD-CUP-CONTROL-MANIFOLD`, `IH-PK-GOLD-CUP-CAM-CRADLE`, `IH-PK-GOLD-CUP-SHAFT` … |
| `hydraulic-gear-pumps` | 28 | `IH-PK-C101-C102`, `IH-PK-PGP529H`, `IH-PK-PGP523H`, `IH-PK-PGP610`, `IH-PK-PGP365`, `IH-PK-PGP350` … |
| `hydraulic-vane-pumps` | 8 | `IH-PK-DCP`, `IH-PK-T7-VARIABLE-SPEED`, `IH-PK-T6H-T7H`, `IH-PK-T6CCZ`, `IH-PK-T6G-T67G-T6ZC`, `IH-PK-T6-MOBILE` … |

## Source and claims

- One listing per Parker family (including the Denison, Commercial, Nichols/Torqmotor, Oildyne, Calzoni and Olaer lines Parker owns). The size table holds every size the Parker catalogue lists, as printed, in the metric rating columns (displacement, nominal and maximum pressure in bar, flow in L/min, speed, torque, power, weight). Where a catalogue gives continuous and intermittent figures, the table shows the continuous one and the rest sits in a "Further data by size" table in the description.
- Technical data, ordering-code notes and FAQs come only from Parker catalogues and data sheets (catalogue numbers cited on each page) and Parker product pages. The copy is written for Indus. No authorised-distributor claim is made.
- Images are Parker maker photos from Parker's own image servers, converted to JPEG. Families with no Parker photo have no image.
- Part numbers on new listings are `IH-PK-<family>-<size>`: Indus row numbers, not Parker part numbers. Parker model codes are search aliases.

## Existing listings enriched in place

`IH-PAR-D-SERIES-FIXED-DISPLACEMENT-GEAR-PUMPS`, `IH-PAR-HD-SERIES-FIXED-DISPLACEMENT-GEAR-PUMPS` were already live with Parker part numbers. They keep their SKU, URL, photos and every part number; each part number now carries the ratings of its size, matched on the displacement code inside the part number. Their copy, specs and FAQs are rewritten from the catalogue.

## Held as drafts

`IH-PK-PV-E`, `IH-PK-T7-VARIABLE-SPEED`: no dedicated data sheet, or low confidence in the published values. They stay drafts until a catalogue confirms them.

Load: `tsx src/scripts/import-lifting-catalogue.ts --payload=catalogue-parker-pumps --image-dir=<folder> --publish`.
