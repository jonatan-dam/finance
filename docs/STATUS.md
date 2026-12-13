# Project status

Labels: [V] primary source, [L] likely, [U] unverified, [?] unknown.

## Phase
Setup done (public gate G4, A20 PASS 2026-12-07; see `docs/tooling.md`, `docs/ai-workflow.md`). `main` takes changes by PR only.

## Current task
T021 Enable Banking adapter: tests written (A1–A28, X1–X30; 243 fail on stubs), **awaiting the tests gate**.
T020 config server URL and key-name rules (tests and implementation): merged.
T019 ingest dedup, T018 loans SPEC sync, T017 loans amortisation, T016 status lines (ADRs 0007, 0008, 0010, 0011 accepted): merged.
Merged: T001–T007, T012 (T004–T007, T012 as specs only), T008–T011, T013–T020, runner/CI and facts PRs. ADR 0009 proposed.
Runner state (`pnpm task status`) is the source of truth for phases.

## Next 3 tasks

1. T019 follow-ups: status-sync chore (ADR 0009 to `accepted`, T019 task status lines); SPEC decisions on
   a reused pending key and the amountDiff range, then tests. T020 follow-ups: `safeKey` tests in facts, raw-string checks for `redirect_url`.
2. T021: Enable Banking adapter plan and implementation, after its tests gate.
3. Planner and planner-web tasks: they name core's `rateToPercentString` [U]; planner-web can use T015's store ports (in-memory fakes first).

Loans follow-ups (`pnpm task new`): rate changes within a schedule; extra payments and payment
holidays; row dates and day-count interest (after core dates); `loans[]` config mapping and options.
Store follow-ups: FIFO at the baseline path blocks the open (SPEC change); SQLite may clamp a very
large `busyTimeoutMs`; planner-web SPEC still says store waits for its Encryption section [L].
Open item: `src/facts/SPEC.md`, `src/facts/due.ts` name the removed script (facts:due) [L].

## Waiting on the owner

- T020: SPEC.md status line for config still says draft (lines 6-7).
- T019: ADR 0009 still `proposed`; SPEC.md status line for ingest still says draft (status-sync chore).
- `docs/tasks/T017-loan-amortisation.md` line 23 still calls the amendment a draft; update it?
- T014: one test helper line changed despite PL preamble (D14).
- Turn-budget hook: confirm the nudge appears in a headless session near `--max-turns` [U].
- T003: `pnpm task facts tax.withholding.amount_above_pay_rule` [L].
- T004: facts `enable_banking.pending_date_range`, `sb1.personal_client.pending_transactions` [?].
- T021: tests gate; 3 SPEC-QUESTION lines in the task file; delete the stray untracked `.vitest/`
  first: it fails public:check, and it makes the runner restart the tests phase again and again
  (its working-tree-clean postcondition). Fact `enable_banking.access_limit_unit` is still [?] (ingest schedule only).
- Dependabot alert #1 (`minimatch`, fix merged in PR #4): confirm it closed (`docs/tooling.md`).

## Assumptions to watch
- 2027 tax values in `data/tax/2027.json` are a proposal [V] with budget-deal changes [L]; the vote is
  reported for 2026-12-14 [U].
- Trekktabell 2027 was published on 2026-12-07 [V] (fact `tax.trekktabell.2027_available`); further
  rate updates after the budget vote are possible.
- Reuse terms of Skatteetaten's text withholding tables are unknown [?]; never committed.
- `@actual-app/api` amounts are integers, value times 100 [V] (fact
  `actual.api.amount_integer_minor_unit`, 2026-12-09); plain numbers, not bigint [L].

## Upcoming fact triggers

| Date | Trigger | Facts |
|---|---|---|
| 2026-12-15 | 2027 rates after the budget vote | `tax.2027.vote_date`, `data/tax/2027.json` |
| Weekly in December (next 2026-12-16) | Trekktabell 2027 rate updates | `tax.trekktabell.2027_available` |
| Mid-December | 2027 tax card published | `tax.card.2027.delivery` |
| 2027-01-05 | Next Actual Budget release check | `actual.release.latest` |
| 2027-01-15 | Student-loan floating rate re-check | `lanekassen.floating_rate.*` |

Last updated: 2026-12-13
