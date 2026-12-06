# Bosch Rexroth: pumps (`catalogue-bosch-rexroth-pumps`)

**27 family listings, 313 size rows**, brand `bosch-rexroth` (authorised distributor), spec template `pump-spec`. Loaded LIVE 2026-12-06.

| Shelf | Listings | SKUs |
|---|---|---|
| `hydraulic-vane-pumps` | 3 | `IH-RX-VPV`, `IH-RX-PSV`, `IH-RX-PV7-1X` |
| `hydraulic-piston-pumps` | 13 | `IH-RX-A10VO-5X`, `IH-RX-SYDFE1-2X`, `IH-RX-A4VG-40`, `IH-RX-A18VO-11`, `IH-RX-A17VO-11`, `IH-RX-A7VO-63` … |
| `hydraulic-power-units` | 2 | `IH-RX-ABAPG-PV7`, `IH-RX-ABAPG-A10VSO` |
| `hydraulic-gear-pumps` | 7 | `IH-RX-PGZ-1X`, `IH-RX-PGH-3X`, `IH-RX-PGH-2X`, `IH-RX-PGF`, `IH-RX-AZPG-22`, `IH-RX-AZPN` … |
| `radial-piston-pumps` | 2 | `IH-RX-PR4-1X`, `IH-RX-PR4-3X` |

## Source and claims

- One listing per Rexroth family and series. The size table holds every size Bosch Rexroth's data sheet lists, as printed: displacement, nominal and maximum pressure (bar), flow (L/min), speed, torque, power and weight. The sizes use the metric rating columns added to `variant-columns.ts` in the same change.
- The technical data, ordering-code notes and FAQs come only from Bosch Rexroth data sheets (RE numbers cited on each page) and Rexroth product pages. The copy is written for Indus.
- Images are Bosch Rexroth maker photos from Rexroth's own asset server, converted to JPEG. Families with no Rexroth photo have no image.
- Part numbers are `IH-RX-<family>-<size>`. They are Indus row numbers, not Rexroth material numbers. Rexroth type codes and R9 numbers are search aliases.

## Held as drafts

`IH-RX-PSV`: no data sheet was obtained, or the data was low confidence. They stay drafts until a data sheet is found.

Load: `tsx src/scripts/import-lifting-catalogue.ts --payload=catalogue-bosch-rexroth-pumps --image-dir=<folder> --publish`. Megamenu entries for the new shelves: `src/scripts/add-rexroth-nav-entries.ts`.
