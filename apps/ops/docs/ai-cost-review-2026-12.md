# AI cost review, December 2026 (S37-T05)

Aggregates only. Production figures read-only from `ops.ai_call` and `ops.ai_budget` on 2026-12-04; per-action
costs from the launch eval run on the synthetic sets (dev key) the same day.

## Production so far

The mail pipeline is not switched on yet, so production has almost no AI traffic:

| Window | Calls | USD |
|---|---|---|
| Last 30 days | 2 (1 classify, 1 extract; Sonnet) | 0.02 |
| Month to date (December) | 2 | 0.02 |
| Budget (`assistant.budget`, awaiting sign-off) | — | 150.00 a month, mode `warn_pause_research` |

So the projection below is built from measured cost per action times Indus's volumes, not from history.

## Measured cost per action (launch eval, 2026-12-04)

| Action (prompt) | Route | Eval calls | Eval USD | USD per action |
|---|---|---|---|---|
| classify_mail (classify-mail@1) | default | 53 | 0.0072 | 0.00014 |
| link_mail (link-mail@1) | default | 4 | 0.0004 | 0.0001 |
| learn_preferences (learn-preferences@1) | Batches in production | 8 | 0.0013 | 0.0002 a group |
| extract_lines (extract_lines@2) | Sonnet | 14 | 0.29 | 0.024 an enquiry |
| qualify_enquiry (qualify_enquiry@1) | Sonnet | 10 | 0.042 | 0.004 |
| identifier check (identifier_check@2) | Sonnet | 120 | 0.18 | 0.0015 a message |
| research (research_sweep@1, research_extract@1) | Opus + web search | 10 | 0.48 | 0.048 a sweep |
| capture_supplier_quote (capture@1) | Sonnet, Opus escalation | 112 | 2.39 | 0.030 a quote |
| recommend_sources (recommend_sources@1) | Opus | 7 | 0.065 | 0.011 an enquiry |
| price_quotation (price_quotation@1) | Sonnet | 7 | 0.019 | 0.003 |
| answer_question (answer_question@2) | Sonnet | 23 | 0.034 | 0.0015 |
| tender_requirements, tender_query, approved_makes | Sonnet / Haiku | 14 | 0.13 | 0.02 a tender |
| report_insights (report_insights@1) | Sonnet | 15 | 0.065 | 0.004 a report |

## Month projection

Volumes: about 300 inbound mails a day across both mailboxes (production, last 30 days); 15 enquiries a working day
(website and mail, Aug–Dec 2026); about 2 supplier quotes, 3 checked supplier messages and one research run of
5 sweeps per researched enquiry (a fifth of enquiries); 22 working days.

| Driver | Monthly volume | USD |
|---|---|---|
| Capture supplier quotes | 660 quotes | 20 |
| Research | 66 runs × 5 sweeps | 16 |
| Extract lines | 330 enquiries | 8 |
| Recommend + price + qualify | 330 enquiries | 6 |
| Identifier checks | 1,000 messages | 1.5 |
| Classify + link | 6,600 mails | 1 |
| Everything else (Ask, tenders, reports, learning) | — | 3 |
| **Total** | | **≈ 55** |

About 37 % of the USD 150 budget. The 80 % notice would mean roughly three times the assumed volume.

## Levers, top three drivers

1. **Capture (36 %).** Most of the cost is the Opus escalation on long or unclear quotes. Lever: raise the escalation
   threshold from "> 15 pages or > 20 % Unsure" only if the capture eval still holds price exact ≥ 99 %; and keep the
   byte-stable system prefix so prompt caching keeps working (cache reads at a fraction of input price).
2. **Research (29 %).** Per-enquiry cap and per-region sub-caps already bound it; lower the default sweeps per run
   from 5 to 3 for enquiries under a value threshold.
3. **Extract (15 %).** Long attachments dominate; extraction already sends only the attachment text, not the email
   thread.

Nightly preference learning already runs on the Batches API (half price); the history import does too.

## Recommendation

Keep the budget at **USD 150 a month, mode `warn_pause_research`**, and confirm it (it is awaiting sign-off); look
again after the first full month with the pipeline on. **KB decides**; the change is a Settings edit, not code.

## Eval run (launch)

All 15 suites pass on the synthetic sets after two fixes in this task (below). The golden sets are not in the
`ops-evals` bucket yet ("run scripts/upload-golden.ts first"), so no golden run was possible.

| Suite | Cases | Prompt | Result | Bar | USD |
|---|---|---|---|---|---|
| classify | 61 | classify-mail@1 | 98.2 % on confident, Unsure 6.6 % | ≥ 97 %, Unsure ≤ 8 % | 0.007 |
| link | 30 | link-mail@1 | precision 100 % | ≥ 99.5 % | 0.0004 |
| learn | 8 | learn-preferences@1 | 8/8, 0 unsafe | pass | 0.001 |
| extract | 12 | extract_lines@2 | F1 1.0, qty exact 100 % | F1 ≥ 0.95, qty 100 % | 0.29 |
| qualify | 10 | qualify_enquiry@1 | pass | pass | 0.042 |
| identifier | 120 | identifier_check@1 → **@2** | @1: recall 99 % (one paraphrase missed intermittently; 1 in 20 on repeat); @2: recall 100 % (120/120), the hard case 40/40, 0 % false positives | recall 100 % | 0.18 + 0.27 |
| research | 10 | research_sweep@1 | known-good in top 5, 0 guessed emails | ≥ 70 %, 0 | 0.48 |
| capture | 80 | capture_supplier_quote@1 | pass | price exact ≥ 99 %, no silent currency | 2.39 |
| recommend | 6 (14 lines) | recommend_sources@1 | deadline flags 92.9 % → **100 %** after flags became code-only | ≥ 95 % | 0.065 × 4 |
| price | 7 | price_quotation@1 | pass | pass | 0.019 |
| answer-question | 23 | answer_question@2 | 23/23 | pass | 0.034 |
| tender-requirements | 6 | tender_requirements@1 | pass | pass | 0.12 |
| tender-query | 5 | tender_query_draft@1 | pass | pass | 0.008 |
| approved-makes | 1 | approved_makes_check@1 | pass | pass | 0.0002 |
| report-insights | 15 | report_insights@1 | pass | pass | 0.065 |

Total eval spend for the launch run, reruns included: about USD 4.6 (dev key).
