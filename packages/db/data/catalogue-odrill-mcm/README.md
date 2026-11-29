# O'Drill MCM — `catalogue-odrill-mcm`

**30 listings, 835 part numbers, 299 cross-references**, branded O'Drill MCM (`brandSlug: odrill-mcm`), filed on
six existing shelves. Indus is an authorised O'Drill MCM distributor (Ayush, 2026-11-29). O'Drill/MCM, Inc. of
Houston makes valves its literature calls 100% interchangeable with DEMCO, OTECO, Cameron, Retsco, Baker and
Halliburton designs.

| Family | SKUs | Shelf | Rows |
|---|---|---|---|
| DGV gate valves, DEMCO DM type, 2/3/4 in + kits + parts | `IH-ODM-DGV-2/3/4`, `-DGV-KITS`, `-DGV-PARTS` | `oilfield-gate-valves`, `gate-valve-repair-kits` | 196 |
| GV gate valves, OTECO Model 72 / Cameron Type 'S' Flex-Seal type, 2/3/4–5 in + parts | `IH-ODM-GV-2/3/4`, `-GV-PARTS` | same | 111 |
| DRV shear relief, DEMCO type, 2/3 in + parts and pins | `IH-ODM-DRV-2/3`, `-DRV-PARTS` | `oilfield-pressure-relief-valves` | 65 |
| PRV shear relief, Cameron & OTECO type, 2/3 in + parts | `IH-ODM-PRV-2/3`, `-PRV-PARTS` | same | 44 |
| Type B / C reset relief, Cameron & Retsco type, incl. 7,500 psi + kits + parts | `IH-ODM-RRV-2B/3B/3C/3C-7500`, `-RRV-KITS`, `-RRV-PARTS` | same | 118 |
| Float valves Model F, G, GA, Baker type + kits + parts | `IH-ODM-FV-F/G`, `-FV-KITS`, `-FV-PARTS` | `oilfield-float-valves` | 222 |
| Plug valves, Halliburton type + kits and parts | `IH-ODM-PV`, `-PV-PARTS` | `oilfield-plug-valves` | 34 |
| Butterfly NE-C (long neck), NE-I, NE-D (short neck) | `IH-ODM-NEC/NEI/NED` | `butterfly-valves` | 45 |

## Part numbers

Rows are `IH-ODM-<O'Drill number>`: `IH-ODM-DGVRK250-101` is O'Drill kit DGVRK250-101. Where O'Drill prints no
number for a complete valve, the row number is built from the build: `IH-ODM-DGV3-5K-W80R` = DGV 3 in 5,000 psi,
butt weld Sch. 80, regular-port body; `IH-ODM-V-336-FLG` = GV model V-336 with flanged ends; `IH-ODM-NEC-L-4` =
NE-C lug 4 in. Model 72-type gate packing numbers are bare model codes in the brochure (224, 336 …) and are listed
as `IH-ODM-GP-224`. DRV assembly numbers follow O'Drill's decode (base-series-body-stem-sub): `IH-ODM-2656-10232`.

## Cross-references

- Per-size rows (`variantPartNumber`) print in the size table: Baker numbers for float valves and kits; OTECO and
  Cameron numbers for PRV parts; Cameron valve assembly and part numbers for the GV range, and OTECO Model 72 model
  (GV224 …) for each GV valve — all as O'Drill prints them.
- Family rows feed `/replacement/<brand>/<mpn>`: DEMCO DM, shear relief, NE-C; OTECO Model 72, PRV; Cameron Type S
  Flex-Seal, Type B/C; Retsco Type B/C; Baker Model F/G/GA; Halliburton plug valve.

## Claims

- Interchange wording only as O'Drill publishes it, per family. NE-C ↔ DEMCO NE-C comes from odrillmcm.com; NE-I and
  NE-D carry no interchange claim.
- Trademark/non-affiliation line on every listing. No API monogram or NACE claim. H2S only on RRV and plug valve
  (as printed); DNV type approval "available" on RRVs only. Warranty 1 year — `warrantyMonths` is set to 12 by a
  one-off update (the loader does not carry it): re-apply after a reload.

## Known brochure problems (not published)

- GV 5 in 3,000/5,000 psi weights printed 26/28 lb; only V-524 (175 lb) carries a weight.
- Float Model GA 5F 6R metal kit printed `M-134-200` — the Model F 4R complete-valve number. Left out; Baker
  017134200 noted in the kit copy.
- Float 1R recess diameter R printed smaller than D; R not published.
- Plug valve repair/seal kit row has un-headed columns; only 1 in (K113/K111) and 2 in (K295/K291, under the 2 in
  column) are listed.
- Cameron O-ring printed `18493-2` on the 3 in 5,000 psi column, normalised to `18493-02`.

## Images

66 attachments from 33 JPEGs: O'Drill product photographs from odrillmcm.com and crops of the brochures (product
photos, cutaways, exploded drawings). Text overlays and an OEM "type" stamp were painted out of three crops.
Generator, transcriptions and images live with the research export, outside the repo (passed with `--image-dir=`).

Load: `tsx src/scripts/import-lifting-catalogue.ts --payload=catalogue-odrill-mcm --image-dir=<folder> --publish`
(LIVE 2026-11-29).
