# Danfoss, Vickers, Char-Lynn, Eaton and HYDAC: motors (`catalogue-danfoss-hydac-motors`)

**54 family listings, 537 size rows**, brands `danfoss` (28), `char-lynn` (15), `vickers` (6), `eaton` (5), spec template `pump-spec`. Loaded LIVE 2026-12-06.

| Shelf | Listings | SKUs |
|---|---|---|
| `axial-piston-motors` | 11 | `IH-EA-71392-72450`, `IH-EA-741-743-746`, `IH-VK-MFX-MFW`, `IH-VK-MVX-MVW`, `IH-VK-HMV-HMR`, `IH-VK-HMF-HMA` … |
| `vane-motors` | 1 | `IH-VK-M-VANE-MOTOR` |
| `hydraulic-gear-motors` | 7 | `IH-VK-S26`, `IH-DF-D-GEAR-MOTOR`, `IH-DF-SGM3`, `IH-DF-SGM2`, `IH-DF-SNM3NN`, `IH-DF-SNM2NN` … |
| `orbital-hydraulic-motors` | 35 | `IH-DF-XCEL`, `IH-CL-103`, `IH-CL-J-SERIES`, `IH-CL-T-SERIES`, `IH-CL-W-SERIES`, `IH-CL-101` … |

## Source and claims

- One listing per maker family. The size table holds every size or model the maker's catalogue lists, as printed, in the metric rating columns; columns the table cannot carry sit in a "Further data by size" table in the description.
- Technical data, ordering-code notes and FAQs come only from the makers' own catalogues and data sheets (document numbers cited on each page) and their product pages. The copy is written for Indus. No authorised-distributor claim is made.
- Ownership is stated as it stands: Vickers, Char-Lynn and the Eaton hydraulics lines have been part of Danfoss since 2021 (Vickers filtration stayed with Eaton); the Danfoss OM* orbital motors and Char-Lynn VIS/HP30 are now made by WHITE Drive Motors & Steering and keep their original names.
- Images are maker photos from the makers' own sites, converted to JPEG. Families with no usable maker photo have no image.
- Part numbers on new listings are Indus row numbers (`IH-DF-`, `IH-VK-`, `IH-CL-`, `IH-EA-`, `IH-HY-` + family + size), not maker part numbers. Maker model codes are search aliases.

## Existing listings enriched in place

`IH-CL-103`, `IH-CL-101`, `IH-CL-104` were already live. They keep their SKU, URL, photos and every part number. The Char-Lynn pages give each part number the ratings of its size, matched on displacement; the Vickers pump pages keep their material numbers and carry the catalogue's per-size data in the description.

## Held as drafts

`IH-EA-JMF`, `IH-DF-WG`: no current maker data sheet, or low confidence in the published values. They stay drafts until a catalogue confirms them.

Load: `tsx src/scripts/import-lifting-catalogue.ts --payload=catalogue-danfoss-hydac-motors --image-dir=<folder> --publish`. Brands `danfoss` and `eaton`: `src/scripts/add-danfoss-eaton-brands.ts`. Megamenu entries for the four new shelves: `src/scripts/add-danfoss-hydac-nav-entries.ts`.
