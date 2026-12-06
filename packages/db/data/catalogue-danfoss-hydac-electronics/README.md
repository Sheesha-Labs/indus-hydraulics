# Danfoss, Vickers, Char-Lynn, Eaton and HYDAC: electronics (`catalogue-danfoss-hydac-electronics`)

**16 family listings, 115 size rows**, brands `danfoss` (9), `hydac` (6), `vickers` (1), spec template `valve-spec`. Loaded LIVE 2026-12-06.

| Shelf | Listings | SKUs |
|---|---|---|
| `valve-amplifiers-joysticks` | 5 | `IH-VK-EEA-PAM`, `IH-DF-PVRE-PROF1`, `IH-DF-JS2000`, `IH-DF-JS1000`, `IH-DF-PVRES` |
| `mobile-machine-controllers` | 5 | `IH-DF-PLUS1-IO`, `IH-DF-PLUS1-MC`, `IH-DF-DP6XX`, `IH-DF-DP250`, `IH-DF-DP200` |
| `pressure-switches-transducers` | 2 | `IH-HY-HDA-HPT`, `IH-HY-EDS-HPS` |
| `temperature-level-flow-sensors` | 4 | `IH-HY-EVS-HFT`, `IH-HY-ENS-HNS`, `IH-HY-ETS-HTS`, `IH-HY-ETS-HTT` |

## Source and claims

- One listing per maker family. The size table holds every size or model the maker's catalogue lists, as printed, in the metric rating columns; columns the table cannot carry sit in a "Further data by size" table in the description.
- Technical data, ordering-code notes and FAQs come only from the makers' own catalogues and data sheets (document numbers cited on each page) and their product pages. The copy is written for Indus. No authorised-distributor claim is made.
- Ownership is stated as it stands: Vickers, Char-Lynn and the Eaton hydraulics lines have been part of Danfoss since 2021 (Vickers filtration stayed with Eaton); the Danfoss OM* orbital motors and Char-Lynn VIS/HP30 are now made by WHITE Drive Motors & Steering and keep their original names.
- Images are maker photos from the makers' own sites, converted to JPEG. Families with no usable maker photo have no image.
- Part numbers on new listings are Indus row numbers (`IH-DF-`, `IH-VK-`, `IH-CL-`, `IH-EA-`, `IH-HY-` + family + size), not maker part numbers. Maker model codes are search aliases.

## Held as drafts

`IH-DF-JS2000`: no current maker data sheet, or low confidence in the published values. They stay drafts until a catalogue confirms them.

Load: `tsx src/scripts/import-lifting-catalogue.ts --payload=catalogue-danfoss-hydac-electronics --image-dir=<folder> --publish`. Brands `danfoss` and `eaton`: `src/scripts/add-danfoss-eaton-brands.ts`. Megamenu entries for the four new shelves: `src/scripts/add-danfoss-hydac-nav-entries.ts`.
