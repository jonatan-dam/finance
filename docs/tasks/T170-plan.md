# Plan: T170 Planner baseline: build the baseline from the records and the entries by hand

Source: `src/planner-baseline/SPEC.md` § Baseline from stored data (PB1 to PB12) and its nine approved test files. The types and the stub of `buildBaseline` exist; the tests are frozen.
All files below are in `src/planner-baseline/`. Every test calls `buildBaseline`, so the tests turn green only in step 5; steps 1 to 4 are done when `pnpm typecheck` and `pnpm lint` pass.

## Steps (at most 7)
1. The months that count: new file `months.ts`. Done when typecheck and lint pass.
   - `isValidDate(text)`: the shape `YYYY-MM-DD` and a real calendar day, in integer arithmetic. An internal copy, like `dates.ts` in `src/reconcile`: no other module's internal file may be imported.
   - `countedMonths(config sections, accounts, today)` gives `BaselineMonths`. First `no-account`, then `not-imported`, then `no-whole-month`, only from accounts with `on_budget: true`.
   - Count in month numbers (year times 12 plus month). A month is over before a day exactly when it is earlier than the month of that day, so the newest whole month is the one before the month of the
     earliest of `today` and every `importedTo`. This needs no last day of a month.
   - The first possible month is the later of the month of the earliest booked record (any amount, 0 too) and the month of `from`, or the month after it when `from` is not on the 1st.
     Take at most `past_spending_months` from the newest back, and return them ascending.
2. How a rule compares: new file `matchers.ts`. Done when typecheck and lint pass.
   - `ruleFits(match, record)`: one matcher is enough, and in a matcher every field that is present must fit. The sign of the amount chooses `creditor_*` (money out) or `debtor_*` (money in).
   - The same rewriting as `src/loans/payment-matchers.ts`: accounts without `\s`, `.` and `-`, in upper case, a Norwegian IBAN as its last 11 digits, then equal; texts in NFC, lower case, white space
     (`\s+`) as one space, trimmed, then contained.
   - A field value counts only when it is the record's own key (`Object.hasOwn`). An account that is empty after the rewriting does not fit; a name that is empty after it uses the description.
   - The comment at the IBAN pattern names the fact `payments.norway.iban_format` with its label [?], as in `src/loans`.
3. The place of each record: new file `places.ts`. Done when typecheck and lint pass.
   - Call `findLoanPayments(config.loans, booked)` and `matchTransfers(booked, transfer_match_days)` once each, with the booked records of all accounts and all days. Keep the answers by account id and
     then record id, so two accounts with the same record id never mix.
   - A loan is settled when its id is in `debts.debts`, in `manual.debts`, or in `debts.absent` with `paid-off`.
   - The rules are one list, made once: incomes, fixed costs, categories, each in config order. `rulesFor(record)` gives those that fit; an income rule only for money in.
   - For each booked record of a counted account in a counted month with an amount other than 0, the lines of § Which item a record belongs to, in their order. The answer is a tagged union: loan payment;
     transfer, with whether a rule fits; a rule, with whether several fit; `unsorted`; money in. The last three also hold the doubtful reason or null: `unclear-loan`, `loan-without-debt`,
     `ambiguous-transfer`, the first that applies.
4. Exact sums and monthly amounts: new file `amounts.ts`. Done when typecheck and lint pass.
   - Add up in `bigint`, as `src/reconcile/compare.ts` does. Core `sum` and `add` throw on a partial sum outside the safe range, which the SPEC does not allow here. Never add with plain numbers.
   - For each rule and `unsorted`, per counted month: the total (sign turned round for costs and categories) and the number of records; and whether one of its records fitted several rules.
     For `rest`: records and signed sum of transfers, loan payments and each doubtful reason, `fitsRule`, and money in per month.
   - The months used: for an income with `leave-out`, without the months `tax.holiday_pay_month` and `tax.half_tax_month`; none left means no totals. With `newest`, `stored` holds only the last of them, while
     the notes `no-records` and `none-in-newest-month` look at all of them.
   - Amount: raise each used month below 0 to 0 first, then divide the `bigint` sum by the number of months: down for an income, up for a fixed cost. A category gives its newest `historyMonths` months.
     `raised-to-zero` only when a month that this amount uses was raised.
   - One helper says whether a `bigint` is in the safe range, and one makes `Money` of it with core `ore(Number(n))`, called only after the first said yes.
5. The whole function: new file `build.ts`, and `index.ts`. Done when `pnpm test -- src/planner-baseline` is green and `pnpm check:fast` passes.
   - `TypeError` checks first, in this order: `today`, `config`, `accounts`, `debts`. Fixed messages that name the argument and hold no id, day or other value. Each configured loan is in exactly one list of
     `debts`, and each list is in config order.
   - Then `reserved-id`, the months, `manual-history-empty` (only with counted months; the first category), `historyMonths`, and steps 3 and 4 (only with counted months).
   - `amount-out-of-range`: check every total that the result shows, those of items replaced by hand included, and every sum in `rest`. Do this before any `Money` is made. A month that `newest` does not use, and the
     totals of an income that is absent, are not in the result, so they are not checked. No `try` around this: a `RangeError` of `matchTransfers` must reach the caller.
   - Each list: the items by hand first, then the stored ones without those with an id by hand in the same list, `unsorted` last. `items` in the order incomes, debts, fixed costs, categories, borrowers.
     `origin.stored` of an item by hand holds the totals of the rule with its id in that list, else null; always null for debts and borrowers. Its notes are empty.
   - Categories by hand are cut to their newest `historyMonths` months as new objects, because the arguments are frozen. Without counted months nothing is cut.
   - `absent`: debts, incomes, fixed costs, categories, each in config order, without those replaced by hand.
   - `index.ts`: replace the stub by `export { buildBaseline } from "./build.js";`, and remove the imports that only the stub used. Its list of types stays as it is.
6. Full check: no further files. Done when every part of `pnpm check` passes, except the known sandbox failures under Risks.
   - Read the new code once next to the table of § Which item a record belongs to and next to the two answers under Open questions, which no test decides.
   - `git diff --stat <commit "T170: hand-off tests"> -- src tests` names only the six files in `src/planner-baseline/` under Files to touch. No test, helper, `types.ts`, `SPEC.md` or `CLAUDE.md` is in it.

## Files to touch
- `src/planner-baseline/months.ts`, `matchers.ts`, `places.ts`, `amounts.ts`, `build.ts`: new, internal.
- `src/planner-baseline/index.ts`: the stub becomes a re-export.
- `docs/tasks/T170-planner-baseline-build.md` (Progress, Decisions) and `docs/STATUS.md` at `/end-session`.

Not touched: `src/planner-baseline/types.ts` (complete already), `SPEC.md` and `CLAUDE.md` of the module (the implementer may not write them; see Risks), all tests and helpers, every other module, `data/`, `config/`, `package.json`.

## Acceptance criteria
- [ ] PB1 The counted months follow § Months that count (examples E1): met by step 1, checked by `planner-baseline.months.test.ts`.
- [ ] PB2 Without counted months: the three reasons, `no-months`, `rest` and `historyMonths` null, debts and items by hand unchanged: met by steps 1 and 5, checked by `planner-baseline.months.test.ts`.
- [ ] PB3 How each field of a matcher compares: met by step 2, checked by `planner-baseline.matching.test.ts`.
- [ ] PB4 Several rules fit, `fits-several`, records that are in no amount: met by step 3, checked by `planner-baseline.places.test.ts`.
- [ ] PB5 Transfers with `fitsRule`, and sure payments on a loan: met by steps 3 and 4, checked by `planner-baseline.places.test.ts`.
- [ ] PB6 Doubtful records, money out and money in, with reason, number and amount: met by steps 3 and 4, checked by `planner-baseline.places.test.ts`.
- [ ] PB7 The amount of an income, special months, `only-special-months`: met by steps 4 and 5, checked by `planner-baseline.amounts.test.ts`.
- [ ] PB8 The amount of a fixed cost, money that comes back, a total below 0: met by step 4, checked by `planner-baseline.amounts.test.ts`.
- [ ] PB9 One amount per month for each category, `unsorted` last, `moneyIn`: met by steps 4 and 5, checked by `planner-baseline.amounts.test.ts`.
- [ ] PB10 Items by hand, `origin.stored`, the order of the lists, `items` and `absent`: met by steps 3 and 5, checked by `planner-baseline.together.test.ts`.
- [ ] PB11 `historyMonths`, the three errors, `TypeError` without a value: met by steps 4 and 5, checked by `planner-baseline.together.test.ts`.
- [ ] PB12 E2 whole, each change of E3, the planner accepts the plan, the greatest `id` and `label`, the allowed imports: met by step 5, checked by `planner-baseline.examples.test.ts` and `planner-baseline.imports.test.ts`.
- [ ] Each invariant has a property test that passes: met by step 5, checked by `planner-baseline.properties.test.ts` and `planner-baseline.imports.test.ts`.
- [ ] The types and the signature of § Public API: met by step 5, checked by `planner-baseline.exports.test.ts` and `pnpm typecheck`.

## Risks
- Money: a record counted twice or dropped makes the budget wrong. Step 3 gives each record one tagged place in one function, and the invariants "each record once" and "money out is never dropped" check it.
- `bigint` outside `src/core`: ADR 0002 keeps `Money` a safe integer, and `src/loans` and `src/reconcile` already add in `bigint` inside a function [V] (read in the code). No `bigint` is in a type of the result.
- The import test counts `import { type X }` as loading the module [V] (read in the test). Use `import type { … }` for every type; load only `findLoanPayments` and `matchTransfers` from `loans` and `reconcile`.
- The same file refuses the words `Date`, `Intl`, `process`, `performance`, `crypto` and `console` in code, also inside a text [V]. "date" in lower case in a message is fine.
- A copy of the comparison rules of `src/loans` can drift from them. The SPEC asks for the copy, PB3 fixes the behaviour, and a comment in `matchers.ts` names the other file.
- `findLoanPayments` and `matchTransfers` are called only when months are counted. Without counted months, what they would throw for wrong use does not appear; the SPEC does not say and no test decides it [U].
  The records come from `storedRecords`, so this needs a fault of the caller.
- The type of a booking date allows null, although a booked record always has one. A booked record without it gives a `TypeError` that names only `accounts`; it is never skipped, because that would drop money.
- The spec phase already did the part of the task about the lines that say what is not built: neither `SPEC.md` nor `CLAUDE.md` of the module still says that nothing is built, or that `findLoanPayments` is not built [V].
  Three places in `SPEC.md` still name T170 as work to come: "which T170 builds" at the top, "T170 builds them." in § Acceptance criteria, and the entry of T170 in § Out of scope. They say nothing about behaviour, and the
  coding role may not write a SPEC. Follow-up: T171, a spec task on the same file that waits for T170, puts them in the past tense. [U]
- `src/config/SPEC.md` still calls applying the rules "a follow-up task" in two places [V]. That file is not in the scope of this task, so it stays; a later chore can change it.
- `pnpm check:fast` runs the new tests, so it cannot pass before step 5. A session that has to stop earlier ends as `partial`.
- B11 and B14 fail in the AI sandbox only (`docs/STATUS.md`) [V]. Report them as such; no other failure is expected.
- `docs/STATUS.md` has 60 lines, the most it may have [V]. Change lines at `/end-session`, do not add any.

## Open questions
Both come from the tests phase (SPEC-QUESTION lines in the task file). Neither blocks, and no test decides them. The steps above are written with the recommended answers; at the end the implementer records them under Decisions in the task file.

- Does `fits-several` also stand on an item when the only record that fits several rules is in a month that the amount does not use (an older month with `newest`, a special month, a category month that `historyMonths`
  cuts off)? Recommended: yes. The note is about which rule took a record, and § Which item a record belongs to names no such limit. [U]
- Does `transfers.fitsRule` count a side with money in that a rule fits, when that side would have been doubtful if it were not in a pair? Recommended: yes. `fitsRule` looks only at the rules of lines 4 to 6, and a record in a
  pair is never doubtful. [U]

## Check commands
- `pnpm typecheck` and `pnpm lint` after each step; `pnpm test -- src/planner-baseline` and `pnpm check:fast` after step 5; `pnpm check` before /end-session
