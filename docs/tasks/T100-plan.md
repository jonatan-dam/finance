# Plan: T100 Tax: compute the tax-card gap

Source: `src/tax/SPEC.md` § Tax-card gap, TG1 to TG8, the invariants under "Tax-card gap" and the examples G1 to G20. Approved tests,
frozen: the four files `src/tax/tax-card-gap.*test.ts`, `src/tax/withholding.exports.test.ts`, `tests/helpers/tax-card-gap.ts` and
`fixtures/tax/tax-card-gap-examples.json`.

State at plan time [V] (local run, 2026-12-27): `src/tax` has 350 tests; 113 fail, all on the stub in `src/tax/index.ts`.
`pnpm typecheck` passes. The two types in `src/tax/types.ts` are complete.

## Steps (at most 7)
1. Share three internal names: `src/tax/rules.ts`. Done when `pnpm typecheck` passes and the `withholding.*` tests are still green.
   - Add `export` to `statusSource`, `UNKNOWN_LABEL` and `sortedUnique`, so that the path of the status, the label `?` and the sorting
     of `sources` are each written once in the module. No other change in this file.
   - `src/tax/index.ts` does not export them: TG1 fixes the public names.
2. `taxCardGap`: new file `src/tax/tax-card-gap.ts`; `src/tax/index.ts` re-exports it in place of the stub, and then holds only
   exports (remove the `eslint-disable` line and the three type imports that only the stub used). Done when
   `pnpm exec vitest run src/tax` is green: 353 tests, because `withholding.boundaries.test.ts` makes three tests per source file.
   - Input first, both amounts, before any `return`: throw `RangeError` when an amount is not null and (`!isMoney(value)` or below 0).
     `isMoney` already refuses a fraction, an unsafe integer, `-0`, `NaN` and `undefined`. Compare with `=== null`, never with a truthy
     check, since 0 is a known amount. Fixed text with the field name only, no value and no `cause`.
   - Then the six reasons in the order of the SPEC, each with an early return: card null; expected null; `taxYear` not ok; status
     `"proposal"`; `known(leaf)` not ok; scope fact absent or with the label `UNKNOWN_LABEL`. One small internal function builds
     `{ kind: "unknown", year, reason }`.
   - The leaf is `ordinary_income.rate_finnmark_nord_troms` when `finnmark_zone` is true, else `ordinary_income.rate`. Its source is
     `data/tax/<year>.json#` followed by `leaf.path`, for the unknown reason and for `sources` alike. Do not read the other leaf.
   - Find the scope fact with `allFacts(data.facts).find(...)`. `getFact` throws for an absent id, and TG5 asks for `unknown` then.
   - The gap: `multiply(subtract(expected, card), rate, "toward-zero")`. One product and one rounding; never the tax on each amount.
     `year` is `income_year`, both amounts are returned as given, and `sources` is `sortedUnique` of the three.
3. Full check: no further files. Done when every part of `pnpm check` passes, except B11 and B14 of `src/actual-sync` in the sandbox.
   - `check` stops at the first failing part. If B11 and B14 stop it at `pnpm test`, run the later parts one by one (`test:tools`,
     `test:golden`, `fixtures:check`, `secrets:scan`, `public:check`) and report each result.
   - Confirm with `git diff` that this phase changed no test file, helper, fixture, SPEC, file in `data/` or `package.json`.

## Files to touch
- `src/tax/rules.ts`: `export` on three existing internal names.
- `src/tax/tax-card-gap.ts`: new, `taxCardGap`.
- `src/tax/index.ts`: an export in place of the stub.
- `docs/tasks/T100-tax-card-gap.md` (Progress) and `docs/STATUS.md` at `/end-session`.

Not touched: `src/tax/types.ts`, `src/tax/SPEC.md`, `src/tax/CLAUDE.md`, `data/`, every other module, and every test file.

## Acceptance criteria
- [ ] TG1 Exactly `taxCardGap` and its two types next to the Withholding names; the rules for imports, I/O and literals; no new
      dependency: met by steps 1 and 2, checked by `src/tax/tax-card-gap.exports.test.ts`, `src/tax/withholding.exports.test.ts`,
      `src/tax/withholding.boundaries.test.ts` and `pnpm typecheck`; no new dependency: `git diff` in step 3.
- [ ] TG2 (expected − card) × rate, exact, rounded once toward zero, never −0: met by step 2, checked by
      `src/tax/tax-card-gap.test.ts` and `src/tax/tax-card-gap.properties.test.ts`.
- [ ] TG3 The zone decides the rate; the other rate has no effect: met by step 2, checked by `src/tax/tax-card-gap.test.ts`.
- [ ] TG4 Null gives its reason; 0 gives a gap: met by step 2, checked by `src/tax/tax-card-gap.unknown.test.ts` (null) and
      `src/tax/tax-card-gap.test.ts` (0).
- [ ] TG5 Each missing or unknown value gives its reason, the first in the order: met by step 2, checked by
      `src/tax/tax-card-gap.unknown.test.ts` and `src/tax/tax-card-gap.properties.test.ts`.
- [ ] TG6 A gap carries the year, both amounts and the three sorted sources; an unknown result carries the year: met by step 2, checked
      by `src/tax/tax-card-gap.test.ts` and `src/tax/tax-card-gap.unknown.test.ts`.
- [ ] TG7 `RangeError` for each wrong amount, also when the gap would be unknown; the field name without the value: met by step 2,
      checked by `src/tax/tax-card-gap.unknown.test.ts`.
- [ ] TG8 The examples G1 to G20: met by step 2, checked by `src/tax/tax-card-gap.test.ts` and `pnpm fixtures:check`.

## Risks
- Unknown shown as 0 would be the worst fault. The result has no default amount: each unknown value has its own early return, and the
  tests run all 64 combinations of the six reasons in both zones.
- A wrong sign would turn "too much" into "too little". The order is expected minus card; G1, G2, G5 and G6 check it.
- Leaving the safe range: the difference of two amounts from 0 to the largest safe integer is always safe, and a rate up to 100 % keeps
  the product within it. `src/facts` does not refuse a rate above 100 % [V] (read in `src/facts/tax-year.ts`). With such a wrong tax
  file and an extreme amount, `multiply` throws its own `RangeError`, so no wrong amount comes out. No extra check here: the SPEC names
  none.
- `evaluateScenario` in `src/planner` has a similar estimate of the tax on interest. It truncates to whole kroner and treats a proposal
  differently, so the code is not shared. `src/tax` may not import `src/planner` either.
- The three exported names in `rules.ts` change no behaviour. The 235 `withholding.*` tests, all green now [V] (local run,
  2026-12-27), check that.
- `pnpm check` can meet sandbox placeholders in the working tree (`.mcp.json`, `.vscode` and others). Never stage them; add files by
  name.

## Open questions
None

## Check commands
- `pnpm exec vitest run src/tax` after steps 1 and 2; after step 1 the tests that call `taxCardGap` still fail.
- `pnpm check:fast` after step 2.
- `pnpm check` before `/end-session`.
