# Project status

Labels: [V] primary source, [L] likely, [U] unverified, [?] unknown.

## Phase

Setup done: guards, skeleton, toolchain, Claude Code layer, task runner (`pnpm task`), CI,
acceptance tests (evidence in `docs/tooling.md`), the settings lock (approved), and the workflow
write-up (`docs/ai-workflow.md`), and the public gate (G4): full-history scan (A19), then the
repository made public with its security settings and the `main` ruleset, read back by the owner
(A20 PASS, 2026-12-07). `main` now takes changes by pull request only. No application code yet.

## Current task

T001 core Money: spec phase done, awaiting the spec gate. Money is a branded safe-integer `number`
of øre, `bigint` inside rate arithmetic (ADR 0002 accepted, pending the gate).

## Next 3 tasks

1. T001 core: tests phase after spec approval.
2. T002 config: instance-config schema, `config/example.json`, facts loaders with zod.
3. T003 tax: 2026 withholding with golden tests from Skatteetaten's text-format tables.

## Waiting on the owner

- Gate approvals for each task phase: spec, tests, plan, merge.
- T001 spec gate: `pnpm task approve T001 spec` or `pnpm task reject T001 spec "<reason>"`.
- `pnpm task facts` for the pending fact `actual.api.amount_integer_minor_unit` (now due).
- Runner change (protected paths, owner only): role sessions have no web tools, so a forked
  `/reverify-facts` there cannot fetch; let `pnpm task facts` take fact ids, and make new
  placeholders due on creation.
- Dependabot alert #1 (`minimatch`): the owner approved the lockfile-only update to 11.0.10 on
  2026-12-07, after its 7-day release age; this pull request applies it. Owner: confirm the alert
  closes after the merge. Details in `docs/tooling.md`.
- CI on `main` is green (2026-12-07), after the Dependabot sign-off fix (`d275cda`) and the
  no-reply author fix (PR #3). Owner: close Dependabot PR #1 if it is still open.

## Assumptions to watch

- 2027 tax values in `data/tax/2027.json` are a proposal [V] with budget-deal changes [L]; the vote is
  reported for 2026-12-14 [U].
- Trekktabell 2027 is not yet published [V].
- Reuse terms of Skatteetaten's text-format withholding tables are unknown [?]; they are fetched, never
  committed.
- `@actual-app/api` takes amounts as integer minor units [L]; fact
  `actual.api.amount_integer_minor_unit` is [?] until re-checked with web access.

## Upcoming fact triggers

| Date | Trigger | Facts |
|---|---|---|
| 2026-12-15 | 2027 rates after the budget vote | `tax.2027.vote_date`, `data/tax/2027.json` |
| Weekly in December | Trekktabell 2027 published | `tax.trekktabell.2027_available` |
| Mid-December | 2027 tax card published | `tax.card.2027.delivery` |
| 2027-01-05 | Next Actual Budget release check | `actual.release.latest` |
| 2027-01-15 | Student-loan floating rate re-check | `lanekassen.floating_rate.*` |

Run `pnpm facts:due` (once T002 lands) for the authoritative list.

## Last updated

2026-12-07
