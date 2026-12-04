# AI data use: retention, zero data retention and the board 217 statement (S37-T05)

Decision memo for KB. Facts read on **2026-12-04** from Anthropic's public pages; re-read them before relying on
this after a terms change. No secrets, hosts or counterparty names.

Sources:

- [A] API and data retention: https://platform.claude.com/docs/en/manage-claude/api-and-data-retention
  (reached from https://platform.claude.com/docs/en/build-with-claude/zero-data-retention)
- [B] How long do you store my organization's data: https://privacy.claude.com/en/articles/7996866 (page dated 1 Jul 2026)
- [C] Zero data retention, what it applies to: https://privacy.claude.com/en/articles/8956058 (page dated 15 Oct 2026)
- [D] Commercial Terms: https://www.anthropic.com/legal/commercial-terms (effective 17 Jun 2025)

## Facts

| Topic | What the pages say | Source |
|---|---|---|
| Training | Anthropic may not train models on customer content from the API; retained data is never used for training without express permission. | D §B, A |
| Default retention | API inputs and outputs are deleted on the backend within 30 days. Files API objects stay until deleted or expired. | B |
| Abuse monitoring | Content flagged by automated trust and safety systems: inputs and outputs up to 2 years, classifier scores up to 7 years. Applies under ZDR too. | B, A, C |
| What ZDR is | Prompts and responses are not stored at rest after the response returns (Legacy ZDR); arranged per organization through Anthropic sales, subject to approval; shown in Console › Settings › Privacy Controls. | A, C |
| Covered by ZDR | Messages API, prompt caching (KV cache only for the cache TTL), structured outputs (the JSON schema cached up to 24 h). | A |
| Not covered | Message Batches API (29-day retention), Files API, code execution and programmatic tool calls, MCP connector, Agent Skills, message threads, Managed Agents. | A |
| Web search / fetch | ZDR-eligible, but `web_search_20260209` and `web_fetch_20260209` are not by default (dynamic filtering runs code); `"allowed_callers": ["direct"]` turns that off. Publishers may log fetches. | A |
| Covered Models | The Fable and Mythos models require 30-day retention and are refused under Legacy ZDR. Ops does not use them (Haiku, Sonnet and Opus only). | A |
| Where | API contracts with Anthropic, PBC outside the EEA/UK; processing under the DPA incorporated by reference. No region or sub-processor list on these pages; data residency (`inference_geo`) exists as a feature. | D, A |

## What Ops sends, and through which feature

| Ops use | Feature | ZDR today |
|---|---|---|
| Reading mail, extraction, capture, drafting, identifier check, Ask | Messages API + structured outputs + prompt caching | eligible |
| Supplier research | Messages API with `web_search_20260209` and `web_fetch_20260209` | not by default (needs `allowed_callers: ["direct"]`) |
| History import, nightly preference learning | Message Batches API | **not eligible** |

## Options

1. **Stay on standard commercial terms (recommended for launch).** No training on Indus data; deletion within 30
   days; flagged content up to 2 years. Nothing to change in code. Ops already keeps client identities out of
   supplier research and sends research only part descriptions.
2. **Request ZDR.** Ask Anthropic sales for Legacy ZDR on the Ops organization; then: move the nightly learning job
   from Batches to capped synchronous Haiku calls (about 2× its token cost), run any future history import
   synchronously in the bulk lane, and set `allowed_callers: ["direct"]` on the research tools (loses dynamic
   filtering: more tokens per sweep). Board 217 then says inputs are not stored.

Recommendation: option 1 now; revisit if a client contract asks for zero retention (the changes are a sprint task,
not a redesign). **KB decides**; record the decision in Settings as `ai.zero_data_retention` (confirmed).

## Board 217 statement (proposed text, for KB)

The live row (`privacy.ai_statement`, awaiting) says Anthropic keeps inputs "only for a limited period for abuse
monitoring". Proposed replacement, matching the pages above:

> To read emails and documents, Indus Operations sends their text to Anthropic's API. Under Anthropic's commercial
> terms, Anthropic does not train its models on this data. Anthropic deletes API inputs and outputs within 30 days;
> content its safety systems flag may be kept for up to two years. Supplier research sends part descriptions, never
> client names, to Anthropic's web search and fetch, and the websites it reads may log those visits. Indus data is
> stored in Supabase (Mumbai, ap-south-1) and the app runs on Vercel (Mumbai, bom1).

Sources for the statement row: [B], [D], [A]; checked 2026-12-04. The Owner saves it in Settings › Data and privacy
(confirmed); that closes open item 3. If ZDR is adopted, replace the retention sentence with "Under a zero data
retention agreement, Anthropic does not store inputs or outputs after replying; content its safety systems flag may
be kept for up to two years."
