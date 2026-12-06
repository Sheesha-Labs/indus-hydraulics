# Bosch Rexroth: valves (`catalogue-bosch-rexroth-valves`)

**80 family listings, 534 size rows**, brand `bosch-rexroth` (authorised distributor), spec template `valve-spec`. Loaded LIVE 2026-12-06.

| Shelf | Listings | SKUs |
|---|---|---|
| `load-holding-valves` | 12 | `IH-RX-OC-SPECIAL`, `IH-RX-OC-AUX`, `IH-RX-OC-VRFC`, `IH-RX-OC-AVBC`, `IH-RX-OC-VRBC90`, `IH-RX-OC-MOTOR` … |
| `valve-amplifiers-joysticks` | 8 | `IH-RX-4TH5-4TH6`, `IH-RX-VT-MSPA2-1`, `IH-RX-VT-MRPA`, `IH-RX-VT-VSPA2-1`, `IH-RX-VT-VSPA1-1`, `IH-RX-VT-11131-11132` … |
| `pressure-switches-transducers` | 3 | `IH-RX-HED8-2X`, `IH-RX-HED5-3X`, `IH-RX-HM20-2X` |
| `subplates-manifolds` | 6 | `IH-RX-HSR10`, `IH-RX-HSR06`, `IH-RX-HSA`, `IH-RX-SUBPLATE-DB`, `IH-RX-SUBPLATE-NG10`, `IH-RX-SUBPLATE-NG6` |
| `proportional-servo-valves` | 13 | `IH-RX-4WRLE-4X`, `IH-RX-4WRPEH-10-3X`, `IH-RX-4WRPEH-6-3X`, `IH-RX-DREBE6X`, `IH-RX-ZDRE-6-ZDREE-6-1X`, `IH-RX-DRE-6-DREE-6-1X` … |
| `logic-element-cartridges` | 2 | `IH-RX-LC-LFA-PRESSURE`, `IH-RX-LC-LFA` |
| `flow-control-valves` | 7 | `IH-RX-2FR-10-16`, `IH-RX-2FRM-6-3X`, `IH-RX-MG-MK`, `IH-RX-Z2FS-22-3X`, `IH-RX-Z2FS-16-3X`, `IH-RX-Z2FS-10-3X` … |
| `check-relief-selector-valves` | 18 | `IH-RX-DA6V-5X`, `IH-RX-ZDR-10-D-5X`, `IH-RX-ZDR-6-D-4X`, `IH-RX-DR-10-DP-4X`, `IH-RX-DR-6-DP-5X`, `IH-RX-ZDB-10-Z2DB-10-4X` … |
| `directional-control-valves` | 11 | `IH-RX-WEH-WH`, `IH-RX-WMR6`, `IH-RX-WH6-WP6`, `IH-RX-5WE10`, `IH-RX-WE10-E`, `IH-RX-WE6-73-A12` … |

## Source and claims

- One listing per Rexroth family and series. The size table holds every size Bosch Rexroth's data sheet lists, as printed: displacement, nominal and maximum pressure (bar), flow (L/min), speed, torque, power and weight. The sizes use the metric rating columns added to `variant-columns.ts` in the same change.
- The technical data, ordering-code notes and FAQs come only from Bosch Rexroth data sheets (RE numbers cited on each page) and Rexroth product pages. The copy is written for Indus.
- Images are Bosch Rexroth maker photos from Rexroth's own asset server, converted to JPEG. Families with no Rexroth photo have no image.
- Part numbers are `IH-RX-<family>-<size>`. They are Indus row numbers, not Rexroth material numbers. Rexroth type codes and R9 numbers are search aliases.

## Held as drafts

`IH-RX-4TH5-4TH6`, `IH-RX-VT-MSPA2-1`, `IH-RX-VT-11131-11132`, `IH-RX-VT-11118`, `IH-RX-SUBPLATE-DB`, `IH-RX-S-CHECK`: no data sheet was obtained, or the data was low confidence. They stay drafts until a data sheet is found.

Load: `tsx src/scripts/import-lifting-catalogue.ts --payload=catalogue-bosch-rexroth-valves --image-dir=<folder> --publish`. Megamenu entries for the new shelves: `src/scripts/add-rexroth-nav-entries.ts`.
