---
id: T165
title: "Loans: compare a year's debt and interest with the pre-filled tax return"
module: loans
type: feature
risk: money
spec: src/loans/SPEC.md#year-end-check
allow_deps: false
depends_on: [T143, T147, T153]
paths: []
created: 2026-12-30
source: roadmap G8
---
## Goal
Build the pure function `checkLoanYear` of `src/loans/SPEC.md` § Year-end check (T153). For a year and a group of loans it compares the entered debt at the end of the year and the estimated interest of the year with
the two figures that the user of the app reads in the pre-filled tax return. Every difference is app − tax return, an unknown amount is null and never 0, and every reason to doubt the interest is a named gap. It
builds on `yearEndLoanBalance` (T143) and on `totalLoanPayments`, `missingLoanPayments` and `resolveLoanRate`. Nothing calls it until the loan command shows the check.

In scope:
- The function and its eight types, exported from `src/loans/index.ts`, and the criteria YC1 to YC12 with the examples YE1 to YE28 and the T153 invariants.
- The two approved tests that "Approved tests that change (T153)" names, only as stated there.

Not in this task:
- Reading the store or the records, asking for the figures and showing the result: the loan command does that later (T166 is its spec).
- Storing the figures or the result, a config field for the lender or for a share of a loan, and a limit above which a difference is called large.
- Any change to how a balance counts, or to how payments are found, divided, missed and added up.
- The tax effect of the interest (roadmap G11).

## Acceptance criteria (copied from the approved SPEC section)
YE1 to YE28 and the T153 invariants are in `src/loans/SPEC.md` (§ Synthetic examples, § Invariants). In the examples the divisions come from `divideLoanPayments`, and not from hand-made objects.

- [ ] YC1 Exports and imports (adds to the list of LP1): `src/loans/index.ts` also exports `checkLoanYear` and the eight types of § Year-end check with exactly those
      signatures, and nothing else. Imports stay as in N10, and the rest of A16 (no `Date`, no `Math.random`, no floating point on money, no rate literal) holds for the new code. The
      tests phase changes two approved tests, only as stated in "Approved tests that change (T153)" of the SPEC.
- [ ] YC2 Comparison: YE1 to YE4 give the stated amounts and differences, app − tax return, with both figures, one and none. The whole result of YE1 deep-equals the stated object.
- [ ] YC3 Figures that are refused: YE5 gives the stated errors, `debt` before `interest`. An error has no key but `kind` and `field`.
- [ ] YC4 Several loans: YE6 and YE7 give the stated sums and lists in the order of `loans`. One loan with an unknown amount makes that sum and its difference null, and
      leaves the other amount and the elements of the other loans as they are.
- [ ] YC5 Debt: YE8 to YE11 give the stated debt: no balance, only one in January, a payment after the newest balance, and a record after the balance that counts.
- [ ] YC6 Gaps: YE12 to YE16 give the stated interest and gaps, in the order of the table, and `complete` false.
- [ ] YC7 Needed days: YE17 to YE22 give the stated `not-covered` and `missing` gaps or none: the last and the first needed day, `days` null, and a payment day before the year.
- [ ] YC8 Unknown and 0: YE23 to YE26 give the stated reasons, or an interest of 0 without a gap.
- [ ] YC9 The day of the payment decides: YE27 gives the stated interest for both years.
- [ ] YC10 Fee and rates: YE28 gives the stated `fee`, and `rates` with ids and labels in that order. A loan with a config rate has one element (YE1), and a loan with no `estimated` division in the
      year has none (YE26).
- [ ] YC11 Wrong arguments and privacy: each `TypeError` of "Thrown errors of the year-end check" is thrown, with a message that holds none of the values, also with a figure that would be refused. With
      distinctive markers in the record ids, the account ids, the nicknames and the three matchers, no marker is in a message or in a result.
- [ ] YC12 Properties: the function changes no argument and accepts frozen ones. Property tests (fast-check) check every T153 invariant of the SPEC over the generated loans, records and balances of LP12, with 1 to 3 loans in
      the group, years before, in and after the records, and figures that are null or from 0 to 10¹² øre.

## Progress / hand-off (written by /end-session)
- **Phase and state:** implement phase done; all 6 steps of the plan are built.
- **Done in the implement phase:** the shared rules (commit "T165: share the year check, the days check and the period rules"), then `checkLoanYear` with its interest and needed days (commit "T165: compare a year's debt and interest with the pre-filled tax return"). No test, helper, SPEC, type, fact or `package.json` was changed.
- **Done in the plan phase:** `docs/tasks/T165-plan.md`, 6 steps and one open question with a recommended answer (commit "T165: hand-off plan"). No code, test or SPEC was changed.
- **Done in the tests phase:** the stub of `checkLoanYear`, the eight types and the tests below (commit "T165: hand-off tests"). YE1 to YE28 give the stated values with the divisions of the existing functions.
  - `src/loans/year-end-check.exports.test.ts`: YC1, the eight types and the signature.
  - `src/loans/year-end-check.compare.test.ts`: YC2 to YC4 (YE1 to YE7), other refused figures, the largest figure, and a sum outside the safe range.
  - `src/loans/year-end-check.debt.test.ts`: YC5 (YE8 to YE11), records on the edges of the range, records of another loan, an extra payment after the balance, and a balance of 0.
  - `src/loans/year-end-check.interest.test.ts`: YC6 to YC10 (YE12 to YE28), and more cases of the needed days (first payment, full holiday, the years 1 and 9999) and of the rates (order, skipped days, periods in the year before).
  - `src/loans/year-end-check.arguments.test.ts`: YC11, and the frozen arguments of YC12.
  - `src/loans/year-end-check.properties.test.ts`: YC12, every T153 invariant.
  - `src/loans/amortisation.exports.test.ts` and `src/loans/monthly-balances.exports.test.ts`: YC1, the two approved tests, changed only as the SPEC states.
- Proof: 107 tests in 8 files pass with the throwaway implementation. Shown to fail: 79 on the stubs, 2 on 18 deliberate faults, 9 by the type check only. Not checked (names that existed before): 17. Slow (1 to 2 s, each with a time limit of 60 s): three property tests.
- **Next step:** the code review of the task branch, then the merge gate. The review reads the first payment of a group in `src/loans/year-end-interest.ts` (`groupsOfYear`): the plan's Risks name it, because no example has a fixed value for a late first payment in the year before.
- **Failing checks:** 9 tests of `src/actual-sync` (B11 and B14), the known failure of the AI sandbox; that module does not use `src/loans`. `pnpm format:check` stops only at an unreadable placeholder file of the sandbox, `.mcp.json`; `biome ci src` passes. `pnpm check` cannot finish as one command there, so each part was run on its own, the test suite in three shards: the other 16 684 tests, types, lint, tools tests, golden, fixtures, secrets and `public:check` pass.
- **Files changed:** implement phase: `src/loans/index.ts`, `src/loans/monthly-balances.ts`, `src/loans/payment-detection.ts`, `src/loans/payment-division.ts`, `src/loans/planned-days.ts`, `src/loans/year-end-check.ts`, `src/loans/year-end-interest.ts`, `docs/STATUS.md`, this file. Plan phase: `docs/tasks/T165-plan.md`, `docs/STATUS.md`, this file. Tests phase: `src/loans/index.ts`, `src/loans/types.ts`, the eight test files above, `tests/helpers/year-end-check.ts`, `tests/helpers/year-end-check-cases.ts`.

SPEC-QUESTION: A balance of 0 from an earlier year counts for 31 December. § The debt counts in `recordsAfter` every record after `balance.day`, but the comment on the type says "records after that day in the year". Do records between that balance and 1 January count? Recommended: yes, as § The debt says. No test decides it.

## Decisions and assumptions (with labels)
- The section is approved (T153), so the spec phase only copies YC1 to YC12 and corrects what no longer fits the code. [U]
- The facts `tax.return.loan_figures`, `tax.return.loan_interest_basis` and `tax.return.joint_loans` stay [?]: they were read on 2026-12-29 and not confirmed by a second check. [V] (`docs/facts-log.md`) No rule of the
  section depends on them, so they do not hold up this task.
- The spec phase compares those readings with the table in § The differences, as `docs/STATUS.md` asks. A reading that is one of the cases there changes nothing. The table keeps its [?] labels as long as the facts do. [U]
- YE1 to YE28 were worked out by hand and not run. [L] (task file of T153) The tests phase confirms them with the existing functions, and stops if one differs.
- It does not wait for T164: the function takes all data as arguments, and the two tasks change different modules. [U]
- The risk is money, although `src/loans` may have tasks with normal risk: the function compares amounts of debt and interest. [U]

Decided in the spec phase, in an unattended run:
- § Year-end check fits the code: `yearEndLoanBalance`, `totalLoanPayments`, `missingLoanPayments`, `divideLoanPayments` and `resolveLoanRate` have the signatures and rules that it uses, and the two approved tests that it names have the stated titles and
  numbers (21 runtime names and 34 types today). [V] (read in the code and the tests) No rule, criterion, invariant or example was changed.
- YE1 to YE28 were followed once more by hand through the code, and no difference was found. They were still not run, so they stay [L] until the tests phase.
- The readings of 2026-12-29 (`docs/facts-log.md`) are cases of the table in § The differences, or a part or a mix of them: interest by period, except interest that is due and not paid; some fees; debt with interest that is due and not paid; whole kroner; a shared loan
  divided equally. One sentence after the table now says that rows can hold together or in part. It has the label [?] and claims none of the readings. [U]
- One reading says that lenders report each loan account on its own; whether the tax return shows them so is not settled. [?] It changes nothing: the caller names the group, which can be one loan. [U]
- The other changes are wording only: the SPEC and the module's `CLAUDE.md` name T165 as the task that builds the function, and § Out of scope names T166 for the spec of the command. [U]
- 12 criteria, not split: one function, and T153 decided this. [U]

Decided in the tests phase, in an unattended run:
- YE1 to YE28 were run with the existing functions for the balances, divisions, totals and missing payments, and none differs. [V] (the test files above)
- The property tests use the loans, records and balances of LP12. About half of the loans get other balances and payments: paid regularly around the year, or paid off before it. Without them, too few groups have an estimate for every loan. [U]
- Each loan of a generated group has a rate series of its own, because `checkLoanYear` takes one index of facts for the whole group. [U]

Decided in the plan phase, in an unattended run:
- The rules for the periods and the rate of a period are shared with `divideLoanPayments`, through functions that `index.ts` does not export, and are not written twice. The behaviour of the division does not change. [U]
- The first payment of a group is looked up among the estimates of all years, because a group can begin in the year before. [L] (read in `payment-division.ts`: after a payment that is not estimated, no later one of the group is)
- `recordsAfter` counts every record after `balance.day` up to 31 December, also those before 1 January, as § The debt says. This is the recommended answer to the SPEC-QUESTION above. [U]

Decided in the implement phase, in an unattended run:
- `checkLoanYear` is built as the plan says, with the recommended answer to its open question. No deviation from the plan. [U]
