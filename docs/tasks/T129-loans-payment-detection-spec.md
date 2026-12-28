---
id: T129
title: "Loans: recognise loan payments in the stored records (spec)"
module: loans
type: spec-only
risk: money
spec: src/loans/SPEC.md#payment-detection
allow_deps: false
depends_on: [T127]
paths: []
created: 2026-12-28
source: roadmap G8
---
## Goal
Write the section § Payment detection of `src/loans/SPEC.md`, which today says only that it is to be done. It says how the payments on a loan are recognised
in the stored records by the rules in `loans[].detection` of the config (`src/config/SPEC.md`), and how a recognised payment is divided into interest, principal and
fee. Roadmap G8 asks for this, and the year-end check needs the interest of the year from it. The section builds on the stored records of
`src/ingest` (§ Stored records) and on the entered balances of § Monthly balances (T127). No code.

In scope:
- Which records can be a payment: the account of `from_account`, the direction of the money, and only booked records or also pending ones.
- What each of `payee_account`, `kid` and `payee_name_contains` is compared with, by the names of the fields that a route delivers, and what several of them
  together mean. The list of fields of the aggregator's route (`src/adapters/enable-banking/SPEC.md`, `ENABLE_BANKING_FIELDS`) has no field for a KID, and an
  account there can be an IBAN or another number. The section says what a rule does when the record does not have what it needs.
- How spaces, upper and lower case and the two ways to write a Norwegian account number are handled.
- A record that fits two loans, two payments in one month, a payment that comes late or is missing, an extra payment, and money that comes back. What is not
  certain is reported as such and never given to a loan by guess.
- The division of a payment: interest from the balance and the rate that apply then, the fee of the config, and the rest as principal, so that the parts
  add up to the payment exactly in øre. What happens when there is no balance entry before the payment, or no rate. A divided payment is an estimate and is named so.
- How the stored records reach the function, because `src/loans` may not import `src/ingest`, and whether a result is stored or computed again each time.
- What the later pieces need from it: the payments of a loan between two balance entries, and those of a calendar year.
- What may be shown or logged: never an account number, a KID or a text from the bank.
- At most 12 acceptance criteria, with invariants and synthetic examples.
- § Out of scope, with a `Follow-up task:` line for each later piece, in the order in which they must be built.

Not in this task:
- Code, and a new field in the config or in an adapter. If the section finds that one is needed, it gets a follow-up line.
- The year-end check, which has a spec task of its own after this one.
- Any change to a record, to the budget in Actual or to how transfers between the user's own accounts are matched.
- Finding loans that are not in the config.

## Acceptance criteria (copied from the approved SPEC section)
The full text is in `src/loans/SPEC.md` § Acceptance criteria, Payment detection (T129). This task has no code; the task that builds the functions meets the
criteria.

- [ ] LP1 Exports the four functions and nine types of § Payment detection with exactly those signatures; same rules for imports, I/O and literals.
- [ ] LP2 Matchers: PF1 to PF6 give the stated lists (account number, KID, name, fields without a value).
- [ ] LP3 Not certain: PF7 to PF9 give one unclear record with the stated candidates and `notFound`, and no payment.
- [ ] LP4 Which records: PF10 to PF12 (money back, status, amount 0, another account, order of the lists).
- [ ] LP5 Due day: PD1 to PD6 give the stated `dueDay`.
- [ ] LP6 Division: PS1 to PS6 (on time, late, early, on the day of a balance, twice in one period, after a missing payment).
- [ ] LP7 Fee, rates and holidays: PS7 to PS11, PS18 and PS19 give the stated parts.
- [ ] LP8 Not divided: PS12 to PS17 give the stated reasons, and the next balance starts the estimate afresh.
- [ ] LP9 Missing payments: PM1 to PM9 give the stated days.
- [ ] LP10 Totals: PT1 to PT5 give the stated amounts and numbers.
- [ ] LP11 Wrong arguments throw `TypeError` without a value; no text from the bank and no matcher value is in a message or a result.
- [ ] LP12 Nothing is mutated; property tests check every T129 invariant.

## Progress / hand-off (written by /end-session)
- **Phase and state:** spec phase done, repaired after round 1 of the spec gate; round 2 is next.
- **Done:** § Payment detection of `src/loans/SPEC.md` with its criteria (LP1 to LP12), invariants, synthetic examples, config options, out of scope and
  open questions; `src/loans/CLAUDE.md`; two placeholder facts. Repair of round 1 (S5): division rules 1 and 4 now add the interest of a `full` holiday at the
  start of the period, so the invariant "It agrees with the forecast" holds without an exception for holidays; new examples PS18 and PS19 (LP7). Commits:
  `T129: hand-off spec`, twice.
- **Next step:** the spec gate. Both facts were looked up on 2026-12-28 and are still [?] (`docs/facts-log.md`); neither blocks. After the merge the functions
  are built, once those of § Monthly balances exist.
- **Failing checks:** none from this change. In the full test run only B11 and B14 fail (9 tests), as they do inside the AI sandbox (`docs/STATUS.md`). All other steps of
  `pnpm check` pass: types, lint, format, `test:tools`, golden, fixtures, secrets and `public:check`.
- **Files changed:** `src/loans/SPEC.md`, `src/loans/CLAUDE.md`, `data/facts.json`, `docs/STATUS.md`, this file.

## Before first use
- With the user's own data, outside this repository: see whether each configured loan's payments are recognised, and whether a rule is reported as not found,
  above all `kid`. This needs the loan command (§ Out of scope of the section). It does not stop this task.

## Decisions and assumptions (with labels)
- The rules come only from the config: no payee account, KID or name of a lender is in the code, the SPEC or a fixture. Examples use invented values that cannot be
  a real account number. [V] (`src/loans/CLAUDE.md`)
- Every matcher that a loan has must fit, so that a second matcher makes a rule stricter and never wider. [U]
- The caller reads the records and passes them in, so the rule about imports of `src/loans` stays as it is and the function needs no store or clock. [U]
- Payments are computed again from the stored records each time and not stored, like the pairs of transfers (`src/reconcile/SPEC.md` § Transfer matching). A change of
  a rule in the config then needs no repair of stored data. [U]
- The entered balance stays the source of truth. A recognised payment explains a difference and never changes an entry. [U]
- Whether a bank delivers the KID of a payment at all, and in which field, is not known. [?] The section must work without it, and a check by hand with the
  user's own data finds out. No real data is used for it in this repository.

Decided in the spec phase, without an interview:
- Only booked records count, as for the transfers. A record that fits one loan completely belongs to it; one that fits several, or fits only in part because
  a value is not there, is reported as unclear with the loans and the rules that were not found. [U]
- The KID is looked for in the description, as a whole number and never inside a longer one. If it is not there, that is "not found" and never "differs". [U]
- The name is looked for in the name field, and in the description only when the name field has no value. [U]
- The two forms of a Norwegian account number are compared by the last 11 digits of the IBAN. The form of the IBAN is a new fact, [?] until it is checked. A wrong
  assumption makes a payment go unrecognised and never gives one to the wrong loan. [U]
- Money that comes back is a return of its own and is not subtracted. After it no payment is divided until the next entered balance. [U]
- A payment belongs to the nearest planned payment day, the earlier one on a tie. That needs no option for how late a payment may be, and it says when a
  payment is missing. [U]
- The division follows the monthly interest and the payment days of the forecast, so that a loan paid as planned gives the same numbers. Within a payment day the fee
  comes first, then the interest that is owed, then principal. A missing payment leaves its interest to the next one. [U]
- No balance before the payment, no rate, a return, or a principal above the balance: the payment is not divided, with the reason. Unlike the forecast, no
  rate is carried on, because the payment is in the past and its rate should be known. [U]
- The totals go by booking date, for any range of days, so one function serves both two balance entries and a calendar year. It also counts what is
  not divided, returned or unclear, so that the interest is never shown as complete when it is not. [U]
- The invariant "interest + principal equals the payment" now also says that a payment in the bank's records includes the fee. It is not
  loosened: a payment without its fee still equals interest + principal. [U]
- LP1 adds names to the list of exports in MB1; MB1 itself is unchanged. [U]
- No new config option and no ADR. 12 criteria, so no split. [U]
- The numbers in the examples were made by hand; PS7 and PS9 agree with the existing examples MC9 and V10. [V]

Decided after the spec gate (round 1):
- In a period with a `full` holiday the interest is added to the balance at the start of the period, before any payment, and no longer at its end. The forecast
  row has it in `balanceAfter` too, so a payment of only the fee now gives the forecast's balance. An extra payment in such a period is all principal,
  as in the forecast, so the exception for it in the invariant "It agrees with the forecast" is gone. [U]
- The changed rule was compared with `loanScheduleFromConfig` in a script that is not kept: 20 000 random loans with a config rate, extras and holidays, no
  difference. The old rule differed in 2 693 of 20 000. PS18 and PS19 have the numbers of that function. Rates from facts were not in the script. [V]
