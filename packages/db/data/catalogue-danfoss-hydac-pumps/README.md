# Danfoss, Vickers, Char-Lynn, Eaton and HYDAC: pumps (`catalogue-danfoss-hydac-pumps`)

**41 family listings, 613 size rows**, brands `vickers` (13), `danfoss` (13), `hydac` (13), `eaton` (2), spec template `pump-spec`. Loaded LIVE 2026-12-06.

| Shelf | Listings | SKUs |
|---|---|---|
| `hydraulic-piston-pumps` | 21 | `IH-VK-TVX`, `IH-VK-TVW`, `IH-VK-PVW-PFW`, `IH-VK-PVX-PFX`, `IH-VKS-PVB-SERIES-VARIABLE-DISPLACEMENT-OPEN-CIRCUIT-PIS`, `IH-DF-X20` … |
| `hydraulic-vane-pumps` | 10 | `IH-VK-VMQ`, `IH-VK-V-SERIES`, `IH-VKR-V10-V20`, `IH-VK-VQ-VQH`, `IH-HY-VP-VPB`, `IH-HY-FZP-MFZP` … |
| `hydraulic-gear-pumps` | 10 | `IH-DF-XD-D`, `IH-DF-TAP4NN`, `IH-DF-SNP3NN`, `IH-DF-SNP2NN-SKP2NN`, `IH-DF-SHP2`, `IH-DF-SNP1NN-SKP1NN` … |

## Source and claims

- One listing per maker family. The size table holds every size or model the maker's catalogue lists, as printed, in the metric rating columns; columns the table cannot carry sit in a "Further data by size" table in the description.
- Technical data, ordering-code notes and FAQs come only from the makers' own catalogues and data sheets (document numbers cited on each page) and their product pages. The copy is written for Indus. No authorised-distributor claim is made.
- Ownership is stated as it stands: Vickers, Char-Lynn and the Eaton hydraulics lines have been part of Danfoss since 2021 (Vickers filtration stayed with Eaton); the Danfoss OM* orbital motors and Char-Lynn VIS/HP30 are now made by WHITE Drive Motors & Steering and keep their original names.
- Images are maker photos from the makers' own sites, converted to JPEG. Families with no usable maker photo have no image.
- Part numbers on new listings are Indus row numbers (`IH-DF-`, `IH-VK-`, `IH-CL-`, `IH-EA-`, `IH-HY-` + family + size), not maker part numbers. Maker model codes are search aliases.

## Existing listings enriched in place

`IH-VKS-PVB-SERIES-VARIABLE-DISPLACEMENT-OPEN-CIRCUIT-PIS`, `IH-VKS-PVH-SERIES-VARIABLE-DISPLACEMENT-OPEN-CIRCUIT-PIS`, `IH-VKS-PVE-SERIES-VARIABLE-DISPLACEMENT-OPEN-CIRCUIT-PIS`, `IH-VKS-PVQ-SERIES-VARIABLE-DISPLACEMENT-OPEN-CIRCUIT-PIS`, `IH-VKS-PVM-SERIES-INDUSTRIAL-AXIAL-PISTON-PUMPS`, `IH-VKR-V10-V20` were already live. They keep their SKU, URL, photos and every part number. The Char-Lynn pages give each part number the ratings of its size, matched on displacement; the Vickers pump pages keep their material numbers and carry the catalogue's per-size data in the description.

Load: `tsx src/scripts/import-lifting-catalogue.ts --payload=catalogue-danfoss-hydac-pumps --image-dir=<folder> --publish`. Brands `danfoss` and `eaton`: `src/scripts/add-danfoss-eaton-brands.ts`. Megamenu entries for the four new shelves: `src/scripts/add-danfoss-hydac-nav-entries.ts`.
