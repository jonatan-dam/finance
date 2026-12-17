---
id: T034
title: "Loans: use schedule input from config in the schedule caller"
module: loans
type: feature
risk: money
spec: src/loans/SPEC.md#schedule-from-config
allow_deps: false
paths: []
created: 2026-12-17
---
## Goal

Add a pure function in `src/loans` that turns one configured loan into its schedule: it resolves the
loan's yearly rate, calls `scheduleInputFromConfig` (T033), and then calls `amortisationSchedule` or
`scheduleFromPayment` according to the returned `kind`. The rate comes from `loans[].rate.value`, or
from `data/facts.json` by fact id for `loans[].rate.fact_prefix`. The caller passes the current
balance and its "as of" date; errors from the mapping, the rate lookup and the schedule functions are
returned as results. The spec phase writes the new section in `src/loans/SPEC.md` and moves "wiring
the mapping into a caller" and "resolving the rate" out of the T033 out-of-scope list.

## Acceptance criteria (copied from the approved SPEC section)

From `src/loans/SPEC.md` § Acceptance criteria, Schedule from config (T034); examples Z1–Z15 and index
FX are in § Synthetic examples.

- [ ] N1 Config rate: `resolveLoanRate` with `rate.source: "config"` gives `{ source: "config",
      annualRate: rate.value }`, also with an index that has no facts (Z12). `loanScheduleFromConfig`
      gives the same result for index FX and for an index with no facts.
- [ ] N2 Fact rate on `asOf`: Z1, Z2 and Z3 give the stated `annualRate`, `factId` and `label` (`V` for
      p1, `L` for p2, copied as stored). The first and last day of a period select that period (Z1 with
      `asOf` 2030-01-01, Z2, Z3). The undated fact `example.loan_rate.note` never changes the result.
- [ ] N3 Rate errors: Z4 and Z5 give `no-period`; Z7 gives `unknown-series` for both prefixes, as a
      result, without any exception; Z8 gives `unit-mismatch`; Z9 gives `unknown-value`. Each error has
      `prefix` equal to `rate.fact_prefix`; the last two also have the stated `factId`. A covering fact
      that is both `"unknown"` and of unit `percent` gives `unknown-value` (`example.open_flat`).
- [ ] N4 `resolveLoanRate` checks `asOf` first: each invalid `asOf` string of M10 gives `invalid-input`
      `asOf` for a config rate and for a fact rate, also with the prefix `example.missing`.
- [ ] N5 Order in `loanScheduleFromConfig`: Z11 (an invalid `balance` or `asOf` is reported before
      `unknown-series`; with both invalid the field is `balance`); Z5 (`no-period` before
      `term-ended`); Z10 (a negative fact rate resolves, then gives `invalid-input` `annualRate`).
- [ ] N6 Success: for Z1, Z2, Z3, Z12 and Z15, `input` deep-equals `scheduleInputFromConfig(loan,
      balance, rate.annualRate, asOf)` and `rows` deep-equals the result of the schedule function that
      `input.kind` names, called with `input`'s fields. Z1 and Z12 also give the stated rows.
- [ ] N7 Pass-through: Z6 gives `term-ended`, Z14 gives `invalid-terms` `termMonths` and Z13 gives
      `payment-too-low`, each equal to the error that the called function returns.
- [ ] N8 One rate per schedule: Z15 uses p1's 4 % on every row, also on rows after p2 starts.
- [ ] N9 Thrown errors propagate: a serial loan without `term_months` (cast) throws `TypeError`, and a
      config `rate.value` of `{}` cast to `Rate` throws `TypeError`, from `loanScheduleFromConfig`. No
      call with index FX throws `UnknownFactError` (N3, N4, N5).
- [ ] N10 `src/loans/index.ts` exports `resolveLoanRate`, `loanScheduleFromConfig` and the types
      `ResolvedRate`, `LoanRateError`, `LoanSchedule` and `LoanScheduleError` besides the names of A16
      and M13, and nothing else. The module imports only `src/core/index.ts`, `src/facts/index.ts`
      (at runtime: lookup functions only, no file read) and, as types only, `src/config/index.ts`. The
      rest of A16 (no `Date`, no `Math.random`, no floating point on money, no rate literal) holds for
      the new code. The tests phase changes the two approved A16/M13 tests (runtime exports, allowed
      imports) to match, and no other approved loans test.
- [ ] N11 Property tests (fast-check) check every T034 invariant of the SPEC over generated facts and loans:
      a series of 1–5 adjacent periods in 2000–2060 (the last one open or closed), rates 0–30 % in steps
      of 0.01 %, `asOf` in 2000–2060, both rate sources, and the loans and balances of M14.

## Progress / hand-off (written by /end-session)
- **Phase and state:** tests phase done; awaiting the tests gate.
- **Done:** interface stubs (`resolveLoanRate`, `loanScheduleFromConfig` throw "not implemented" in
  `src/loans/index.ts`; types `ResolvedRate`, `LoanRateError`, `LoanSchedule`, `LoanScheduleError` in
  `src/loans/types.ts`), index FX fixture, shared helper, four test files, and the two approved A16/M13
  tests amended as N10 requires. Commit "T034: hand-off tests".
  - `src/loans/schedule-from-config.rate.test.ts`: N1 (resolveLoanRate part), N2, N3, N4 and the
    resolveLoanRate half of N9 (no throw with FX). Fails: "not implemented".
  - `src/loans/schedule-from-config.compose.test.ts`: N1 (loanScheduleFromConfig part), N5 (Z4, Z5,
    Z7–Z11, every M10 asOf), N6 (Z1, Z2, Z3, Z12, Z15 plus stated rows), N7 (Z6, Z13, Z14), N8 (Z15), N9.
    Fails: "not implemented" (the two TypeError tests and the UnknownFactError test fail because the
    stub throws a plain Error).
  - `src/loans/schedule-from-config.properties.test.ts`: N11, every T034 invariant over generated
    series (1–5 adjacent periods, 2000–2060, last open or closed, one unit per series, unknown values,
    distractor facts), both rate sources, the M14 loans and balances, and now and then an invalid
    balance or asOf. Fails: "not implemented" (fast-check counterexample on the first run).
  - `src/loans/schedule-from-config.exports.test.ts`: N10 types and signatures. These are type-checker
    checks, so they pass against the stubs (as the M13 type test did).
  - `src/loans/amortisation.exports.test.ts` (amended per N10): runtime exports now include the two
    functions; allowed imports now include `../facts/index.js`, and at run time only its lookup
    functions (`allFacts`, `as*`, `factOn`, `getFact`, `UnknownFactError`). Passes against the stubs.
  - Before committing, the example and property tests were run once against a throwaway reference
    oracle, mocked in from a scratch file that was then deleted; all 91 passed.
- **Next step:** the owner runs `pnpm task approve T034 tests` (or rejects it with a reason); then the
  implement phase moves the two stubs out of `index.ts` into a module file and re-exports them.
- **Failing checks:** `pnpm test src/loans`: 91 new tests fail on "not implemented" (expected).
  `pnpm typecheck` and `pnpm fixtures:check` pass.
- **Files changed:** `src/loans/index.ts`, `src/loans/types.ts`, `src/loans/amortisation.exports.test.ts`,
  `src/loans/schedule-from-config.rate.test.ts`, `src/loans/schedule-from-config.compose.test.ts`,
  `src/loans/schedule-from-config.properties.test.ts`, `src/loans/schedule-from-config.exports.test.ts`,
  `tests/helpers/schedule-from-config.ts`, `fixtures/loans/facts-fx.json`,
  `docs/tasks/T034-loans-schedule-from-config.md`, `docs/STATUS.md`.
- No open `TEST-DISPUTE:`, `SPEC-QUESTION:` or `SCOPE:` lines.

## Decisions and assumptions (with labels)
- The caller is a new function in `src/loans`, not planner-web or the store [U: decision, task
  interview 2026-12-17].
- The balance and its date are arguments; reading a manual balance from the store stays out of scope
  [U: decision, task interview 2026-12-17].
- The task resolves both rate forms, `rate.value` and `rate.fact_prefix` [U: decision, task interview
  2026-12-17].
- Risk is `money`: the function carries amounts and rates into the schedule [U].
- Settled in the spec phase (spec interview 2026-12-17):
  - `rate.fact_prefix` is a dated series prefix, resolved as facts `factOn` does: the fact
    `<prefix>.<segment>` whose period covers a date. No suffix scheme is needed [V: `src/facts/SPEC.md`
    § Lookup, `factOn`].
  - The date is `asOf`, the balance date; one rate is used for the whole schedule [U: decision].
  - The caller passes a loaded `FactIndex`; loans imports the lookup functions of `src/facts/index.ts`
    at runtime and reads no file. `src/loans/CLAUDE.md` already allows that import; A16/M13 (allowed
    imports, runtime exports) are amended by N10 in the tests phase [U: decision]. No ADR: the module's
    allowed imports do not change.
  - A prefix that names no series is a result (`rate-unavailable` `unknown-series`), not a throw
    [U: decision].
  - Success returns rows, the `ScheduleInput` and the rate's source (config, or fact id and label);
    a fact labelled L or U is used and its label passed through [U: decision].
  - Only unit `percent_per_year` counts as a yearly loan rate; `percent` gives `unit-mismatch`
    [U: decision].
  - The error union is flat: `invalid-input`, `rate-unavailable` (with a `reason`), `term-ended`,
    `invalid-terms`, `payment-too-low`. Balance and `asOf` are checked before the rate lookup; a
    missing rate comes before `term-ended` [U: decision].
  - A negative fact rate is possible (core `parsePercent` accepts negatives) and is rejected by the
    mapping as `invalid-input` `annualRate` [V: `src/core/SPEC.md` parsing rules].
  - No stale-fact check: loans reads no clock; `pnpm facts:due` covers due facts [U: decision].
  - No new public fact is needed; the examples use a synthetic facts index.
- Out of scope: planner-web or planner using the function, loading the facts index, store reads, rate
  changes within a schedule, reference rate plus margin, extra payments and payment holidays, row
  dates [U].
- Tests phase: the property series uses one unit per series, because facts rejects mixed units in
  one dated series; a `percent` series stands in for Z8's unit-mismatch case [V: `src/facts` schema rule].
- Tests phase: "lookup functions only" (N10) is read as the facts SPEC § Lookup exports: `allFacts`,
  the `as*` accessors, `factOn`, `getFact`, `UnknownFactError` [U: decision].
