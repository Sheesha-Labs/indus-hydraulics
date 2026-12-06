# Danfoss, Vickers, Char-Lynn, Eaton and HYDAC: filters (`catalogue-danfoss-hydac-filters`)

**7 family listings, 34 size rows**, brands `vickers` (7), spec template `filter-spec`. Loaded LIVE 2026-12-06.

| Shelf | Listings | SKUs |
|---|---|---|
| `hydraulic-filters` | 7 | `IH-VK-OFRS15-HS22`, `IH-VK-OF3`, `IH-VK-OLF15V`, `IH-VK-HF4RT`, `IH-VK-BR110-BR210`, `IH-VK-HV3R` … |

## Source and claims

- One listing per maker family. The size table holds every size or model the maker's catalogue lists, as printed, in the metric rating columns; columns the table cannot carry sit in a "Further data by size" table in the description.
- Technical data, ordering-code notes and FAQs come only from the makers' own catalogues and data sheets (document numbers cited on each page) and their product pages. The copy is written for Indus. No authorised-distributor claim is made.
- Ownership is stated as it stands: Vickers, Char-Lynn and the Eaton hydraulics lines have been part of Danfoss since 2021 (Vickers filtration stayed with Eaton); the Danfoss OM* orbital motors and Char-Lynn VIS/HP30 are now made by WHITE Drive Motors & Steering and keep their original names.
- Images are maker photos from the makers' own sites, converted to JPEG. Families with no usable maker photo have no image.
- Part numbers on new listings are Indus row numbers (`IH-DF-`, `IH-VK-`, `IH-CL-`, `IH-EA-`, `IH-HY-` + family + size), not maker part numbers. Maker model codes are search aliases.

## Held as drafts

`IH-VK-OLF15V`: no current maker data sheet, or low confidence in the published values. They stay drafts until a catalogue confirms them.

Load: `tsx src/scripts/import-lifting-catalogue.ts --payload=catalogue-danfoss-hydac-filters --image-dir=<folder> --publish`. Brands `danfoss` and `eaton`: `src/scripts/add-danfoss-eaton-brands.ts`. Megamenu entries for the four new shelves: `src/scripts/add-danfoss-hydac-nav-entries.ts`.
