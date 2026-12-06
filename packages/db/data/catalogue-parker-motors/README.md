# Parker: motors (`catalogue-parker-motors`)

**43 family listings, 1001 size rows**, brand `parker`, spec template `pump-spec`. Loaded LIVE 2026-12-06.

| Shelf | Listings | SKUs |
|---|---|---|
| `axial-piston-motors` | 7 | `IH-PK-F10`, `IH-PK-V14`, `IH-PK-V12`, `IH-PK-T12`, `IH-PK-F1-MOTOR`, `IH-PK-F12-MOTOR` … |
| `orbital-hydraulic-motors` | 21 | `IH-PAR-BH-SERIES-BRAKE-MOTORS`, `IH-PK-DG`, `IH-PK-DF`, `IH-PAR-BG-SERIES-BRAKE-TORQMOTORS`, `IH-PAR-TK-SERIES-TORQMOTORS`, `IH-PK-TGK` … |
| `vane-motors` | 2 | `IH-PK-M3B-M4`, `IH-PK-M5` |
| `radial-piston-motors` | 1 | `IH-PK-CALZONI-MR` |
| `hydraulic-gear-motors` | 12 | `IH-PK-PGM610`, `IH-PK-PGM505`, `IH-PK-PGM511`, `IH-PK-PGM640`, `IH-PK-PGM620`, `IH-PK-PGM365` … |

## Source and claims

- One listing per Parker family (including the Denison, Commercial, Nichols/Torqmotor, Oildyne, Calzoni and Olaer lines Parker owns). The size table holds every size the Parker catalogue lists, as printed, in the metric rating columns (displacement, nominal and maximum pressure in bar, flow in L/min, speed, torque, power, weight). Where a catalogue gives continuous and intermittent figures, the table shows the continuous one and the rest sits in a "Further data by size" table in the description.
- Technical data, ordering-code notes and FAQs come only from Parker catalogues and data sheets (catalogue numbers cited on each page) and Parker product pages. The copy is written for Indus. No authorised-distributor claim is made.
- Images are Parker maker photos from Parker's own image servers, converted to JPEG. Families with no Parker photo have no image.
- Part numbers on new listings are `IH-PK-<family>-<size>`: Indus row numbers, not Parker part numbers. Parker model codes are search aliases.

## Existing listings enriched in place

`IH-PAR-BH-SERIES-BRAKE-MOTORS`, `IH-PAR-BG-SERIES-BRAKE-TORQMOTORS`, `IH-PAR-TK-SERIES-TORQMOTORS`, `IH-PAR-TC-SERIES-TORQMOTORS`, `IH-PAR-TB-SERIES-TORQMOTORS`, `IH-PAR-110A-SERIES-HYDRAULIC-MOTORS`, `IH-PAR-TJ-SERIES-TORQMOTORS`, `IH-PAR-TG-SERIES-TORQMOTORS`, `IH-PAR-TF-SERIES-TORQMOTORS` were already live with Parker part numbers. They keep their SKU, URL, photos and every part number; each part number now carries the ratings of its size, matched on the displacement code inside the part number. Their copy, specs and FAQs are rewritten from the catalogue.

## Held as drafts

`IH-PK-NICHOLS-716`, `IH-PK-M5`: no dedicated data sheet, or low confidence in the published values. They stay drafts until a catalogue confirms them.

Load: `tsx src/scripts/import-lifting-catalogue.ts --payload=catalogue-parker-motors --image-dir=<folder> --publish`.
