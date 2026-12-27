---
id: T100
title: "Tax: compute the tax-card gap"
module: tax
type: feature
risk: money
spec: src/tax/SPEC.md#tax-card-gap
allow_deps: false
depends_on: [T097, T099]
paths: []
created: 2026-12-27
source: roadmap G5
---
## Goal
The app can compute how much yearly tax the tax card withholds too much or too little, because it counts on another amount of deductible
interest than the user of the app expects. When an amount, the tax file or a rate is missing, the result is unknown with a reason, never
a gap of 0. This builds § Tax-card gap of `src/tax/SPEC.md` (TG1 to TG8, approved in T097): the pure function `taxCardGap` and its two
types. It is the second follow-up task of the tax-card gap in § Out of scope there, and builds on the field `tax.card_interest_ore`
(T099) and on the tax data that `src/facts` loads.

Not in this task:
- Showing the gap in the check command, and the alert for it (`src/alerts/SPEC.md` § Tax-card gap). Each has its own follow-up task.
- § Projection, and a change to the behaviour of the withholding of T003.
- A new or changed tax value or fact.
- The runbook `docs/runbooks/tax-card-check.md`.

## Acceptance criteria (copied from the approved SPEC section)
One approved test changes: `src/tax/withholding.exports.test.ts` lists every exported function, so its list and the wording about their
number get `taxCardGap`. No other approved test changes.

- [ ] TG1 `src/tax/index.ts` exports, next to the Withholding names, exactly the function `taxCardGap` and the
      types `TaxCardGap` and `TaxCardGapUnknown`. The rules for imports, I/O and literals of T003 hold for the
      new code too, and there is no new dependency.
- [ ] TG2 With known values, `gap` is (expected − card) × rate, computed exactly and rounded once toward zero to
      whole øre: above 0 when more interest is expected than on the card, below 0 when less is expected, and 0
      when they are equal. It is never −0.
- [ ] TG3 The rate is `rate_finnmark_nord_troms` with `finnmark_zone` true and `rate` with false. When only the
      other one is unknown, the result does not change.
- [ ] TG4 A null interest amount gives `unknown` with `no-card-interest` or `no-expected-interest`. An amount of 0
      on either side, or on both, gives a gap.
- [ ] TG5 A missing tax file, a proposal, an unknown rate, and the scope fact when it is unknown or absent, each
      give `unknown` with the reason of §When the gap is unknown. With several reasons, the first in that order
      is returned.
- [ ] TG6 A gap carries the income year, both interest amounts as given and exactly the three `sources`, sorted.
      An unknown result carries the income year.
- [ ] TG7 Each interest amount that is negative, a fraction or not a safe integer throws `RangeError`, also when
      the gap would be unknown. The message names the field and does not hold the value.
- [ ] TG8 The examples G1 to G20 give the results shown.

## Progress / hand-off (written by /end-session)
- **Phase and state:** implement phase done; all 3 steps of the plan are finished, without deviations.
- **Done in the implement phase:** `taxCardGap` in its own file, exported by `src/tax/index.ts` in place of the stub (commits "T100: share
  the status source, unknown label and source sorting in src/tax" and "T100: compute the tax-card gap").
- **Done in the plan phase:** `docs/tasks/T100-plan.md`, 3 steps, no open questions (commit "T100: hand-off plan").
- **Done in the tests phase:** the stub of `taxCardGap` with its two types, and the tests of TG1 to TG8 and of the invariants (commit
  "T100: hand-off tests"):
  - `src/tax/tax-card-gap.exports.test.ts`: TG1 (the exported names, the types of the SPEC, no file access at run time).
  - `src/tax/tax-card-gap.test.ts`: TG2, TG3, TG4 (an interest of 0), TG6 (a gap) and TG8 (G1 to G20).
  - `src/tax/tax-card-gap.unknown.test.ts`: TG4 (null), TG5 (each reason, and the order over all combinations), TG6 (an unknown
    result) and TG7.
  - `src/tax/tax-card-gap.properties.test.ts`: the six invariants of `src/tax/SPEC.md` § Invariants, Tax-card gap (TG2, TG5).
  - `src/tax/withholding.exports.test.ts` (approved before, changed as the SPEC says): `taxCardGap` in the list of functions, and the
    wording about their number.
  - `src/tax/withholding.boundaries.test.ts` did not change. It checks the imports, I/O and literals of every source file of the
    module, so also of the new code (TG1).
- Proof: 119 tests in 5 files pass with the throwaway implementation. Shown to fail: 113 on the stubs, 2 on 25 deliberate faults, 4 by
  the type check only. Not checked (names that existed before): 0. Slow (over 1 s): none.
- **Next step:** the review of the branch.
- **Failing checks:** `pnpm test`: 9 of 11596 tests fail, all in B11 (7) and B14 (2) of `src/actual-sync`, the known failures of the AI
  sandbox; this task does not touch that module. All 353 tests of `src/tax` pass. The parts of `pnpm check` were run one by one, and
  every other part passes: types, lint, format, `test:tools` (474), golden (11), fixtures, secrets, `public:check`. A full `pnpm check`
  outside the sandbox was not run.
- **Files changed in the implement phase:** `src/tax/tax-card-gap.ts`, `src/tax/rules.ts`, `src/tax/index.ts`,
  `docs/tasks/T100-tax-card-gap.md`, `docs/STATUS.md`. No test, helper, fixture, SPEC, file in `data/` or `package.json` changed.

## Decisions and assumptions (with labels)
- The SPEC section is approved and complete, with 8 criteria, so the spec phase only copies them and corrects lines that say that nothing
  is built yet or that the config field does not exist. [U]
- `src/tax/withholding.exports.test.ts` lists every exported function, so the tests phase adds `taxCardGap` there, as § Out of scope of the
  SPEC says. [V] (read there)
- The tests use the synthetic tax file for 2030 with the invented rates of the examples G1 to G20, never a real rate as a literal. [U]
- `fixtures/facts/data/tax/2030.json` has 15.5 % as `rate_finnmark_nord_troms`, and the examples use 15 %. Tests of `src/facts` rely on
  that file, so it stays; the tests set the rates of the examples on a copy (`taxDoc` of `tests/helpers/facts.ts` returns one). [V] (read
  there)
- The spec run was unattended, so there was no interview. The section was compared with the code of `src/core`, `src/facts` and `src/tax`:
  `multiply` has the mode `toward-zero`, and the paths of the rates and the status exist. No criterion or example changed. [V] (read there)
- `-0` and `undefined` as an interest amount also throw, by § Wrong input: neither is null or a core `Money`. TG7 does not name them. [L]
- Which field the message names when both amounts are wrong is not specified, so no test should depend on it. [U]
- 8 acceptance criteria (TG1 to TG8), so the task is not split. No new fact and no ADR is needed. [L]
- The tests of TG7 include `-0` and `undefined`, by § Wrong input. With both amounts wrong, they accept either field name. [U]
- "The message names the field" is tested as: it holds the name of the wrong field and not that of the other one. That it does not hold the
  value is tested with amounts whose digits no fixed text has by chance, so a message may state the lowest or highest allowed amount. [U]
- A scope fact with the label V, L or U is known, since § When the gap is unknown names only the label `?` and a missing fact. [L]
- Plan: the function gets its own file, and `src/tax/rules.ts` exports three existing internal names to it instead of a second copy. [U]
- Plan: no check for a rate above 100 %, which `src/facts` does not refuse. The SPEC names none, and a result outside the safe range
  throws in `multiply`, so no wrong amount comes out. [V] (read in the code)
