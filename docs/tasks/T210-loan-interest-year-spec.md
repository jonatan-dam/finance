---
id: T210
title: "Loan interest: read the interest of an income year for the tax projection (spec)"
module: loan-interest
type: spec-only
risk: money
spec: src/loan-interest/SPEC.md#loan-interest-of-a-year
allow_deps: false
depends_on: [T207]
paths: []
created: 2027-01-02
source: roadmap G11
---
## Goal
Create `src/loan-interest/SPEC.md` and `src/loan-interest/CLAUDE.md` for the part that gives the tax projection the interest on each configured loan in one income year: what was paid according to the stored records, and a forecast for the
rest of the year. `projectTax` takes it as `loans` (`src/tax/SPEC.md` § Projection, `LoanYearInterest`), and neither `src/tax` nor `src/loans` may import what is needed to make it. It is the follow-up "Read the loan interest of a year for the
tax projection" in `src/tax/SPEC.md` § Out of scope, and § Loan interest of the year there, "What the caller passes", has the requirements. It builds on § Monthly balances, § Payment detection and § Schedule from config of
`src/loans/SPEC.md`. No code.

In scope:
- **The function or functions**, with types: the store, the config, the facts, the income year and the current day come in as arguments. The result has one element for each configured loan, in config order, in the form that `projectTax` takes.
  The spec decides whether reading and computing are two functions, as in `src/planner-baseline`, and what the result says next to that form, such as why a loan is `unknown`.
- **Reading.** Which accounts and balances are read, each once and one at a time, with the imported day before the records. Payments are looked for with all configured loans whose account was read, so that a record that fits two
  loans stays unclear. What an account or a balance that cannot be read means for its own loan and for the others.
- **The part that is paid**: `through`, the days that the records cover, and each reason that makes a loan `unknown`. The spec checks whether payment days before the year are needed too, as in `src/loans/SPEC.md` § The interest (of the
  year-end check), because an estimate can start from a balance of the year before.
- **The part that is ahead**: the balance that the schedule starts from, which rows belong to the rest of the year, and that each planned payment day of the year counts once, also with a late payment, one paid early, a payment holiday and an
  extra payment. A schedule row has no day today, so the spec says how a row gets its payment day without a copy of the rules of `src/loans`.
- **`rateLabel`**: the lowest label of the rate facts behind both parts, including a rate that is carried on. `divideLoanPayments` does not return the rates it used, so the spec says where they come from.
- Income years that are over, that are running and that have not begun, seen from the current day.
- A loan that is paid off, has no balance, has no detection rule or ends in the year. Interest is never 0 because something is missing.
- What `src/loans` would have to export for this, as an addition that changes no existing result. Each addition is named with its criteria and its own follow-up task, or the spec shows that none is needed.
- Wrong use, privacy, invariants, and synthetic examples worked out by hand. At most 12 acceptance criteria for each code task.
- § Out of scope with a `Follow-up task:` line for each code task, in the order in which they must be built, and what each one waits for.
- Small matching changes in `src/tax/SPEC.md` and in the `CLAUDE.md` files and specs that list who may import a module.

Not in this task:
- Code, and any change to `projectTax`, its types or TP1 to TP12. If a requirement of § Loan interest of the year turns out to be wrong, the spec corrects only that subsection and names the change.
- The own share of a loan, beyond passing on `own_interest_percent`: the projection applies it.
- The command that shows the projection (T211).
- The values of the facts. A facts task finds them.
- A new config field, and any write to the store.

## Acceptance criteria (copied from the approved SPEC section)
(filled at the spec gate)

## Progress / hand-off (written by /end-session)
Not started.

## Decisions and assumptions (with labels)
- A module of its own, as `src/planner-baseline` is for the planner: it needs `config`, `ingest`, `loans` and `store` together, and a page may want the same result later. The SPEC of the tax module leaves the choice to this spec. Should the
  spec phase find that another place is better, it says so here; the file named in `spec:` stays the one that is written. [U]
- The facts `tax.interest_deduction.timing` and `tax.interest_deduction.loan_fees` are still [?]. [V] (read in `data/facts.json` on 2027-01-02) `src/tax/SPEC.md` § Rules that are not in data yet lists this part under "Cannot be built without
  it". This is read as: the spec can be written now, as T157 did, and the code waits. [U]
- The spec says which of its rules depend on those two facts, and what would change when interest counts by the day on which it is due, or when fees count as interest. It relies on neither. [U]
- `docs/facts-log.md` (2026-12-29) has a first reading of both facts that the second check did not confirm. It is a lead only: it may not be used as a value or with a label. [V] (read there)
- The result type `LoanYearInterest` belongs to `src/tax` and exists only in its SPEC so far, so the code also waits for the task that builds `projectTax`. `src/loans` exports another type with the same name, for the year-end check; the spec
  keeps the two apart. [V] (read in `src/tax/index.ts` and `src/loans/index.ts`)
- The amounts are for the whole loan, and they are estimates. [V] (read in `src/tax/SPEC.md` § Projection)
- The risk is money: the interest lowers the projected tax. [U]
- No new dependency, outside host or stored document is expected. If a decision of the owner is needed, the spec phase stops with an `OWNER:` line. [U]
