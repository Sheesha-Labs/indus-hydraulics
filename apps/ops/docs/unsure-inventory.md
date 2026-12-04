# Unsure inventory (S36-T02, board 221)

Every place the Assistant can be unsure, and how each holds the contract: **nothing unsure is written into a
record; a person's choice is.** Mechanism only — no client, supplier or person names.

| Kind | Action / path | Where | Confidence from | Two options + "Something else" | Written before the choice? | Choice logged as | Preference signal |
|---|---|---|---|---|---|---|---|
| classification | #1 classify_mail | `server/assistant/actions/classify-mail.ts`, pile `server/mail/resolve-unsure.ts` (board 94) | code checks + model label; Unsure surface `mail_unsure` | yes (best two classes + Not business) | **no** — the message stays unfiled | `assistant_action_event` "Decided by …" via resolveUnsure | `unsure_choice` |
| reply_attribution | #2 / #17 link_mail | `server/assistant/actions/link-mail.ts` (surface `mail_unsure`) | candidate count + score | yes (two RFQs, or keep without RFQ) | **no** — no `mail_link` until chosen | as above | `unsure_choice` |
| line_mapping | #17 capture | `server/quotes/persist.ts`, `server/quotes/engine/capture.ts` | mapping method + score | review card on the captured quote (board 143) | captured line stored in a **needs_review** quote with exception `mapping_unsure`; not offered to Compare until a person confirms | quote review decision | review edit signal |
| part_number | #5 extract_lines → #6 resolve_extracted_line | `server/enquiry/from-batch.ts`, `server/assistant/actions/resolve-extracted-line.ts` | per-field checks (span exact/fuzzy, parser agreement) | yes (two readings + Ask the client) | **no** — Unsure candidates stay on the intake batch; one question card each | the card writes the line as the person's decision | `unsure_choice` |
| price_ambiguity | #17 capture | `server/quotes/persist.ts` exceptions `currency_unclear`, `price_basis_conversion` | parser (decimal convention, unit basis) | review card (board 143) | captured price kept in the needs_review quote, flagged; not priced from until confirmed | quote review decision | review edit signal |
| client_identity | #4 create_enquiry / directory | `server/directory/match-company.ts` (`ambiguous: true` → Unsure) | domain + alias match count | yes (match or New client) | **no** — no domain added, no company created | create-enquiry proposal decision | proposal decision |
| duplicate_enquiry | #4 create_enquiry `detectVariant` | `server/assistant/actions/create-enquiry.ts` (board 92) | line overlap + reference | yes (merge or Keep separate) | **no** — no merge until chosen | proposal decision | proposal decision |
| po_check | #24 PO check | `server/orders/po-check/*` | line match count | decide per line (board 69) | **no** — the order is created only after the decisions | PO check decision | — |
| column_mapping | #5 spreadsheet intake | `server/intake/sheet-map.ts` | header match score | mapping review (intake) | **no** — rows are read only after the mapping is confirmed | intake mapping decision | — |
| extraction_value | generic extracted field | intake candidates | per-field checks | as part_number | **no** | as part_number | `unsure_choice` |

## Gaps

1. The card is rendered by several components (Mail Unsure pile, intake question card, quote review exceptions,
   PO check). S36-T02 adds the shared `UnsureQuestion` card and the board-221 sheet; moving each surface onto it is
   follow-up work.
2. There is no single `resolveUnsure` across kinds: mail kinds resolve in `server/mail/resolve-unsure.ts`, line
   readings through the resolve_extracted_line card, captures through the quote review, PO lines through the PO
   check. Each already writes the person's choice and logs it; a generic resolver is follow-up work.
3. Line mapping and price ambiguity store the Assistant's reading on a captured quote that waits for review
   (`needs_review`). Nothing reaches Compare, pricing or the client until a person confirms, but the reading is a
   stored row; the strict reading of the contract would keep it off the line until chosen.
4. `unsureKind` is recorded on new Unsure actions from S36 on; open rows were backfilled from the action key.
