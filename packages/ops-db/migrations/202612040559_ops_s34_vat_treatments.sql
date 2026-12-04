-- S34-T02 (board 215): the VAT setting gains the three treatments the page shows — export evidence, the AED line
-- on foreign-currency quotations, the mixed goods/services rates and the offer line switch. Adds only missing
-- fields; a value the Owner already set is kept. Idempotent.
UPDATE ops.settings_entry
   SET value = jsonb_build_object(
         'exportEvidence', '["Bill of lading", "Air waybill", "Exit certificate"]'::jsonb,
         'aedLineWhenForeign', true,
         'mixedGoodsPct', 0,
         'mixedServicesPct', (value ->> 'standardRatePct')::numeric,
         'offerLine', true
       ) || value,
       "updatedAt" = now()
 WHERE key = 'vat'
   AND NOT (value ? 'exportEvidence' AND value ? 'aedLineWhenForeign' AND value ? 'mixedGoodsPct'
            AND value ? 'mixedServicesPct' AND value ? 'offerLine');
