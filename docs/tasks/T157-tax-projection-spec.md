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
(filled at the spec gate)

## Progress / hand-off (written by /end-session)
Not started.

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
