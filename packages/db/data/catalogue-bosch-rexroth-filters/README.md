# Bosch Rexroth: filters (`catalogue-bosch-rexroth-filters`)

**6 family listings, 62 size rows**, brand `bosch-rexroth` (authorised distributor), spec template `filter-spec`. Loaded LIVE 2026-12-06.

| Shelf | Listings | SKUs |
|---|---|---|
| `hydraulic-filters` | 6 | `IH-RX-WO-WE`, `IH-RX-7SL-50SL`, `IH-RX-FILTER-ELEMENTS`, `IH-RX-TLF`, `IH-RX-ABUKG-4X`, `IH-RX-10TE` |

## Source and claims

- One listing per Rexroth family and series. The size table holds every size Bosch Rexroth's data sheet lists, as printed: displacement, nominal and maximum pressure (bar), flow (L/min), speed, torque, power and weight. The sizes use the metric rating columns added to `variant-columns.ts` in the same change.
- The technical data, ordering-code notes and FAQs come only from Bosch Rexroth data sheets (RE numbers cited on each page) and Rexroth product pages. The copy is written for Indus.
- Images are Bosch Rexroth maker photos from Rexroth's own asset server, converted to JPEG. Families with no Rexroth photo have no image.
- Part numbers are `IH-RX-<family>-<size>`. They are Indus row numbers, not Rexroth material numbers. Rexroth type codes and R9 numbers are search aliases.

## Held as drafts

`IH-RX-WO-WE`, `IH-RX-7SL-50SL`, `IH-RX-TLF`: no data sheet was obtained, or the data was low confidence. They stay drafts until a data sheet is found.

Load: `tsx src/scripts/import-lifting-catalogue.ts --payload=catalogue-bosch-rexroth-filters --image-dir=<folder> --publish`. Megamenu entries for the new shelves: `src/scripts/add-rexroth-nav-entries.ts`.
