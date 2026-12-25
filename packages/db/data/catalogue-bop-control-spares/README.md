# BOP control unit spare parts (`catalogue-bop-control-spares`)

**30 listings, 518 part-number rows**, brand `indus`, shelf `bop-control-units`, spec template `bop-equipment-spec`. Loaded LIVE 2026-12-25.

| Group | Listings | What |
|---|---|---|
| Koomey-type (`IH-KMY-…`) | 28 | Selector and bypass valves, TR / KR / AKR regulators, pressure switches, transmitters, relief, check, ball, needle, air and shuttle valves, air cylinders, air and triplex pumps, accumulators and bladders, charging kit, gauges, air preparation, strainers, junction boxes, repair kits |
| Cameron and NOV Shaffer (`IH-CCU-CONTROL-PARTS`) | 1 | Control unit parts by reference number |
| FKQ type (`IH-FKQ-CONTROL-SPARES`) | 1 | 34ZS21 valves, regulators and pumps |

## Claims

- Rows are Indus part numbers built on the reference number (`IH-KMY-1330-4100`). Maker names are used for interchange only: every page says the make offered is stated on the quotation and that Indus is not affiliated with the maker. No authorised-distributor claim.
- Cross-references carry `variantPartNumber`. Numbers that point to more than one part are search aliases only.
- KR and AKR regulator port sizes differ between published lists, so the page asks for the port size with the order.
- Photos are catalogue photos of the part type. They are representative, and several are small.

## Size table keys

Use `nominalSize`, not `size`, and keep `setRange`, `grade`, `dial` and `weightLbs` out of the rows. Those keys switch the storefront table to its rigging or valve layout, which hides the description column. Outlet range, material, dial size and weight are part of the `item` text instead.

## Load

```
tsx src/scripts/import-lifting-catalogue.ts --payload=catalogue-bop-control-spares --image-dir=<folder> --publish
tsx src/scripts/attach-product-documents.ts --payload=catalogue-bop-control-spares --doc-dir=<folder>
```
