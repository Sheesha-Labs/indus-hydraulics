-- S27 (boards 202-206): settings defaults, each awaiting sign-off (KB; the accountant for the absorb method).
--   money       short-paid at 95%, reminder steps -7/0/+7/+14, call task after 21 days, credit hold at 30 days
--               overdue, 24-hour bank-change cooling-off, re-screen every 90 days, the accountant's address (empty
--               blocks the month pack with a reason), a Helper sees bank details masked, a short payment absorbed as
--               payment bank charges, a month pack may go with gaps listed
--   zoho.write  the write scopes Ops asks for, and the contact fields it keeps in step (never bank details)

BEGIN;

INSERT INTO "ops"."settings_entry" ("key", "value", "version", "ownerOnly", "signoffStatus", "updatedAt")
VALUES
  ('money', '{"shortPaidPct":95,"paymentReminderSteps":[-7,0,7,14],"callTaskAfterDays":21,"creditHoldOverdueDays":30,"bankChangeCoolingOffHours":24,"rescreenDays":90,"accountantEmail":null,"helperSeesBankDetails":"masked","absorbMethod":"payment_bank_charges","monthPackAllowIncomplete":true}', 0, true, 'awaiting', now()),
  ('zoho.write', '{"writeScopes":["ZohoBooks.estimates.ALL","ZohoBooks.invoices.ALL","ZohoBooks.creditnotes.ALL","ZohoBooks.contacts.ALL","ZohoBooks.customerpayments.UPDATE"],"contactSyncFields":["name","legalName","trn","email","phone","billingAddress","currency"]}', 0, true, 'awaiting', now())
ON CONFLICT ("key") DO NOTHING;

COMMIT;
