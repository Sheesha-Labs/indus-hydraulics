# Viega MegaPressG gas press range — `catalogue-viega-gas-press`

**21 listings, 234 part numbers**, branded Viega (`brandSlug: viega`). Indus Hydraulics holds a Viega
agency / authorised-distributor agreement (Ayush, 2026-12-02). Wave 1 of the Viega programme: the range Viega
Middle East sells in the UAE for LPG and natural gas.

| Family | Listings | Shelf | Rows |
|---|---|---|---|
| MegaPressG fittings ½–4" (base model + XL model per listing): 90°/45° elbows and street elbows, couplings with and without stop, extended coupling, reducers, tees, NPT-branch tee, male/female adapters, cap, flange, unions | 16 | `gas-press-fittings` | 200 |
| MegaPressG ball valves 6675 / .1 / .2 / .3 / XL | 1 | `gas-press-fittings` | 27 |
| MegaPress XL PressBooster kit, XL ring set, ½–2" jaw & ring set, Pressgun 6 Plus | 4 | `press-tools-jaws-rings` | 7 |

New root category `press-fitting-systems-uae` (Press Fittings & Building Services, position 28) with two shelves;
new spec template `press-fitting-spec`.

## Part numbers

Rows are `IH-VGA-<Viega part/article no.>` (`IH-VGA-25201` = Viega 25201, ½" MegaPressG 90° elbow). Family SKUs are
`IH-VGA-<lead model>` (`IH-VGA-6616`). Discontinued rows (Viega footnote "Available while supplies last") are left out;
"available soon" rows (Model 6615.1) are listed and flagged in the copy.

## Facts and sources

Only Viega documents: viega.us model pages (sizes, ports, weights, packs, components); MegaPressG product instructions
PI-MP 531441 (fuel gas 0–125 psi, insertion depths, tool by size); engineering spec ES-MP 0223 (ASTM A53/A106 Sch 10–40
for fuel gas, ASTM A420 / ASME B16.3, ANSI LC 4 / CSA 6.32, ASTM F3226); MegaPressG brochure 01898 (−40 to 180 °F, UL 180);
CSA certificate 2492156 (2026-04-20, press-connect gas fittings); Viega Middle East Civil Defence deck 02/25 (IMQ test to
ANSI LC 4 with UAE pipe). The brochure also prints "200 PSI" and "Schedule 5" — those are non-gas ratings and are not used.
**No Civil Defence approval is claimed**; listings say what Viega states and offer the certificates.

## Images and documents

58 attachments: Viega web-catalog product photos (PP*) and line drawings (LD*), maker images used as authorised
distributor. Documents (`data/viega-documents-gas-press`, 103 attachments; CSA 2492156 lists the fittings only, so it is not on the ball valve): product instructions, submittal package (the
one datasheet per product), CSA 2492156, UL MH65252, IAPMO 5318, ICC-ES ESL-1443; valve instructions and TDS. The Viega
Middle East catalogue is not attached (it prints Viega's own sales contacts).

Generators live with the research export outside the repo (`w1_build.py`, `w1_documents.py`).

Load (LIVE 2026-12-02):
`tsx src/scripts/import-lifting-catalogue.ts --payload=catalogue-viega-gas-press --image-dir=<indus-images-w1> --publish`, then
`tsx src/scripts/attach-product-documents.ts --payload=viega-documents-gas-press --doc-dir=<export>/Documents`,
brand `src/imports/2026-12-02-viega-brand-page/run.ts --write --logo=… → --publish`, `megamenu.ts`.
