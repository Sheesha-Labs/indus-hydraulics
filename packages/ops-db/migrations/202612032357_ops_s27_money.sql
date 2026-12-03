-- S27 (boards 202-206): money columns, the supplier payment person guard, and the read views.
--   payment_allocation  fxDifferenceAed
--   payment_received    heldReason, taskId
--   client_invoice      overdueSince, disputedAt
--   supplier_payment    instructionCopiedAt, zohoMatchProposedAt
--   trigger             supplier_payment_person_guard: approved only from ready_for_approval, by the active Owner,
--                       to a verified, current bank account past its cooling-off; paid only from approved, released
--                       by an active user, with a bank reference or a Zoho payment
--   views               receivables_ageing_v, payables_due_v, order_exposure_v (owner postgres; ops_app SELECT)
-- Asserts the catalogue rows month_pack, supplier_payments (locked Never) and payment_reminders exist.

BEGIN;

ALTER TABLE ops.payment_allocation ADD COLUMN IF NOT EXISTS "fxDifferenceAed" numeric(18,4) NOT NULL DEFAULT 0;
ALTER TABLE ops.payment_received
  ADD COLUMN IF NOT EXISTS "heldReason" text,
  ADD COLUMN IF NOT EXISTS "taskId" uuid;
ALTER TABLE ops.client_invoice
  ADD COLUMN IF NOT EXISTS "overdueSince" date,
  ADD COLUMN IF NOT EXISTS "disputedAt" timestamptz(3);
ALTER TABLE ops.supplier_payment
  ADD COLUMN IF NOT EXISTS "instructionCopiedAt" timestamptz(3),
  ADD COLUMN IF NOT EXISTS "zohoMatchProposedAt" timestamptz(3);

CREATE OR REPLACE FUNCTION ops.supplier_payment_person_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path = ops, pg_catalog AS $$
DECLARE acct record;
BEGIN
  IF NEW."status" = 'approved' AND NEW."status" IS DISTINCT FROM OLD."status" THEN
    IF OLD."status" <> 'ready_for_approval' THEN
      RAISE EXCEPTION 'a supplier payment is approved only once it is ready for approval' USING ERRCODE = 'check_violation';
    END IF;
    IF NEW."approvedById" IS NULL OR NOT EXISTS (
      SELECT 1 FROM ops."user" u WHERE u."id" = NEW."approvedById" AND u."role" = 'owner' AND u."status" = 'active'
    ) THEN
      RAISE EXCEPTION 'only the active owner approves a supplier payment' USING ERRCODE = 'check_violation';
    END IF;
    SELECT a."status", a."supersededAt", a."coolingOffUntil" INTO acct
      FROM ops.supplier_bank_account a WHERE a."id" = NEW."bankAccountId";
    IF NOT FOUND OR acct."status" <> 'verified' OR acct."supersededAt" IS NOT NULL
       OR (acct."coolingOffUntil" IS NOT NULL AND acct."coolingOffUntil" > now()) THEN
      RAISE EXCEPTION 'the bank account is not verified, is superseded, or is inside its cooling-off' USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  IF NEW."status" = 'paid' AND NEW."status" IS DISTINCT FROM OLD."status" THEN
    IF OLD."status" <> 'approved' THEN
      RAISE EXCEPTION 'a supplier payment is marked paid only once approved' USING ERRCODE = 'check_violation';
    END IF;
    IF NEW."releasedById" IS NULL OR NOT EXISTS (
      SELECT 1 FROM ops."user" u WHERE u."id" = NEW."releasedById" AND u."status" = 'active'
    ) THEN
      RAISE EXCEPTION 'a person releases a supplier payment' USING ERRCODE = 'check_violation';
    END IF;
    IF NEW."bankReference" IS NULL AND NEW."zohoPaymentId" IS NULL THEN
      RAISE EXCEPTION 'a paid supplier payment carries the bank reference or the Zoho payment' USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS supplier_payment_person_guard ON ops.supplier_payment;
CREATE TRIGGER supplier_payment_person_guard BEFORE UPDATE ON ops.supplier_payment
  FOR EACH ROW EXECUTE FUNCTION ops.supplier_payment_person_guard();

CREATE OR REPLACE VIEW ops.receivables_ageing_v AS
SELECT ci."id", ci."orderId", ci."clientId", ci."number", ci."kind", ci."currency", ci."dueAt",
       ci."amountDue" - ci."amountPaid" AS "outstanding",
       round((ci."amountDue" - ci."amountPaid") * COALESCE(ci."fxRateToAed", CASE WHEN ci."currency" = 'AED' THEN 1 END), 2) AS "outstandingAed",
       CASE WHEN ci."dueAt" IS NULL OR ci."dueAt" >= current_date THEN 'current'
            WHEN current_date - ci."dueAt" <= 30 THEN '1_30'
            WHEN current_date - ci."dueAt" <= 60 THEN '31_60'
            WHEN current_date - ci."dueAt" <= 90 THEN '61_90'
            ELSE '90_plus' END AS "bucket"
  FROM ops.client_invoice ci
 WHERE ci."status" NOT IN ('paid', 'void', 'written_off', 'draft') AND ci."kind" <> 'credit_note';

CREATE OR REPLACE VIEW ops.payables_due_v AS
SELECT sp."id", sp."supplierPoId", sp."supplierId", sp."kind", sp."status", sp."amount", sp."currency", sp."dueAt",
       sp."trigger", sp."triggerMetAt"
  FROM ops.supplier_payment sp
 WHERE sp."status" NOT IN ('paid', 'cancelled');

CREATE OR REPLACE VIEW ops.order_exposure_v AS
SELECT o."id" AS "orderId", o."ref", o."currency", o."stage",
       COALESCE((SELECT sum(ci."amountDue" - ci."amountPaid") FROM ops.client_invoice ci
                  WHERE ci."orderId" = o."id" AND ci."status" NOT IN ('paid', 'void', 'written_off', 'draft') AND ci."kind" <> 'credit_note'), 0) AS "receivable",
       COALESCE((SELECT sum(sp."amount") FROM ops.supplier_payment sp
                  WHERE sp."supplierPoId" IN (SELECT p."id" FROM ops.supplier_po p WHERE p."orderId" = o."id")
                    AND sp."status" NOT IN ('paid', 'cancelled')), 0) AS "payable"
  FROM ops."order" o
 WHERE o."stage" NOT IN ('closed', 'cancelled');

ALTER VIEW ops.receivables_ageing_v OWNER TO postgres;
ALTER VIEW ops.payables_due_v OWNER TO postgres;
ALTER VIEW ops.order_exposure_v OWNER TO postgres;
GRANT SELECT ON ops.receivables_ageing_v, ops.payables_due_v, ops.order_exposure_v TO ops_app;

DO $$
DECLARE k text;
BEGIN
  FOREACH k IN ARRAY ARRAY['month_pack', 'supplier_payments', 'payment_reminders'] LOOP
    IF NOT EXISTS (SELECT 1 FROM ops.autopilot_action_def WHERE key = k) THEN
      RAISE EXCEPTION 'S27 expects action % from the S03 catalogue seed', k;
    END IF;
  END LOOP;
  IF NOT EXISTS (SELECT 1 FROM ops.autopilot_action_def WHERE key = 'supplier_payments' AND "lockedLevel" = 'never') THEN
    RAISE EXCEPTION 'supplier_payments must be locked at Never';
  END IF;
END $$;

COMMIT;
