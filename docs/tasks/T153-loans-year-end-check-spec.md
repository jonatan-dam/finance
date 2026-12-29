---
id: T153
title: "Loans: year-end check against the pre-filled tax return (spec)"
module: loans
type: spec-only
risk: money
spec: src/loans/SPEC.md#year-end-check
allow_deps: false
depends_on: [T143, T147, T152]
paths: []
created: 2026-12-29
source: roadmap G8
---
## Goal
Write the section § Year-end check of `src/loans/SPEC.md`, which today says only "TBD". It says how the debt at the end of a year and the interest of that year are compared with the two figures that the user of the app reads in the
pre-filled tax return. It builds on `yearEndLoanBalance` (§ Monthly balances) and on `totalLoanPayments` and `missingLoanPayments` (§ Payment detection) of the same SPEC. This is the last part of roadmap G8 without an approved
section. No code.

In scope:
- One or more pure functions with their types. All data comes in as arguments: the loan or loans, the year, the entered balances, the divided payments, the unclear records, the days that the stored records cover, and the figures
  from the tax return.
- The figures from the tax return: which ones, their form and limits, and what happens when the user of the app has only one of the two. How they reach the function: typed at each check or kept, and why.
- One figure for several loans: the tax return shows the figures for each lender [L], while the config has loans. How two loans at one lender are compared with one figure, without naming a lender in the code.
- The debt: the entered balance that counts for 31 December against the figure. When no balance counts, the debt is unknown, with its reason. It is never taken from the forecast, and never from a balance dated in January.
- The interest: the estimated interest of the payments in the calendar year against the figure. Which conditions make the estimate incomplete (`undivided`, `returned`, `unclear`, a missing payment, records that do not cover the
  whole year, a loan whose account cannot be read), how the result names each of them, and when the interest is unknown instead of incomplete.
- Whether the interest in the tax return follows the day of payment or the period that it is for, which is an open question [?] of this SPEC, and whether it holds fees. The section says how each answer would show in the difference,
  and claims neither.
- A loan that the user of the app shares with somebody else: the config has no field for a share, so a figure can be only a part of the loan. The result never hides this.
- The differences, with a sign that is stated once and agrees with § Comparison rules, and whether a difference can be called large. No threshold as a literal in code.
- What the result carries, so that it can never be read as final: that the interest is an estimate, the day of the balance that was used, and the label of the rates when they come from facts.
- The thrown errors, what may be shown or logged, and the known limits.
- At most 12 acceptance criteria, with invariants and synthetic examples. If the functions need more, the SPEC divides them over two follow-up tasks with at most 12 each.
- § Out of scope, with a `Follow-up task:` line for each later piece in the order in which they must be built: the functions, the part of the loan command that asks for the figures and shows the result (spec, then code), and the
  step for the end of the year in `docs/runbooks/monthly-loan-balances.md`. The two `Follow-up task:` lines there that name this spec become one entry of T153.

Not in this task:
- Code, and the arguments, questions and lines of the command.
- Any change to how a balance counts, or to how payments are found, divided and added up.
- Reading the tax return from a file or from Skatteetaten, and filing or correcting one.
- The tax effect of the interest and the projection of the year's tax, which belong to roadmap G11.

## Acceptance criteria (copied from the approved SPEC section)
From `src/loans/SPEC.md` § Year-end check (T153), shortened; the text there counts. A follow-up task builds and tests them.
- [ ] YC1 `src/loans/index.ts` also exports `checkLoanYear` and its eight types, and nothing else; two approved tests change as stated there.
- [ ] YC2 Comparison: YE1 to YE4 give the stated amounts and differences, app − tax return, with both figures, one and none.
- [ ] YC3 Figures that are refused: YE5 gives the stated errors, `debt` before `interest`.
- [ ] YC4 Several loans: YE6 and YE7 give the stated sums and lists; one unknown amount makes its sum and difference null.
- [ ] YC5 Debt: YE8 to YE11 give the stated balance, or why there is none, and the records after it.
- [ ] YC6 Gaps: YE12 to YE16 give the stated interest and gaps in their order, and `complete` false.
- [ ] YC7 Needed days: YE17 to YE22 give the stated gaps or none, also for a payment day before the year.
- [ ] YC8 Unknown and 0: YE23 to YE26 give the stated reasons, or an interest of 0 without a gap.
- [ ] YC9 The day of the payment decides the year: YE27.
- [ ] YC10 Fee and rates, with the ids and labels of the facts: YE28.
- [ ] YC11 Wrong arguments throw `TypeError`, and no value or marker is in a message or a result.
- [ ] YC12 No argument is changed, and property tests check every T153 invariant.

## Progress / hand-off (written by /end-session)
- **Phase and state:** spec phase done; waits for the spec gate.
- **Done:** `src/loans/SPEC.md` § Year-end check with YC1 to YC12, invariants, examples YE1 to YE28, the approved tests that change, § Config options, § Out of scope and § Open questions; a rule in the module's `CLAUDE.md`; three placeholder facts.
- **Next step:** the spec gate. After the merge, create the follow-up tasks of § Out of scope (T153) in their order, the function first. The facts can be looked up at any time with
  `pnpm task facts tax.return.loan_figures`, `pnpm task facts tax.return.loan_interest_basis` and `pnpm task facts tax.return.joint_loans`; they block nothing.
- **Failing checks:** none. The tests of `src/facts` and `src/loans` pass with the new facts; `pnpm check` was not run.
- **Not computed:** the guard refused a script that would have computed YE1 to YE28 with the existing functions, so they were worked out by hand from the rules and the code of `src/loans` [L]. The tests phase of the follow-up task confirms them and stops if one differs.
- **Files changed:** `src/loans/SPEC.md`, `src/loans/CLAUDE.md`, `data/facts.json`, `docs/STATUS.md`, this file.

## Before first use
- With the user's own data, outside this repository, once the loan command shows the check: compare one year with the tax return, and see whether the difference in interest looks like one of the rows of § The differences. It does not stop this task.

## Decisions and assumptions (with labels)
- The section is empty today, and both parts of § Out of scope of `src/loans/SPEC.md` name this spec as a follow-up. [V] (read there)
- The pre-filled tax return shows the debt at the end of the year and the year's interest for each lender. [L] (`docs/research/public-summary.md` § 3) Its exact form is unknown. [?] (`src/loans/SPEC.md` § Open questions)
- The spec session has no web access and does not fill these gaps from memory. A public rule that it needs and that no file in `data/` states becomes a fact with the label [?], the value "unknown" and a check date of the day it is
  added. [U]
- Recommended for the figures: typed at each check and not stored. The comparison then needs no new table and no migration, and the tax return stays the place where the figures are kept. [U]
- The config has no field for a share of a loan and none for the lender. [V] (searched in `src/config/SPEC.md`) The section decides whether the first version needs one, and names it with its form and default if so. [U]
- The functions belong to `src/loans`, which does no I/O here, as for the monthly balances and the payments. The loan command joins the parts. [U]
- The task waits for T152, because that spec settles how the command says that payments are unknown, unclear or missing, and the year-end check has to name the same cases. [U]
- The check is for information. It changes no entered balance, no record and no config value. [U]

Decided in the spec phase, in an unattended run:
- One function, `checkLoanYear`, for one group of loans and one pair of figures. The caller names the group; there is no config field for the lender, and the code guesses none. [U]
- The figures are typed at each check and not stored. Each can be null, and a missing figure is never 0. A negative one is refused with its field. [U]
- Every difference is app − tax return, because in § Comparison rules the entered balance comes first too. [U]
- No difference is called large. The tolerance in the config is for about a month, and nothing says what is normal for a year. [U]
- One loan with an unknown amount makes the sum and the difference of the group null; the other loans are still shown. [U]
- A balance that counts for 31 December stays as it is, and the result also says how many records are dated after it, because `yearEndLoanBalance` knows only planned payments. [U]
- The interest goes by the day of the payment, as the totals do. How the tax return counts is not known [?]; the section says how each answer would show. [U]
- A gap also covers payment days before the year, back to the balance that the estimate starts from. Without it, a December payment that no record shows would put a month too much in the year, and the result would look complete. [V] (follows from § Division rules)
- The last covered day must be after 31 December and after the last day on which the December payment could be booked. This is stricter than ` (in part)` in the loan command, which is about the totals only. [U]
- The interest is unknown, and not 0, when no payment in the year has an estimate and there is a gap. [U]
- The rates and their labels are looked up again from the facts, because the divisions do not hold them and changing those is not in this task. [U]
- No config field for a share. Every result says that the amounts are of whole loans, because how the tax return divides a shared loan is not known. [U]
- Three new facts, all [?]: `tax.return.loan_figures`, `tax.return.loan_interest_basis` and `tax.return.joint_loans`. None blocks the function. [U]
- 12 criteria, so no split. No new config option, no dependency and no ADR. [U]
