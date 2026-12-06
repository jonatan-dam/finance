# ADR 0005: No AI inside the running app in v1

- Status: accepted
- Date: 2026-12-06

## Context

AI could categorise transactions or explain tax results. It would also send financial data to a third
party, add a network dependency and make results non-deterministic and hard to test.

## Decision

The running app in v1 contains no AI model and makes no calls to an AI service. Categorisation is done
by rules and by the user in Actual Budget. AI is used only to develop the code, on synthetic data.

## Consequences

- No financial data leaves the production machine except to the bank routes and the user's own Actual
  server.
- Every output is reproducible from inputs and tests.
- Revisit after v1 with a new ADR if a local model is considered.

## Sources

- `docs/research/public-summary.md` §6 threat model (checked 2026-12-05).
