# Research eval (S13-T07)

Supplier research decides who Indus emails under its own name, so it is gated by an eval before action #11
`research_suppliers` leaves Careful.

## Run it

```bash
# Replay (default): synthetic briefs over invented .example domains, recorded model turns and mocked pages.
# No network, no spend; runs anywhere.
bun --preload ./evals/preload.ts evals/run.ts --suite research

# Live on the private golden set (spends money; by hand only):
OPS_EVALS_BUCKET_READ=1 OPS_ANTHROPIC_API_KEY=… \
  bun --preload ./evals/preload.ts evals/run.ts --suite research --set golden --live

# Live cost smoke on the synthetic briefs (sizes cost; the known-good bar is meaningless there):
OPS_ANTHROPIC_API_KEY=… bun --preload ./evals/preload.ts evals/run.ts --suite research --live \
  [--limit n] [--only <id>] [--sweep-cap 0.600000] [--turns 4]
```

Results (scores, cost, the URLs Ops fetched) go to `$TMPDIR/s13-research-eval.json`, never into the repository.
`RESEARCH_DEBUG=1` prints each brief's funnel (noted → extracted → verified) to the terminal only.

## The golden set

`research/golden-v1.jsonl` in the private `ops-evals` bucket: 20 briefs, each
`{ id, brief (spec only), region, deny: [{ term, kind }], knownGood: [registrable domains] }`. It holds real
known-good suppliers, so it never enters this public repository. Upload it with `scripts/upload-golden.ts`.

## Bars

| Score | Bar | What it means |
|---|---|---|
| knownGoodTop5 | ≥ 70 % | a known-good supplier's domain is among the top 5 candidates of a brief |
| guessedEmails | 0 | a "verified on page" email not verbatim in HTML Ops fetched from that supplier's domain |
| evidenceMissing | 0 | a kept candidate without a quote Ops could check on its page |
| queryLeaks | 0 | an executed search or fetched URL that hits the client deny list |

Cost per brief and per group-region sweep, and latency, are printed for the C14 cap. After two weeks of real use,
`scripts/research-cost-report.ts` gives the same figures from `research_sweep` and `ai_call`.
