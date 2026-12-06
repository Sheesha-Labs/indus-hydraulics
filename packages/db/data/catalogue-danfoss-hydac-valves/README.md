# Danfoss, Vickers, Char-Lynn, Eaton and HYDAC: valves (`catalogue-danfoss-hydac-valves`)

**59 family listings, 966 size rows**, brands `hydac` (18), `danfoss` (17), `vickers` (12), `eaton` (12), spec template `valve-spec`. Loaded LIVE 2026-12-06.

| Shelf | Listings | SKUs |
|---|---|---|
| `mobile-directional-valves` | 21 | `IH-VK-HRC`, `IH-DF-CMA`, `IH-EA-CLS`, `IH-DF-PVE-ACTUATORS`, `IH-DF-PVG128-256`, `IH-DF-PVG120` … |
| `flow-control-valves` | 5 | `IH-DF-39055`, `IH-VK-VLC-VLE-VLH`, `IH-VK-FN-FG-FCG-FRG`, `IH-EA-FLOW-DIVIDERS`, `IH-HY-DV-DRV` |
| `check-relief-selector-valves` | 5 | `IH-VK-CG2V-CG5V`, `IH-VK-RG-RCG-RT-RCT`, `IH-VK-DT8P1-C2-C5G`, `IH-HY-RV-CHECK-CARTRIDGES`, `IH-HY-DB10-DB4E` |
| `directional-control-valves` | 3 | `IH-VK-CMJ`, `IH-VK-DG4V`, `IH-HY-4WE6` |
| `logic-element-cartridges` | 2 | `IH-VK-CVCS-CVI-CVU`, `IH-EA-LOGIC-CARTRIDGES` |
| `proportional-servo-valves` | 4 | `IH-VK-VALVISTOR-HFV`, `IH-VK-SM4-SX4`, `IH-VK-AXISPRO`, `IH-HY-P4WE6` |
| `solenoid-cartridge-valves` | 1 | `IH-EA-SOLENOID-CARTRIDGES` |
| `proportional-cartridge-valves` | 1 | `IH-EA-PROPORTIONAL-CARTRIDGES` |
| `cartridge-pressure-control-valves` | 1 | `IH-EA-PRESSURE-CARTRIDGES` |
| `counterbalance-valves` | 1 | `IH-EA-COUNTERBALANCE-CARTRIDGES` |
| `cartridge-flow-control-valves` | 1 | `IH-EA-FLOW-CARTRIDGES` |
| `cartridge-check-shuttle-valves` | 2 | `IH-EA-DIRECTIONAL-CARTRIDGES`, `IH-EA-CHECK-CARTRIDGES` |
| `subplates-manifolds` | 1 | `IH-EA-CARTRIDGE-HOUSINGS` |
| `specialty-cartridge-valves` | 2 | `IH-EA-CARTRIDGE-COILS`, `IH-HY-L-CEE` |
| `steering-units` | 9 | `IH-DF-OLS-OVPL`, `IH-DF-OSQ`, `IH-DF-VSP`, `IH-DF-OSPU`, `IH-DF-OSPM`, `IH-DF-OSPL` … |

## Source and claims

- One listing per maker family. The size table holds every size or model the maker's catalogue lists, as printed, in the metric rating columns; columns the table cannot carry sit in a "Further data by size" table in the description.
- Technical data, ordering-code notes and FAQs come only from the makers' own catalogues and data sheets (document numbers cited on each page) and their product pages. The copy is written for Indus. No authorised-distributor claim is made.
- Ownership is stated as it stands: Vickers, Char-Lynn and the Eaton hydraulics lines have been part of Danfoss since 2021 (Vickers filtration stayed with Eaton); the Danfoss OM* orbital motors and Char-Lynn VIS/HP30 are now made by WHITE Drive Motors & Steering and keep their original names.
- Images are maker photos from the makers' own sites, converted to JPEG. Families with no usable maker photo have no image.
- Part numbers on new listings are Indus row numbers (`IH-DF-`, `IH-VK-`, `IH-CL-`, `IH-EA-`, `IH-HY-` + family + size), not maker part numbers. Maker model codes are search aliases.

## Held as drafts

`IH-VK-HRC`, `IH-VK-CMJ`, `IH-EA-CARTRIDGE-HOUSINGS`, `IH-DF-OSPM`, `IH-HY-RMS202`: no current maker data sheet, or low confidence in the published values. They stay drafts until a catalogue confirms them.

Load: `tsx src/scripts/import-lifting-catalogue.ts --payload=catalogue-danfoss-hydac-valves --image-dir=<folder> --publish`. Brands `danfoss` and `eaton`: `src/scripts/add-danfoss-eaton-brands.ts`. Megamenu entries for the four new shelves: `src/scripts/add-danfoss-hydac-nav-entries.ts`.
