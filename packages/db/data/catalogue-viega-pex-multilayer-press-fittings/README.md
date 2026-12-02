# Viega — `catalogue-viega-pex-multilayer-press-fittings`

**235 listings, 1419 part numbers, 580 images** on shelf `pex-multilayer-press-fittings`, branded Viega. Wave 2 of the Viega agency
(piping, valves and tools; Ayush, 2026-12-02). Built by `w2_build.py` in the research export (outside the repo).

| System | Listings |
|---|---|
| Viega Raxofix | 69 |
| Viega Sanfix Fosta | 46 |
| Viega PureFlow Press | 39 |
| Viega Smartpress | 38 |
| Viega Pexfit Pro | 16 |
| Viega ManaBloc | 14 |
| Viega PureFlow Crimp | 13 |

- One listing per Viega product type per system; a listing merges the Viega models of that type (e.g. with and without
  SC-Contur, base and XL). Rows are `IH-VGA-<Viega article / part no.>`, family SKU `IH-VGA-<lead model>`.
- A model or article Viega files under several ranges is listed once (tools range first, then range order); Wave 1 parts
  are excluded. Discontinued rows (`*)` "Discontinued, limited availability" / "Available while supplies last") are left out.
- System facts (material, seal, applications, operating limits, pipe, approvals) come only from Viega's range pages
  (viega.com international catalogue) and the Viega US Catalog 2026 system pages, summarised in `w2_ranges.py`.
  US ranges carry no pressure/temperature figures because Viega's US range pages give none — they point to the TDS.
- Images: Viega web-catalog product photos (PP*) and line drawings (LD*), maker images used as authorised distributor.
- Documents: `data/viega-documents-wave2` (instructions for use, recognised approval certificates).

Load: `tsx src/scripts/import-lifting-catalogue.ts --payload=catalogue-viega-pex-multilayer-press-fittings --image-dir=<export>/indus-images-w2 --publish`
