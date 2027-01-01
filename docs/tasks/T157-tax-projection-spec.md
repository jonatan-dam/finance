---
id: T157
title: "Tax: yearly projection of tax and withholding (spec)"
module: tax
type: spec-only
risk: money
spec: src/tax/SPEC.md#projection
allow_deps: false
depends_on: [T127, T129]
paths: []
created: 2026-12-28
source: roadmap G11
---
## Goal
Write the section § Projection of `src/tax/SPEC.md`, which today says only "TBD". It says how the app projects the tax of an income year and the amount that is withheld
in that year, and how the two compare, from the config, the stored loan interest and the rules in `data/tax/<year>.json`. It builds on § Withholding of the same SPEC
(`yearWithholding`), and on § Monthly balances (T127) and § Payment detection (T129) of `src/loans/SPEC.md`. Roadmap G11 asks for an approved section first. No code.

In scope:
- A pure function with its types. All data comes in as arguments: the tax data and facts, the withholding rules, the inputs from the config, and the loan interest.
- The inputs that the config does not have yet, such as the expected wages of the year and what holiday pay is computed from, each with its form, limits and default. The
  section names the smallest set that a wage earner needs. It also says which deductions of `data/tax/<year>.json` count in the first version, and which are left out.
- The tax: minimum deduction, ordinary income with the rate of the zone and the deduction for that zone, personal allowance, national insurance with its floor and cap,
  and bracket tax. For each part, the path in `data/tax/<year>.json`, the order of the steps, and the rounding.
- The withholding of the year: `yearWithholding` with a table or percentage card, holiday pay by `tax.holiday_pay_rate`, and what happens with its errors, for example
  `no-tables` and `above-table`.
- The interest: what is stored for the part of the year that has passed, what is used for the rest of the year, and which one counts when `tax.expected_interest_ore` is set
  too. What happens with a loan that has no stored interest, and with a loan that the user of the app shares with somebody else.
- The difference between projected tax and withholding, with a sign that is stated once and agrees with that of the tax-card gap.
- What the result carries, so that it can never be read as final: that it is an estimate, the day and the source of each input, the lowest label of the values it relies
  on, and the parts of a tax return that it does not cover.
- When the result is unknown, with a reason and a fixed order of the reasons: a missing amount, a missing tax file, a proposal year, and an unknown value. Unknown is
  never 0.
- The rules that no file in `data/` states yet, each as a fact with the label [?], the value "unknown" and a check date of the day it is added. The section says for each
  one which criteria cannot be built without it.
- At most 12 acceptance criteria, with invariants and synthetic examples whose rates are invented. If the function needs more, the SPEC divides them over two
  follow-up tasks with at most 12 each.
- § Out of scope, with a `Follow-up task:` line for each later piece, in the order in which they must be built: the config fields, the function, the part that
  reads the stored interest, the command that shows the projection (spec, then code), and golden tests by `docs/runbooks/tax-golden-runs.md`.

Not in this task:
- Code, the config fields themselves, and the command that downloads the withholding tables (T158).
- A change to § Withholding or § Tax-card gap, or to a rate or amount in `data/`.
- Computing table amounts from rules, which ADR 0008 decides against.
- Wealth tax, business and capital income other than the loan interest, pensions, and tax for a spouse or partner.
- The comparison with the pre-filled tax return, which belongs to roadmap G8.

## Acceptance criteria (copied from the approved SPEC section)
For the follow-up task that builds `projectTax`. Q1 to Q31 are in § Synthetic examples of `src/tax/SPEC.md`.

- [ ] TP1 `src/tax/index.ts` exports, next to the names it has, exactly the function `projectTax` and the types `LoanYearInterest`,
      `ProjectedInterest`, `ProjectedTax`, `ProjectedWithholding`, `ProjectionInput`, `ProjectionOmission`, `ProjectionUnknown` and
      `TaxProjection`. The rules for imports, I/O and literals of T003 hold for the new code too, and there is no new dependency.
- [ ] TP2 Income and steps: Q1 gives every field of `ProjectedTax` as stated, and Q2 the same with the rate and the deduction of the zone. With
      `holiday_pay_base_ore` 0 (Q3) the holiday pay is 0 and the rest follows. With all three amounts and the interest 0 (Q4) every tax is 0.
- [ ] TP3 Ordinary income: the standard deduction is the rate below the maximum and the maximum above it (Q8, Q1). When the deductions are larger than
      the income (Q6, Q7), the tax on ordinary income is 0, `ordinaryIncome` can be below 0, and national insurance and bracket tax are those of Q1.
- [ ] TP4 National insurance is 0 at the floor, limited by the share above the floor just after it, and the full rate from where the two are equal
      (Q8 to Q11).
- [ ] TP5 Bracket tax is 0 at the first threshold; above it each rate applies only to the income between its threshold and the next, and the last without an end (Q1, Q12 to
      Q14). Each product is rounded once to whole øre toward zero (Q13).
- [ ] TP6 Interest: Q15 to Q19 give the stated `interest`. An entered amount counts as it is, 0 included, also when a loan has no share or no
      interest; without one, each loan counts by its share, rounded once per loan. A loan with the share 0 adds 0, also with unknown interest.
- [ ] TP7 Withholding: Q1 and Q20 to Q22 give the stated 12 amounts and total, for both kinds of card and both holiday-pay rules. When `Mh` equals `M`,
      `months` and `total` equal those of `yearWithholding`. With `month-pay-exempt` and `Mh` + holiday pay below `M`, month `h` is 0 (Q23).
- [ ] TP8 Difference: it is `withheld.total` − `tax.total`, above 0 when too much is withheld (Q1) and below 0 when too little is (Q5). Q24 (`above-table`),
      card T with rules without tables (`no-tables`) and `rules` that are an error themselves give unknown withholding with that error, the same known tax as with other
      `rules`, and `difference` null. With unknown tax and known withholding (Q25) it is null too.
- [ ] TP9 Unknown: Q25 to Q31 give the stated reasons. Each reason of § When a part is unknown is returned when it alone applies, for each value and each of the
      five facts, unknown or absent; with several, the first in that order. An unknown value of the zone not in use, or of union fees, commuting or
      IPS, changes nothing.
- [ ] TP10 What the result carries: `estimate` is true and `notCovered` is the whole list, in known and unknown results. `inputs` has the stated entries,
      order, sources and days, with an unknown loan, without `tax.projection` and with an amount that is null. `sources` of Q1 are exactly the stated ones, and those of
      Q2 have the paths of the zone in place of the other. `label` is V when all is V, and L or U when one value, fact or `rateLabel` that
      was relied on is; a lower label on a value that was not relied on has no effect.
- [ ] TP11 Wrong input: each case of § Wrong input throws `RangeError`, also when the result would be unknown. The message names the field and does not hold the
      value.
- [ ] TP12 Property tests (fast-check) check every projection invariant of `src/tax/SPEC.md`.

## Progress / hand-off (written by /end-session)
- **Phase and state:** spec phase done again, after round 1 of the merge gate (M2). Ready for the gate.
- **Repaired after round 1 of the merge gate (M2):** the table in § Config options of `src/tax/SPEC.md` missed `loanOf` in `tests/helpers/stored-baseline.ts`. It now has four files and seven objects,
  and says what the other typed loans are copies of. The config follow-up task also corrects two sentences in `src/loans/SPEC.md` (T153). TP1 to TP12 are unchanged. Commit "T157: hand-off spec".
- **Done before:** `src/tax/SPEC.md` § Projection with TP1 to TP12, invariants, examples Q1 to Q31, config options, § Out of scope and § Open questions; the rules in the
  module's `CLAUDE.md`; nine placeholder facts in `data/facts.json`. Commit "T157: hand-off spec".
- **Repaired after round 1 of the spec gate (S6):** § Config options of `src/tax/SPEC.md` names the approved test files that the two new config keys make wrong, with the line that each
  object gets, and the one list of defaults in `src/config/SPEC.md`. § Projection (T157) and § Out of scope point to it.
- **Compared with T153 in this session:** only what `src/loans/SPEC.md` says about a shared loan. T158 and T159 were not compared with this section.
- **Next step:** the gate. After the merge, have the facts checked: `pnpm task facts <id>` for `tax.yearly_tax.standard_deduction_rule`, `tax.yearly_tax.ordinary_income_rule`,
  `tax.yearly_tax.national_insurance_rule` and `tax.yearly_tax.bracket_tax_rule`, which the function waits for. Then `tax.yearly_tax.rounding`, `tax.interest_deduction.timing`,
  `tax.interest_deduction.loan_fees`, `tax.interest_deduction.joint_loans` and `tax.holiday_pay.base`. The follow-up tasks are in § Out of scope, in their order; the config fields can be built at once.
- **Failing checks:** in the first spec session only B11 and B14 of `src/actual-sync` (9 tests), which are known to fail inside the AI sandbox. The two repairs changed text only, and the tests were not run again.
- **Not computed:** the examples Q1 to Q31 were worked out by hand, because this role may not write a script [L]. The tests phase of the follow-up task confirms them and stops if one differs.
- **Files changed:** `src/tax/SPEC.md`, `src/tax/CLAUDE.md`, `data/facts.json`, `docs/STATUS.md`, this file.

## Decisions and assumptions (with labels)
- `src/tax` may import only `core`, `config` and `facts`, and does no I/O. So the caller reads the stored interest and passes it in. [V] (read in `src/tax/CLAUDE.md`)
- The config holds no wages today: `tax` has the card, the holiday-pay settings and two amounts of interest. New fields are needed. [V] (read in `src/config/SPEC.md`)
- The config has no field for a share of a loan. [V] (read there) The section decides whether one is needed, and never assumes silently that all interest is the user's own. [U]
- The planner's baseline can hold an income too, but the projection reads the config, as roadmap G11 says. The SPEC says that the two can differ. [U]
- The projection is a forecast and a check, never a source of budget money. [V] (`src/tax/SPEC.md` § Invariants)
- Interest lowers the tax on ordinary income only, not bracket tax or national insurance. [V] (fact `tax.interest_deduction.scope`)
- How the yearly tax is rounded in each step is not in `data/`. [V] (searched for in `data/tax/2026.json` and in the ids of `data/facts.json`) The spec session has no web
  access and must not fill it in from memory.
- Several values for 2027 have the label [L]. The projection may use them, and the result then says so. [U]
- The projection is shown by a command of its own, because the check command's exit code is about the import and the balances. The spec task of that command decides
  its name and what is printed without amounts. [U]
- Payment detection (T129) is specified first, because the interest of the year comes from it. The follow-up task that reads the stored interest needs its code. [U]

Decided in the spec phase, in an unattended run:
- Three entered amounts in an optional `tax.projection`: the ordinary monthly wages, the wages of the holiday-pay month, and the base of the holiday pay, with one day `as_of` for all. Null is
  unknown, 0 is known. [U]
- The wages of the holiday-pay month are an amount of their own. Twelve full months plus holiday pay would count about one month too much, because pay for the days of holiday is usually taken out. [L]
- The year's withholding uses `monthWithholding` for each month, because `yearWithholding` has no input for another wage in one month. With equal wages the two agree, and a criterion checks that. § Withholding does not change. [U]
- With `month-pay-exempt`, the table or percentage applies to the pay of that month above one ordinary month's pay. [U] (derived from fact `tax.withholding.holiday_pay_month_rule`)
- `tax.expected_interest_ore` counts when it is set, and the sum over the loans is shown next to it. Without it the loans count. [U]
- A share of a loan is needed: `loans[].own_interest_percent`, null when absent. A loan without a share, or without stored interest, makes the sum unknown and is never counted silently. [U]
- No loans in the config and no entered interest gives an unknown tax and not an interest of 0. [U]
- Tax and withholding are unknown separately, so a missing table does not hide the tax. The difference is then null. [U]
- The difference is withheld minus tax: above 0 is too much withheld, as for the tax-card gap. [V] (`src/tax/SPEC.md` § Tax-card gap)
- Each product is rounded once to whole øre toward zero, as for the gap. This is the app's own choice, not the official rounding, which only the golden tests need. [U]
- The readings of the standard deduction, the personal allowance, the national insurance rate and the brackets agree with `tests/golden/illustrative-2026.json` [L]; those of the floor, the cap and the zone deduction come from
  the names of the keys [U]. The code waits for the facts, and until they are known the tax is `unknown-value`.
- Union fees, commuting and IPS are left out of the first version and named in the result. The 2027 limit for union fees is unknown too. [U]
- For 2027 the withholding stays unknown until two facts for that year exist, also with a percentage card. [V] (read in `src/tax/rules.ts`) No change here, because § Withholding is not in this task.
- 12 criteria in one follow-up task: the tax and the withholding share the inputs, the reasons and the result. [U]
- The two config keys are always present in the types, as with T099 and T142, and not optional. So seven objects in four approved test files get one line each, in the config follow-up task;
  § Config options names them. [V] (searched for every object that sets the required keys `balance_tolerance_ore` or `card_interest_ore`, and read what every other typed loan is copied from; not type
  checked, because this role writes no code)
- The year-end check of loans (T153) keeps the amounts of the whole loans and does not use the new share. Only the two sentences of `src/loans/SPEC.md` that say that the config has no such field
  change, in the config follow-up task. [U]
- No ADR: nothing here changes an accepted decision, host, port, secret or dependency. [V]
