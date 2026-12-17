# Plan: T034 Loans: use schedule input from config in the schedule caller

Spec: `src/loans/SPEC.md#schedule-from-config` (§ Schedule from config, Rate rules, Composition rules,
Invariants T034, examples Z1–Z15 and index FX). Approved tests (tests gate approved 2026-12-17 at
commit 433e071; re-checked against this plan in a second plan session, no change needed):
`src/loans/schedule-from-config.{rate,compose,properties,exports}.test.ts` and the amended
`src/loans/amortisation.exports.test.ts`. They are frozen during implementation.

## Steps (at most 7)

1. **Share the `asOf` date check**: `src/loans/schedule-input.ts`. Export the existing private
   `parseDay` (module-internal; `index.ts` does not re-export it) so `resolveLoanRate` uses the exact
   rule of Mapping rules row 3. No behaviour change. Done when `pnpm test -- src/loans/schedule-input`
   is still green and `index.ts` runtime exports are unchanged.
2. **`resolveLoanRate`**: new `src/loans/schedule-from-config.ts`. In order:
   - `parseDay(asOf) === null` → `{ kind: "invalid-input", field: "asOf" }` (both sources, before
     anything else; N4).
   - `rate.source === "config"` → `ok { source: "config", annualRate: rate.value }`; `facts` not read,
     `rate.value` not inspected (so a cast `{}` reaches core later and throws there; N9).
   - `rate.source === "fact"`: call `factOn(facts, rate.fact_prefix, asOf)` inside a `try` that wraps
     only that call; `catch (e)`: `e instanceof UnknownFactError` → `rate-unavailable`
     `unknown-series`, otherwise rethrow (a `TypeError` for a non-index propagates). `!ok` →
     `rate-unavailable` `no-period`.
   - Covering fact `f`: `const r = asRate(f)`. `!r.ok` → `rate-unavailable` with `reason: r.error.kind`
     (`unknown-value` or `unit-mismatch`) and `factId: f.id`. `asRate` checks the unknown value before
     the unit, which gives the SPEC order 3.3 before 3.4 without a literal `"unknown"` in loans.
     Then `f.unit !== "percent_per_year"` → `unit-mismatch` with `factId` (catches `percent`, which
     `asRate` accepts). Else `ok { source: "fact", annualRate: r.value, factId: f.id, label: f.label }`.
   - Every error carries `prefix: rate.fact_prefix`. A negative value is returned unchanged (rule 4).
   Imports: `factOn`, `asRate`, `UnknownFactError` from `../facts/index.js` (all in the N10 allowed
   lookup list); types `Fact`/`FactIndex` via `import type`; `LoanRate`/`LoanConfig` via
   `import type { … } from "../config/index.js"`. Done when `pnpm test -- src/loans/schedule-from-config.rate`
   passes.
3. **`loanScheduleFromConfig`**: same file. Composition table in order:
   - (1) `!isMoney(balance) || balance < 0` → `invalid-input` `balance` (core `isMoney`).
   - (2) `resolveLoanRate(loan.rate, asOf, facts)`; failure returned unchanged.
   - (3) `scheduleInputFromConfig(loan, balance, rate.annualRate, asOf)`; failure returned unchanged
     (`invalid-input` `annualRate` for a negative fact, `term-ended`). Its `TypeError`s propagate.
   - (4) `input.kind === "term"` → `amortisationSchedule(input.terms, input.conventions)`; `"payment"` →
     `scheduleFromPayment(input.balance, input.annualRate, input.payment, input.feePerPayment,
     input.conventions)`; failure returned unchanged.
   Success: `ok { rate, input, rows }`. No try/catch here: thrown errors propagate (N9). No clock, no
   `Date`, no decimal literal, no `parsePercent`/`parseRate` (A16). Done when
   `pnpm test -- src/loans/schedule-from-config.compose` passes.
4. **Wire the public API**: `src/loans/index.ts`. Remove the two stubs and the type-only imports they
   needed; add `export { loanScheduleFromConfig, resolveLoanRate } from "./schedule-from-config.js";`
   and update the header comment (no more stubs). Types already re-exported from `./types.js`. Done
   when `pnpm test -- src/loans/amortisation.exports` and `src/loans/schedule-from-config.exports`
   pass and `pnpm typecheck` is clean.
5. **Whole module and invariants**: run `pnpm test -- src/loans` (property tests N11 included) and fix
   only the implementation until all pass; no test edits. Done when every loans test is green.
6. **Full check and docs**: `pnpm check`; tick N1–N11 in the task file and note in Progress that the
   SPEC status line for the T034 section still says draft (the owner updates it; the implementer does
   not edit SPEC). Done when `pnpm check` passes.

## Files to touch
- `src/loans/schedule-input.ts`: export `parseDay` (internal use only).
- `src/loans/schedule-from-config.ts` (new): `resolveLoanRate`, `loanScheduleFromConfig`.
- `src/loans/index.ts`: drop stubs, re-export the two functions.
- `docs/tasks/T034-loans-schedule-from-config.md` (Progress), `docs/STATUS.md`.
- Not touched: any test file, `tests/helpers/*`, `fixtures/loans/facts-fx.json`, `src/loans/types.ts`
  (types already match the SPEC), `src/facts`, `src/config`, SPEC.

## Acceptance criteria
- [ ] N1 Config rate (also with an empty index; same via `loanScheduleFromConfig`): step 2, 3;
      `schedule-from-config.rate.test.ts`, `schedule-from-config.compose.test.ts`.
- [ ] N2 Fact rate on `asOf`, period edges, undated note ignored: step 2; `schedule-from-config.rate.test.ts`.
- [ ] N3 Rate errors `no-period`, `unknown-series` (no throw), `unit-mismatch`, `unknown-value`
      (incl. `example.open_flat`), `prefix`/`factId`: step 2; `schedule-from-config.rate.test.ts`.
- [ ] N4 `asOf` checked first for both sources: step 1, 2; `schedule-from-config.rate.test.ts`.
- [ ] N5 Order (Z11, Z5, Z10): step 3; `schedule-from-config.compose.test.ts`.
- [ ] N6 Success composition and stated rows (Z1, Z2, Z3, Z12, Z15): step 3;
      `schedule-from-config.compose.test.ts`.
- [ ] N7 Pass-through `term-ended`, `invalid-terms`, `payment-too-low`: step 3;
      `schedule-from-config.compose.test.ts`.
- [ ] N8 One rate per schedule (Z15): step 2, 3 (rate resolved once on `asOf`);
      `schedule-from-config.compose.test.ts`.
- [ ] N9 `TypeError`s propagate; no `UnknownFactError` with FX: step 2 (narrow catch), 3 (no catch);
      `schedule-from-config.compose.test.ts`, `schedule-from-config.rate.test.ts`.
- [ ] N10 Exports and allowed imports, A16 rules for new code: step 2, 4;
      `amortisation.exports.test.ts`, `schedule-from-config.exports.test.ts`, `pnpm typecheck`.
- [ ] N11 Property tests over generated facts and loans: steps 2–5;
      `schedule-from-config.properties.test.ts`.

## Risks
- **Approved tests are frozen**: the tests gate is approved (433e071). If a test looks wrong during
  implementation, stop with a `TEST-DISPUTE:` line; never edit it. The allowed-imports test only
  accepts runtime facts imports from its lookup list and whole-statement `import type { … }` from
  config [V: `src/loans/amortisation.exports.test.ts`]; step 2's imports fit that.
- **Catching `UnknownFactError` too widely** could hide a programming error: the `try` wraps only the
  `factOn` call and rethrows anything that is not `instanceof UnknownFactError` [V: `src/facts/lookup.ts`
  `factOn` throws it only when the series is empty; the `TypeError` for a non-index is rethrown].
  Alternative considered and rejected: re-implementing the series filter with `allFacts` (duplicates
  facts' rule, may drift).
- **Order of unknown-value and unit-mismatch**: relies on `asRate` checking the unknown value before
  the unit [V: `src/facts/lookup.ts` `read`]. The explicit `percent_per_year` check after it covers
  `percent`, which `asRate` accepts [V: `RATE_UNITS`]. Should facts ever change that order, N3 tests
  catch it.
- **A16 text rules on the new file**: no `Date` word in code (identifiers like `IsoDate` are fine, but
  do not import `asDate`), no decimal literal, no `parsePercent`. The unit string `"percent_per_year"`
  is a unit name, not a rate value [L: not matched by the A16 patterns].
- **Exporting `parseDay`** widens `schedule-input.ts`'s internal surface only; `index.ts` does not
  re-export it, so the N10 runtime-export test is unaffected [V: the test reads `index.ts` exports].
- **Money**: no arithmetic on money in the new code; amounts pass through to T012/T033 functions,
  which hold the øre invariants. No rate literal: rates come from `rate.value` or `asRate(fact)`.
- No new dependency (`allow_deps: false`); none needed. No ADR: the module's allowed imports do not
  change (`src/loans/CLAUDE.md` already allows `src/facts/index.ts`).

## Check commands
- `pnpm check:fast` after each step; `pnpm test -- src/loans` after step 4; `pnpm check` before
  /end-session.
