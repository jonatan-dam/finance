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
- **Phase and state:** plan written (`docs/tasks/T034-plan.md`); ready for the plan gate. Tests gate
  approved (433e071). A second plan session re-checked the plan against the approved tests, SPEC
  § Schedule from config and `src/facts/lookup.ts`: no step changed, only the stale "awaiting tests
  gate" notes were updated. A third plan session (2026-12-17) spot-checked the plan's facts again
  (`parseDay` still private in `schedule-input.ts`; `factOn` throws `UnknownFactError` only for an
  empty series; `read` checks the unknown value before the unit; `RATE_UNITS` includes `percent`;
  `index.ts` still holds the two stubs; A16 patterns unchanged): the plan stands unchanged.
  A fourth plan session (2026-12-17) found no code commits since the third, and the plan stood.
  A fifth plan session (2026-12-17) found that 7d458f8 had changed the nested sub-steps of step 3
  into bullets, so the runner now counts 6 steps. The runner shows `plan:ok`, and no code changed
  since 433e071 (`git diff --stat 433e071 HEAD`: docs only). The plan stands unchanged. The next phase
  is implement; no further plan session is needed.
- **Done:** plan phase, 6 steps: export the internal `parseDay` from `schedule-input.ts`; new
  `src/loans/schedule-from-config.ts` with `resolveLoanRate` (narrow catch of `UnknownFactError`
  around `factOn` only; `asRate` then a `percent_per_year` unit check) and `loanScheduleFromConfig`
  (composition table, no catch); re-export from `index.ts` and drop the stubs; run loans tests and
  `pnpm check`. Commits "T034: hand-off plan" and (re-checks) "T034: hand-off plan"; the third
  session changed only this Progress section.
- **Next step:** the implement phase follows the plan (the plan gate shows `plan:ok`).
- **Failing checks:** `pnpm test src/loans`: the 91 new tests still fail on "not implemented"
  (expected until implementation).
- **Files changed:** `docs/tasks/T034-plan.md`, `docs/tasks/T034-loans-schedule-from-config.md`,
  `docs/STATUS.md`.
- No open `TEST-DISPUTE:`, `SPEC-QUESTION:` or `SCOPE:` lines. Open question for the plan gate: none.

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
- Plan phase: `resolveLoanRate` reuses the mapping's internal `parseDay` for the `asOf` rule (one rule,
  not two copies) [U: decision]. `unknown-series` comes from catching `UnknownFactError` around the
  `factOn` call only; other errors are rethrown [V: `src/facts/lookup.ts`]. The unknown-value before
  unit-mismatch order comes from `asRate`, plus an explicit `percent_per_year` check for `percent`
  [V: `src/facts/lookup.ts` `read`, `RATE_UNITS`].
