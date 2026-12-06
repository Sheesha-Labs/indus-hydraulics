# Bosch Rexroth: motors (`catalogue-bosch-rexroth-motors`)

**33 family listings, 370 size rows**, brand `bosch-rexroth` (authorised distributor), spec template `pump-spec`. Loaded LIVE 2026-12-06.

| Shelf | Listings | SKUs |
|---|---|---|
| `axial-piston-motors` | 17 | `IH-RX-A6VE-71`, `IH-RX-A10VER-52`, `IH-RX-A10VM-52`, `IH-RX-A10VE-52`, `IH-RX-A6VE-6X`, `IH-RX-AA6VM-63` … |
| `vane-motors` | 2 | `IH-RX-MV037`, `IH-RX-MV015` |
| `hydraulic-gear-motors` | 4 | `IH-RX-AZMG-2X`, `IH-RX-AZMB-3X`, `IH-RX-AZMN`, `IH-RX-AZMF` |
| `radial-piston-motors` | 10 | `IH-RX-MCR-E`, `IH-RX-MCR-D`, `IH-RX-MCR-R`, `IH-RX-MCR-T`, `IH-RX-MCR-S`, `IH-RX-MCR-A` … |

## Source and claims

- One listing per Rexroth family and series. The size table holds every size Bosch Rexroth's data sheet lists, as printed: displacement, nominal and maximum pressure (bar), flow (L/min), speed, torque, power and weight. The sizes use the metric rating columns added to `variant-columns.ts` in the same change.
- The technical data, ordering-code notes and FAQs come only from Bosch Rexroth data sheets (RE numbers cited on each page) and Rexroth product pages. The copy is written for Indus.
- Images are Bosch Rexroth maker photos from Rexroth's own asset server, converted to JPEG. Families with no Rexroth photo have no image.
- Part numbers are `IH-RX-<family>-<size>`. They are Indus row numbers, not Rexroth material numbers. Rexroth type codes and R9 numbers are search aliases.

## Withheld values

- `mcr-w-radial-piston-motor` {"frame": "MCR20"}: maxSpeed1L, maxSpeed2W, maxSpeedHighFlow1L, shown as "on request". Reason: RE 15200/2023-05-26 prints 215 rpm for MCR20 1395 cm3, same as MCR10 785 cm3; implausible, withheld pending Rexroth confirmation.
- `mcr-c-radial-piston-motor` {"displacement": "3000"}: specificTorque, shown as "on request". Reason: printed 44 Nm/bar inconsistent with printed 19099 Nm at 400 bar.
- `mcr-h-radial-piston-motor` {"displacement": "3000"}: specificTorque, shown as "on request". Reason: printed 44 Nm/bar inconsistent with printed 19099 Nm at 400 bar.

Load: `tsx src/scripts/import-lifting-catalogue.ts --payload=catalogue-bosch-rexroth-motors --image-dir=<folder> --publish`. Megamenu entries for the new shelves: `src/scripts/add-rexroth-nav-entries.ts`.
