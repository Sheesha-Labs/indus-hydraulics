# Parker Denison: vane pumps and spare parts (`catalogue-denison-vane-pumps-spares`)

**32 listings, 1,358 part-number rows**, brand `parker`, spec template `pump-spec`. Loaded LIVE 2026-12-25.

| Shelf | Listings | What |
|---|---|---|
| `hydraulic-vane-pumps` | 20 | 5 single, 10 double and 4 triple T6C / T67 / T7 pump models, plus one exact model-code page |
| `vane-pump-cartridges-spares` (new) | 12 | Cartridge kits 7B, 6C, 6D, 7D, 7E/6E, 6CM, 6DM, 6EM; cam rings; shaft kits; seal kits; port plates |

## Source and claims

- Pump data come from Parker catalogue HY29-0001/UK, spare part numbers from Parker bulletin MSG30-0134, and maintenance advice from Parker guide HY29-0022/UK. All copy is written for Indus. No authorised-distributor claim is made.
- Pump rows (`IH-PK-T7EE-052`) are Indus row numbers. Spare rows are `IH-PK-` plus the maker number, which also leads the description and is a search alias.
- Cartridge pressure and speed limits are per position: double and triple pumps are capped at 2,200 rpm.
- A type 6E cartridge uses the 7E number, as the bulletin says. Kits for W shafts, through-drive and hybrid pumps are only partly listed. The T7DD seal kit is blank in the bulletin, so no number is shown.
- Images are Parker photos, catalogue drawings and service photos. Photos are representative of the pump type and say so in the alt text.

## Values and units

The storefront appends the spec template's unit, so displacement, peak pressure, speed and weight store the bare value with `unit` set.

## Load

```
tsx src/scripts/import-lifting-catalogue.ts --payload=catalogue-denison-vane-pumps-spares --image-dir=<folder> --publish
tsx src/scripts/attach-product-documents.ts --payload=catalogue-denison-vane-pumps-spares --doc-dir=<folder>
```

A product may have only one `datasheet` document (partial unique index), so the parts bulletin is a `service_manual` on the pump listings.
