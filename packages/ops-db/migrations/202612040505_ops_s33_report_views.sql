-- S33-T01 · Reports: six read-only views over the tables the console writes, so the reports agree with the
-- records to the unit. Every threshold is read from settings (reports.sla, reports.stage_probabilities,
-- reports.lapse_after_days, pricing.defaults.floorPct) inside the view, never written as a literal rule.
-- security_invoker = true: the views see what ops_app sees (RLS applies). Columns marked "sensitive" carry
-- internal economics; the read functions mask them for a Helper without canSeeMargins. Idempotent.

-- Views carry no data; dropped and recreated so a re-run can change their column lists.
DROP VIEW IF EXISTS ops.report_margin_month, ops.report_quotation_line_margin, ops.report_pipeline_enquiry,
  ops.report_outcome_line, ops.report_quotation_outcome, ops.report_overdue_item CASCADE;

-- ── Overdue work (board 53) ─────────────────────────────────────────────────────────────────────────────────
CREATE OR REPLACE VIEW ops.report_overdue_item WITH (security_invoker = true) AS
WITH sla AS (SELECT coalesce((SELECT value FROM ops.settings_entry WHERE key = 'reports.sla'), '{}'::jsonb) AS v),
-- Who a row waits on when the source names nobody: the active Owner, or the active Helper for purchasing work.
people AS (SELECT (SELECT id FROM ops."user" WHERE role = 'owner' AND status = 'active' ORDER BY "createdAt" LIMIT 1) AS owner_id,
                  (SELECT id FROM ops."user" WHERE role = 'helper' AND status = 'active' ORDER BY "createdAt" LIMIT 1) AS helper_id),
items AS (
-- Supplier RFQs unanswered: sent, nothing back, past the reply-by (+ grace working days).
SELECT 'supplier_rfq'::text AS item_type,
       'supplier_rfq_recipient'::text AS subject_type,
       rr.id AS subject_id,
       r.ref AS ref,
       CASE rr.status WHEN 'opened' THEN 'opened, no reply' WHEN 'auto_reply' THEN 'auto-reply only' ELSE 'no reply' END AS label,
       r."enquiryId" AS enquiry_id,
       NULL::numeric AS value_aed,
       (SELECT count(*) FROM ops.supplier_rfq_line l WHERE l."rfqId" = r.id AND l."droppedAt" IS NULL)::text || ' lines' AS value_note,
       ops.add_working_days(((coalesce(rr."replyBy", r."replyBy") + time '23:59') AT TIME ZONE 'Asia/Dubai'),
                            ((sla.v -> 'supplierRfq' ->> 'graceWorkingDays')::int)) AS due_at,
       floor(extract(epoch FROM now() - ops.add_working_days(((coalesce(rr."replyBy", r."replyBy") + time '23:59') AT TIME ZONE 'Asia/Dubai'),
                            ((sla.v -> 'supplierRfq' ->> 'graceWorkingDays')::int))) / 60)::int AS overdue_minutes,
       CASE WHEN EXISTS (SELECT 1 FROM ops.assistant_action a
                          WHERE a."actionKey" = 'chase_suppliers' AND a."subjectId" = r.id
                            AND a.state IN ('queued', 'running'))
            THEN 'assistant' ELSE 'person' END AS waits_on,
       coalesce(p.helper_id, e."ownerId", p.owner_id) AS waits_on_user_id,
       'escalate'::text AS action_key,
       NULL::numeric AS margin_pct,
       rr."createdAt" AS created_at
  FROM ops.supplier_rfq_recipient rr
  JOIN ops.supplier_rfq r ON r.id = rr."rfqId"
  JOIN ops.enquiry e ON e.id = r."enquiryId"
  CROSS JOIN sla CROSS JOIN people p
 WHERE rr."removedAt" IS NULL AND rr."withdrawnAt" IS NULL AND rr."replyByPausedAt" IS NULL
   AND rr.status IN ('sent', 'opened', 'auto_reply', 'no_reply')
   AND coalesce(rr."replyBy", r."replyBy") IS NOT NULL
   AND ops.add_working_days(((coalesce(rr."replyBy", r."replyBy") + time '23:59') AT TIME ZONE 'Asia/Dubai'),
                            ((sla.v -> 'supplierRfq' ->> 'graceWorkingDays')::int)) < now()
UNION ALL
-- Quotations not sent: quotes in, the last confirmed supplier quote older than N working days, nothing sent.
SELECT 'quotation_not_sent', 'enquiry', e.id, coalesce(dq.number, e.ref), coalesce(cl.name, e.title), e.id,
       round(coalesce(dq."sellTotalAed", dq.total * CASE WHEN dq.currency = 'AED' THEN 1 ELSE dq."fxRateToAed" END), 2), NULL,
       ops.add_working_days(q.last_at, ((sla.v -> 'quotationNotSent' ->> 'afterWorkingDaysFromLastSupplierQuote')::int)),
       floor(extract(epoch FROM now() - ops.add_working_days(q.last_at, ((sla.v -> 'quotationNotSent' ->> 'afterWorkingDaysFromLastSupplierQuote')::int))) / 60)::int,
       'person', coalesce(e."ownerId", p.owner_id), 'send', NULL, e."createdAt"
  FROM ops.enquiry e
  JOIN LATERAL (SELECT max(sq."confirmedAt") AS last_at FROM ops.supplier_quote sq
                 WHERE sq."enquiryId" = e.id AND sq.status = 'confirmed') q ON q.last_at IS NOT NULL
  LEFT JOIN LATERAL (SELECT x.number, x."sellTotalAed", x.total, x.currency, x."fxRateToAed" FROM ops.quotation x
                      WHERE x."enquiryId" = e.id AND x.status IN ('draft', 'awaiting_approval', 'approved')
                      ORDER BY x."createdAt" DESC LIMIT 1) dq ON true
  LEFT JOIN ops.company cl ON cl.id = e."clientId"
  CROSS JOIN sla CROSS JOIN people p
 WHERE e.stage IN ('quotes_in', 'pricing') AND e."mergedIntoId" IS NULL
   AND NOT EXISTS (SELECT 1 FROM ops.quotation x WHERE x."enquiryId" = e.id AND x."sentAt" IS NOT NULL)
   AND ops.add_working_days(q.last_at, ((sla.v -> 'quotationNotSent' ->> 'afterWorkingDaysFromLastSupplierQuote')::int)) < now()
UNION ALL
-- Lines to review: an intake batch still open past N working hours.
SELECT 'lines_to_review', 'intake_batch', b.id, coalesce(e.ref, 'Intake'), coalesce(e.title, 'Lines to review'), b."enquiryId", NULL,
       (SELECT count(*) FROM ops.intake_file f WHERE f."batchId" = b.id)::text || ' files',
       b."createdAt",
       ops.working_minutes_between(b."createdAt", now()) - ((sla.v -> 'linesToReview' ->> 'afterWorkingHours')::int) * 60,
       'person', coalesce(e."ownerId", p.owner_id), 'review', NULL, b."createdAt"
  FROM ops.intake_batch b
  LEFT JOIN ops.enquiry e ON e.id = b."enquiryId"
  CROSS JOIN sla CROSS JOIN people p
 WHERE b.status = 'open'
   AND ops.working_minutes_between(b."createdAt", now()) > ((sla.v -> 'linesToReview' ->> 'afterWorkingHours')::int) * 60
UNION ALL
-- Call-backs not made past N working hours.
SELECT 'callback', 'callback_request', c.id, coalesce(c.name, c."phoneE164", 'Website visitor'),
       replace(coalesce(c."trigger"::text, 'call-back'), '_', ' '), c."enquiryId", NULL, NULL,
       c."receivedAt",
       ops.working_minutes_between(c."receivedAt", now()) - ((sla.v -> 'callback' ->> 'afterWorkingHours')::int) * 60,
       'person', p.owner_id, 'call', NULL, c."receivedAt"
  FROM ops.callback_request c
  CROSS JOIN sla CROSS JOIN people p
 WHERE c.status IN ('new', 'calling', 'no_answer')
   AND ops.working_minutes_between(c."receivedAt", now()) > ((sla.v -> 'callback' ->> 'afterWorkingHours')::int) * 60
UNION ALL
-- Proposals waiting for the Owner in Review past N working hours.
SELECT 'proposal', 'assistant_action', a.id, coalesce(aq.number, a.ref), a.headline, a."enquiryId",
       round(coalesce(aq."sellTotalAed", aq.total * CASE WHEN aq.currency = 'AED' THEN 1 ELSE aq."fxRateToAed" END), 2), NULL,
       a."createdAt",
       ops.working_minutes_between(a."createdAt", now()) - ((sla.v -> 'proposalWaiting' ->> 'afterWorkingHours')::int) * 60,
       'person', p.owner_id, 'review',
       aq."marginPct",
       a."createdAt"
  FROM ops.assistant_action a
  LEFT JOIN LATERAL (SELECT q.number, q."marginPct", q."sellTotalAed", q.total, q.currency, q."fxRateToAed"
                       FROM ops.quotation q WHERE q."approvalActionId" = a.id LIMIT 1) aq ON true
  CROSS JOIN sla CROSS JOIN people p
 WHERE a.state = 'proposed' AND a.surface = 'review'
   AND ops.working_minutes_between(a."createdAt", now()) > ((sla.v -> 'proposalWaiting' ->> 'afterWorkingHours')::int) * 60
UNION ALL
-- Advances unpaid N days after the proforma was issued.
SELECT 'advance', 'order', o.id, o.ref, 'Advance unpaid', o."enquiryId", NULL, NULL,
       d."issuedAt" + make_interval(days => ((sla.v -> 'advanceUnpaid' ->> 'afterDaysFromProforma')::int)),
       floor(extract(epoch FROM now() - (d."issuedAt" + make_interval(days => ((sla.v -> 'advanceUnpaid' ->> 'afterDaysFromProforma')::int)))) / 60)::int,
       'person', p.owner_id, 'call_accounts', NULL, o."createdAt"
  FROM ops."order" o
  JOIN LATERAL (SELECT min(x."issuedAt") AS "issuedAt" FROM ops.document x
                 WHERE x."orderId" = o.id AND x.kind = 'proforma_invoice' AND x."issuedAt" IS NOT NULL) d ON d."issuedAt" IS NOT NULL
  CROSS JOIN sla CROSS JOIN people p
 WHERE coalesce(o."advancePct", 0) > 0 AND o."advanceReceivedAt" IS NULL AND o.stage NOT IN ('closed', 'cancelled')
   AND d."issuedAt" + make_interval(days => ((sla.v -> 'advanceUnpaid' ->> 'afterDaysFromProforma')::int)) < now()
UNION ALL
-- Invoices past their due date, not paid or written off.
SELECT 'invoice', 'client_invoice', i.id, coalesce(i.number, 'Invoice'), co.name,
       (SELECT o."enquiryId" FROM ops."order" o WHERE o.id = i."orderId"),
       round((coalesce(i."amountDue", i.total) - coalesce(i."amountPaid", 0)) * coalesce(i."fxRateToAed", 1), 2), NULL,
       (i."dueAt" + time '23:59') AT TIME ZONE 'Asia/Dubai',
       floor(extract(epoch FROM now() - ((i."dueAt" + time '23:59') AT TIME ZONE 'Asia/Dubai')) / 60)::int,
       'person', p.owner_id, 'call_accounts', NULL, i."createdAt"
  FROM ops.client_invoice i
  LEFT JOIN ops.company co ON co.id = i."clientId"
  CROSS JOIN people p
 WHERE i.status IN ('sent', 'part_paid', 'short_paid', 'overdue') AND i."writtenOffAt" IS NULL
   AND i."dueAt" IS NOT NULL AND ((i."dueAt" + time '23:59') AT TIME ZONE 'Asia/Dubai') < now()
UNION ALL
-- Inspection releases pending N working days after the inspection date.
SELECT 'inspection', 'inspection', n.id, coalesce(sp.number, o.ref, 'Inspection'),
       coalesce(nullif(n."decisionNote", ''), n.location, 'release pending'), o."enquiryId", NULL, NULL,
       ops.add_working_days(n."scheduledAt", ((sla.v -> 'inspectionRelease' ->> 'afterWorkingDaysFromScheduled')::int)),
       floor(extract(epoch FROM now() - ops.add_working_days(n."scheduledAt", ((sla.v -> 'inspectionRelease' ->> 'afterWorkingDaysFromScheduled')::int))) / 60)::int,
       'person', coalesce(p.helper_id, p.owner_id), 'chase', NULL, n."createdAt"
  FROM ops.inspection n
  LEFT JOIN ops.supplier_po sp ON sp.id = n."supplierPoId"
  LEFT JOIN ops."order" o ON o.id = sp."orderId"
  CROSS JOIN sla CROSS JOIN people p
 WHERE n.status IN ('planned', 'booked', 'in_progress') AND n."scheduledAt" IS NOT NULL
   AND ops.add_working_days(n."scheduledAt", ((sla.v -> 'inspectionRelease' ->> 'afterWorkingDaysFromScheduled')::int)) < now()
)
SELECT i.item_type, i.subject_type, i.subject_id, i.ref, i.label, i.enquiry_id, i.value_aed, i.value_note, i.due_at,
       i.overdue_minutes,
       CASE WHEN i.waits_on = 'assistant' THEN 'assistant' ELSE coalesce(u.role::text, 'owner') END AS waits_on,
       CASE WHEN i.waits_on = 'assistant' THEN NULL ELSE i.waits_on_user_id END AS waits_on_user_id,
       i.action_key, i.margin_pct, i.created_at,
       -- The record the row's action opens: the order for advances and inspections, the Review card for a
       -- proposal, else the enquiry.
       CASE i.item_type
         WHEN 'proposal' THEN (SELECT a.ref FROM ops.assistant_action a WHERE a.id = i.subject_id)
         WHEN 'advance' THEN (SELECT o.ref FROM ops."order" o WHERE o.id = i.subject_id)
         WHEN 'inspection' THEN (SELECT o.ref FROM ops.inspection n JOIN ops.supplier_po sp ON sp.id = n."supplierPoId"
                                   JOIN ops."order" o ON o.id = sp."orderId" WHERE n.id = i.subject_id)
         ELSE (SELECT e.ref FROM ops.enquiry e WHERE e.id = i.enquiry_id)
       END AS link_ref
  FROM items i
  LEFT JOIN ops."user" u ON u.id = i.waits_on_user_id;

COMMENT ON COLUMN ops.report_overdue_item.margin_pct IS 'sensitive: mask for Helper';

-- ── Win and loss (board 54) ─────────────────────────────────────────────────────────────────────────────────
CREATE OR REPLACE VIEW ops.report_quotation_outcome WITH (security_invoker = true) AS
SELECT x.*,
       CASE WHEN x.winning_aed IS NOT NULL AND x.our_total_aed > 0
            THEN round((x.winning_aed - x.our_total_aed) / x.our_total_aed * 100, 2) END AS price_gap_pct
  FROM (
WITH lapse AS (SELECT (SELECT (value ->> 'days')::int FROM ops.settings_entry WHERE key = 'reports.lapse_after_days') AS days),
latest AS (
  SELECT DISTINCT ON (q."enquiryId") q.*
    FROM ops.quotation q
   WHERE q."sentAt" IS NOT NULL AND q.status NOT IN ('superseded', 'cancelled')
   ORDER BY q."enquiryId", q."sentAt" DESC
),
firsts AS (SELECT q."enquiryId", min(q."sentAt") AS first_sent FROM ops.quotation q WHERE q."sentAt" IS NOT NULL GROUP BY 1)
SELECT e.id AS enquiry_id, e.ref, e."clientId" AS client_id, e."ownerId" AS owner_id,
       CASE WHEN e.stage = 'won' THEN 'won'
            WHEN e.stage = 'lost' THEN 'lost'
            WHEN l."validUntil" IS NOT NULL AND now() > (l."validUntil" + make_interval(days => lapse.days)) THEN 'lapsed'
            ELSE 'open' END AS outcome,
       e."lostReason"::text AS lost_reason,
       coalesce(l."wonAt", l."lostAt", e."closedAt",
                CASE WHEN l."validUntil" IS NOT NULL THEN (l."validUntil" + make_interval(days => lapse.days))::timestamptz END) AS decided_at,
       e."receivedAt" AS received_at,
       f.first_sent AS first_sent_at,
       round((extract(epoch FROM f.first_sent - e."receivedAt") / 86400)::numeric, 1) AS days_to_quote,
       round(l.total * CASE WHEN l.currency = 'AED' THEN 1 ELSE coalesce(l."fxRateToAed", 1) END, 2) AS our_total_aed,
       round(e."lostWinningPrice" * CASE WHEN e."lostWinningCcy" IS NULL OR e."lostWinningCcy" = 'AED' THEN 1
             ELSE (SELECT r."rateToAed" FROM ops.fx_rate r WHERE r.currency = e."lostWinningCcy"
                     AND r."rateDate" <= coalesce(l."lostAt", e."closedAt", now())::date ORDER BY r."rateDate" DESC LIMIT 1) END, 2) AS winning_aed,
       (SELECT g."tradeId" FROM ops.quotation_line ql
          JOIN ops.enquiry_line el ON el.id = ql."enquiryLineId"
          JOIN ops.trade_group g ON g.id = el."tradeGroupId"
         WHERE ql."quotationId" = l.id AND g."tradeId" IS NOT NULL
         GROUP BY g."tradeId" ORDER BY sum(coalesce(ql.amount, 0)) DESC LIMIT 1) AS trade_id,
       round(coalesce(l."sellTotalAed", l.total * coalesce(l."fxRateToAed", 1)), 2) AS value_aed,
       l."landedTotalAed" AS landed_aed
  FROM ops.enquiry e
  JOIN latest l ON l."enquiryId" = e.id
  JOIN firsts f ON f."enquiryId" = e.id
  CROSS JOIN lapse
 WHERE e."mergedIntoId" IS NULL
) x;

CREATE OR REPLACE VIEW ops.report_outcome_line WITH (security_invoker = true) AS
SELECT o.enquiry_id, g."tradeId" AS trade_id, o.outcome,
       round(coalesce(ql.amount, 0) * CASE WHEN q.currency = 'AED' THEN 1 ELSE coalesce(q."fxRateToAed", 1) END, 2) AS sell_aed
  FROM ops.report_quotation_outcome o
  JOIN LATERAL (SELECT x.id, x.currency, x."fxRateToAed" FROM ops.quotation x
                 WHERE x."enquiryId" = o.enquiry_id AND x."sentAt" IS NOT NULL AND x.status NOT IN ('superseded', 'cancelled')
                 ORDER BY x."sentAt" DESC LIMIT 1) q ON true
  JOIN ops.quotation_line ql ON ql."quotationId" = q.id AND ql.status = 'priced'
  LEFT JOIN ops.enquiry_line el ON el.id = ql."enquiryLineId"
  LEFT JOIN ops.trade_group g ON g.id = el."tradeGroupId";

-- ── Pipeline and margin (board 55) ──────────────────────────────────────────────────────────────────────────
CREATE OR REPLACE VIEW ops.report_pipeline_enquiry WITH (security_invoker = true) AS
WITH probs AS (SELECT coalesce((SELECT value FROM ops.settings_entry WHERE key = 'reports.stage_probabilities'), '{}'::jsonb) AS v),
latest AS (
  SELECT DISTINCT ON (q."enquiryId") q.*
    FROM ops.quotation q
   WHERE q.status NOT IN ('superseded', 'cancelled')
   ORDER BY q."enquiryId", q."createdAt" DESC
),
col AS (
  SELECT e.*,
         CASE WHEN e.stage IN ('new', 'qualifying') THEN 'enquiry'
              WHEN e.stage = 'sourcing' THEN 'sourcing'
              WHEN e.stage IN ('quotes_in', 'pricing') THEN 'quotes_in'
              WHEN e.stage = 'quoted' THEN 'quoted'
              WHEN e.stage = 'negotiation' THEN 'negotiation' END AS pipeline_column
    FROM ops.enquiry e
   WHERE e.stage NOT IN ('won', 'lost', 'regretted', 'closed') AND e."mergedIntoId" IS NULL
)
SELECT c.id AS enquiry_id, c.ref, c.stage::text AS stage, c.pipeline_column, c."ownerId" AS owner_id,
       round(coalesce(l."sellTotalAed", l.total * CASE WHEN l.currency = 'AED' THEN 1 ELSE coalesce(l."fxRateToAed", 1) END,
                      ((c."estValueMin" + c."estValueMax") / 2) * CASE WHEN c."estCurrency" IS NULL OR c."estCurrency" = 'AED' THEN 1
                        ELSE (SELECT r."rateToAed" FROM ops.fx_rate r WHERE r.currency = c."estCurrency" ORDER BY r."rateDate" DESC LIMIT 1) END,
                      0), 2) AS value_aed,
       CASE WHEN l.id IS NOT NULL AND (l."sellTotalAed" IS NOT NULL OR l.total IS NOT NULL) THEN 'quotation'
            WHEN c."estValueMin" IS NOT NULL AND c."estValueMax" IS NOT NULL THEN 'estimate'
            ELSE 'none' END AS value_source,
       coalesce((probs.v ->> c.pipeline_column)::int, 0) AS stage_probability_pct,
       l."probabilityPct" AS quotation_probability_pct,
       coalesce(l."probabilityPct", (probs.v ->> c.pipeline_column)::int, 0) AS effective_probability_pct,
       round(coalesce(l."sellTotalAed", l.total * CASE WHEN l.currency = 'AED' THEN 1 ELSE coalesce(l."fxRateToAed", 1) END,
                      ((c."estValueMin" + c."estValueMax") / 2) * CASE WHEN c."estCurrency" IS NULL OR c."estCurrency" = 'AED' THEN 1
                        ELSE (SELECT r."rateToAed" FROM ops.fx_rate r WHERE r.currency = c."estCurrency" ORDER BY r."rateDate" DESC LIMIT 1) END,
                      0)
             * coalesce(l."probabilityPct", (probs.v ->> c.pipeline_column)::int, 0) / 100.0, 2) AS weighted_aed,
       date_trunc('month', l."expectedPoAt")::date AS expected_po_month,
       coalesce(l.status IN ('sent', 'viewed', 'evaluating'), false) AS quoted_awaiting_po,
       l."marginPct" AS margin_pct,
       l."grossProfitAed" AS gross_profit_aed
  FROM col c
  LEFT JOIN latest l ON l."enquiryId" = c.id
  CROSS JOIN probs;

COMMENT ON COLUMN ops.report_quotation_outcome.landed_aed IS 'sensitive: mask for Helper';
COMMENT ON COLUMN ops.report_pipeline_enquiry.margin_pct IS 'sensitive: mask for Helper';
COMMENT ON COLUMN ops.report_pipeline_enquiry.gross_profit_aed IS 'sensitive: mask for Helper';

CREATE OR REPLACE VIEW ops.report_quotation_line_margin WITH (security_invoker = true) AS
SELECT q.id AS quotation_id, q."sentAt" AS sent_at, date_trunc('month', q."sentAt" AT TIME ZONE 'Asia/Dubai')::date AS month,
       g."tradeId" AS trade_id, e."ownerId" AS owner_id,
       round(coalesce(ql.amount, 0) * CASE WHEN q.currency = 'AED' THEN 1 ELSE coalesce(q."fxRateToAed", 1) END, 2) AS sell_aed,
       round(coalesce(ql."costUnitAed", 0) * ql.qty, 2) AS landed_aed,
       round(coalesce(ql.amount, 0) * CASE WHEN q.currency = 'AED' THEN 1 ELSE coalesce(q."fxRateToAed", 1) END
             - coalesce(ql."costUnitAed", 0) * ql.qty, 2) AS gp_aed
  FROM ops.quotation q
  JOIN ops.enquiry e ON e.id = q."enquiryId"
  JOIN ops.quotation_line ql ON ql."quotationId" = q.id AND ql.status = 'priced'
  LEFT JOIN ops.enquiry_line el ON el.id = ql."enquiryLineId"
  LEFT JOIN ops.trade_group g ON g.id = el."tradeGroupId"
 WHERE q."sentAt" IS NOT NULL AND q.status NOT IN ('cancelled', 'draft', 'awaiting_approval');

COMMENT ON COLUMN ops.report_quotation_line_margin.landed_aed IS 'sensitive: mask for Helper';
COMMENT ON COLUMN ops.report_quotation_line_margin.gp_aed IS 'sensitive: mask for Helper';

CREATE OR REPLACE VIEW ops.report_margin_month WITH (security_invoker = true) AS
WITH floor_pct AS (SELECT (SELECT (value ->> 'floorPct')::numeric FROM ops.settings_entry WHERE key = 'pricing.defaults') AS pct)
SELECT m.month, m.owner_id,
       sum(m.sell_aed) AS sell_aed,
       sum(m.gp_aed) AS gp_aed,
       CASE WHEN sum(m.sell_aed) > 0 THEN round(sum(m.gp_aed) / sum(m.sell_aed) * 100, 2) END AS avg_margin_pct,
       count(DISTINCT m.quotation_id) AS quotations_sent,
       (SELECT count(*) FROM ops.quotation q JOIN ops.enquiry e2 ON e2.id = q."enquiryId"
         WHERE q."approvedWithWarnings" AND q."marginPct" < (SELECT pct FROM floor_pct)
           AND q."sentAt" IS NOT NULL
           AND date_trunc('month', q."sentAt" AT TIME ZONE 'Asia/Dubai')::date = m.month
           AND e2."ownerId" IS NOT DISTINCT FROM m.owner_id) AS below_floor_approvals
  FROM ops.report_quotation_line_margin m
 GROUP BY m.month, m.owner_id;

COMMENT ON COLUMN ops.report_margin_month.gp_aed IS 'sensitive: mask for Helper';
COMMENT ON COLUMN ops.report_margin_month.avg_margin_pct IS 'sensitive: mask for Helper';

GRANT SELECT ON ops.report_overdue_item, ops.report_quotation_outcome, ops.report_outcome_line,
                ops.report_pipeline_enquiry, ops.report_quotation_line_margin, ops.report_margin_month TO ops_app;

-- Supporting indexes for the report reads.
CREATE INDEX IF NOT EXISTS ix_report_rfq_recipient_status_reply ON ops.supplier_rfq_recipient (status, "replyBy");
CREATE INDEX IF NOT EXISTS ix_report_quotation_enquiry_status_sent ON ops.quotation ("enquiryId", status, "sentAt");
CREATE INDEX IF NOT EXISTS ix_report_enquiry_stage_owner ON ops.enquiry (stage, "ownerId");
CREATE INDEX IF NOT EXISTS ix_report_client_invoice_status_due ON ops.client_invoice (status, "dueAt");
CREATE INDEX IF NOT EXISTS ix_report_callback_status_received ON ops.callback_request (status, "receivedAt");
CREATE INDEX IF NOT EXISTS ix_report_assistant_action_waiting ON ops.assistant_action (state, "createdAt") WHERE state = 'proposed';
CREATE INDEX IF NOT EXISTS ix_report_inspection_status_scheduled ON ops.inspection (status, "scheduledAt");
