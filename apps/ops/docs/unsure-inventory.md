# Unsure inventory (S36-T02, board 221)

Every place the Assistant can be unsure, and how each holds the contract: **nothing unsure is written into a
record; a person's choice is.** Mechanism only — no client, supplier or person names.

| Kind | Action / path | Where | Confidence from | Two options + "Something else" | Written before the choice? | Choice logged as | Preference signal |
|---|---|---|---|---|---|---|---|
| classification | #1 classify_mail | `server/assistant/actions/classify-mail.ts`, pile `server/mail/resolve-unsure.ts` (board 94) | code checks + model label; Unsure surface `mail_unsure` | yes (best two classes + Not business) | **no** — the message stays unfiled | `assistant_action_event` "Decided by …" via resolveUnsure | `unsure_choice` |
| reply_attribution | #2 / #17 link_mail | `server/assistant/actions/link-mail.ts` (surface `mail_unsure`) | candidate count + score | yes (two RFQs, or keep without RFQ) | **no** — no `mail_link` until chosen | as above | `unsure_choice` |
| line_mapping | #17 capture | `server/quotes/persist.ts`, `packages/ops-core/src/quotes/map-lines.ts` | mapping method + score | yes (the candidate lines, or Not quoted; a kit: Map as a set or Ask for a split price), board 143 | **no** — the captured line is stored with no enquiry line, no kit lines and kind `exact`; it does not count toward the supplier's quoted lines and is not on Compare until a person picks | quote exception resolution (`resolve-exception.ts`), Decided by | review edit signal |
| part_number | #5 extract_lines → #6 resolve_extracted_line | `server/enquiry/from-batch.ts`, `server/assistant/actions/resolve-extracted-line.ts` | per-field checks (span exact/fuzzy, parser agreement) | yes (two readings + Ask the client) | **no** — Unsure candidates stay on the intake batch; one question card each | the card writes the line as the person's decision | `unsure_choice` |
| price_ambiguity | #17 capture | `server/quotes/engine/build.ts` exceptions `currency_unclear`, `unreadable_value`, `price_basis_conversion` | parser (decimal convention, unit basis) | yes (the readings, or Convert per piece / Treat as per piece; a currency: Ask the supplier or the Owner names it), board 143 | **no** — no unit price is stored (the printed value and the candidate readings stay on the exception); no currency is assumed | quote exception resolution, Decided by (price options are the Owner's) | review edit signal |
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
3. `unsureKind` is recorded on new Unsure actions from S36 on; open rows were backfilled from the action key.
