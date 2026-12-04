-- S28 (boards 196-200): order exception defaults, awaiting sign-off (KB).
--   reinspectionCostDefault     board 196: who pays a re-inspection when the defect is the supplier's (P20)
--   reinspectionLeadWorkingDays board 196: working days from "rework ready" to the re-inspection
--   supplierSilentWorkingDays   board 197: working days without a reply before a supplier counts as silent
--   claimAckWorkingDays         board 199: working days to acknowledge a client's claim
--   cargoInsurancePct           board 199: insured value as a percentage of the invoice value (CIF + 10% = 110)
--   cargoInsuranceExcessAed     board 199: the policy excess; empty until the policy is on file
--   holdPaymentOnDocumentMismatch board 200: a supplier document mismatch holds the balance payment

BEGIN;

INSERT INTO "ops"."settings_entry" ("key", "value", "version", "ownerOnly", "signoffStatus", "updatedAt")
VALUES
  ('exceptions', '{"reinspectionCostDefault":"charge_supplier","reinspectionLeadWorkingDays":1,"supplierSilentWorkingDays":5,"claimAckWorkingDays":2,"cargoInsurancePct":110,"cargoInsuranceExcessAed":null,"holdPaymentOnDocumentMismatch":true}', 0, true, 'awaiting', now())
ON CONFLICT ("key") DO NOTHING;

COMMIT;
