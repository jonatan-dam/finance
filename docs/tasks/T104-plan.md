# Plan: T104 Alerts: the alert for the tax-card gap

Source: `src/alerts/SPEC.md` § Tax-card gap, TA1 to TA4, the invariants under "Tax-card gap" and the examples T1 to T10. Approved tests,
frozen: `src/alerts/alert-conditions.exports.test.ts`, `src/alerts/tax-card-alerts.test.ts`,
`src/alerts/tax-card-alerts.properties.test.ts`, `tests/helpers/tax-card-alerts.ts` and `fixtures/alerts/tax-card-alert-examples.json`.

State at plan time [V] (local run, 2026-12-27): `src/alerts` has 165 tests; 47 fail, all on the stub in `src/alerts/index.ts`, and 118
pass and must stay green. `pnpm typecheck` passes.

## Steps (at most 7)
1. Key and texts: `src/alerts/wording.ts`. Done when `pnpm typecheck` passes; the tests of step 2 check the content.
   - Two exported functions, `tooMuchWithheld` and `tooLittleWithheld`. Each takes the year and the two interest amounts and gives an
     `Alert`.
   - One internal function makes the key `tax-card-gap:<year>:<interest of the card>:<expected interest>` for both, so that its form is
     written once. Use `String(n)` for each number, as elsewhere in the file: plain digits, no grouping, no kroner.
   - Take the three numbers as one object with the names `year`, `cardInterest` and `expectedInterest`, not as three arguments: two
     amounts of the same type are easy to swap. `import type { Money }` from `../core/index.js`.
   - Copy the two texts exactly from the SPEC. Add § Tax-card gap and T104 to the comment at the top of the file.
2. `taxCardAlerts`: new file `src/alerts/tax-card.ts`; `src/alerts/index.ts` re-exports it in place of the stub. Done when
   `pnpm exec vitest run src/alerts` is green (165 tests).
   - First check the threshold, before looking at the kind of result: `RangeError` when `!isMoney(threshold) || isNegative(threshold)`.
     The message is a fixed text that holds the word `threshold`, without the value and without a `cause`.
   - Then `unknown` gives no alert.
   - Then `greaterThan(gap, threshold)` gives "too much withheld", and `lessThan(gap, negate(threshold))` gives "too little withheld".
     Both comparisons are strict; anything else gives no alert. Use these functions of `src/core`, no arithmetic of its own.
   - `over` is always an empty list. Return new objects at every call.
   - Values only from `../core/index.js`; `import type` from `../tax/index.js`.
   - `index.ts` then holds only exports: remove the stub, the `eslint-disable` line and the three type imports that only the stub used.
     Keep the comment at the top.
3. Full check: no further files. Done when every part of `pnpm check` passes, except B11 and B14 of `src/actual-sync` in the sandbox.
   - `check` stops at the first failing part. If B11 and B14 stop it at `pnpm test`, run the later parts one by one (`test:tools`,
     `test:golden`, `fixtures:check`, `secrets:scan`, `public:check`) and report each result.
   - Confirm with `git diff` that this phase changed no test file, helper, fixture, SPEC or `package.json`.

## Files to touch
- `src/alerts/wording.ts`: the key and the two texts of the tax-card gap.
- `src/alerts/tax-card.ts`: new, `taxCardAlerts` with the check of its threshold.
- `src/alerts/index.ts`: an export in place of the stub.
- `docs/tasks/T104-alerts-tax-card-gap.md` (Progress) and `docs/STATUS.md` at `/end-session`.

Not touched: `src/alerts/types.ts`, `consents.ts`, `balances.ts`, `plan.ts`, `SPEC.md` and `CLAUDE.md` of the module, every other module,
and every test file.

## Acceptance criteria
- [ ] TA1 `taxCardAlerts` is exported next to the names of AL1; the files import only from `src/core/index.ts` and types from
      `src/tax/index.ts` besides what AL1 allows: met by steps 1 and 2, checked by `src/alerts/alert-conditions.exports.test.ts` and
      `pnpm typecheck`.
- [ ] TA2 One alert above the threshold or below its negative, none at or between the limits or for `unknown`; `over` empty: met by
      step 2, checked by `src/alerts/tax-card-alerts.test.ts` and `src/alerts/tax-card-alerts.properties.test.ts`.
- [ ] TA3 The exact key and texts, no year or amount in a text, and what changes the key: met by steps 1 and 2, checked by the same two
      files.
- [ ] TA4 `RangeError` for a wrong threshold, also with `unknown`, without the value; the examples T1 to T10: met by step 2, checked by
      `src/alerts/tax-card-alerts.test.ts` and `pnpm fixtures:check`.

## Risks
- Direction: `gap` above 0 means that the card withholds too much, because the card counts on less interest than expected [V] (read in
  `src/tax/types.ts` and `src/tax/tax-card-gap.ts`). Swapped texts would mislead the user of the app; T1, T2 and the property tests catch
  it.
- Privacy: the key holds two amounts. It goes only into `key`, never into a text, an error or a log. No error of this function may name the
  result or the threshold's value.
- Stored keys: the form of the key becomes stored data, so a wrong form could not be corrected later without a plan. It is written once,
  and the tests compare it as text.
- `-0` as a threshold throws, because `isMoney` refuses it [V] (read in `src/core/money.ts`). `negate` of a threshold of 0 gives 0 and not
  `-0`, and the negative of the largest `Money` is still a safe integer, so the limits need no special case [V] (read there).
- The SPEC-QUESTION in the task file is about the last property of § Invariants (Tax-card gap): a lower threshold can make an alert due
  that was never sent. The plan follows its recommended answer, as the paragraph **Key** of the SPEC and the approved tests do. It
  concerns `planAlerts`, which does not change, so no line of this code depends on it [U: decision].
- No rate, limit or tax value is needed: the threshold is an argument and the gap is computed by `src/tax`. No new dependency.
- Nothing calls the function after this task, as the task says. The alert command does that later.
- The sandbox puts placeholder files in the working tree. Never stage them; add files by name.

## Open questions
None

## Check commands
- `pnpm typecheck` after step 1; the tests of the stub still fail then.
- `pnpm exec vitest run src/alerts` and `pnpm check:fast` after step 2.
- `pnpm check` before `/end-session`.
