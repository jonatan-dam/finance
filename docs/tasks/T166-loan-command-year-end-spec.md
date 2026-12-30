---
id: T166
title: "Loan command: ask for the figures of the tax return and show the year-end check (spec)"
module: loan-command
type: spec-only
risk: money
spec: src/loan-command/SPEC.md#year-end-check
allow_deps: false
depends_on: [T164, T165]
paths: []
created: 2026-12-30
source: roadmap G8
---
## Goal
Add a section § Year-end check to `src/loan-command/SPEC.md`: how the user of the app compares the debt at the end of a year and the interest of that year with the pre-filled tax return, with `pnpm finance:loans`. Roadmap
G8 asks for this comparison. The function is `checkLoanYear` (`src/loans/SPEC.md` § Year-end check, T165); the command reads the data for it, asks for the figures and shows the result, and computes no amount
itself. `src/loans/SPEC.md` § Out of scope (T153) lists what this spec has to decide. No code.

In scope:
- The arguments: a command of its own next to the others, how the user of the app names the year and the loans that one pair of figures is for, and how the usage message changes. A figure is never an argument.
- The start: which steps of § Start of a command it needs and in which order, that it needs a terminal, and that a year that is not over in `sync.timezone` is refused before a figure is asked for.
- The questions for the two figures: their prompts, which forms are accepted (§ Amount), how the user of the app says that a figure is not there, the number of answers, and what ends the command. A figure that is not there is
  never 0.
- Reading the balances and the records, as `payments` does (§ Reading for `payments`): each account once, all configured loans in the search for payments, and `not-imported` or `not-readable` for a loan whose
  records say nothing. What happens when the stored balances of a loan in the group cannot be read, and when the call throws `RangeError`.
- The lines of the result. They always show that the interest is an estimate, every gap, the day of each balance, `recordsAfter`, why a debt or an interest is unknown, the fees, the labels of the rates, that every difference is
  app − tax return, and that the amounts are of whole loans. No difference is called large or fine.
- That nothing is stored, what is never shown or written to stderr, a stop signal while a question is open, and the exit codes in line with § Exit codes.
- What changes in the sections above: § Imports and disk, § Messages, the approved criteria and tests that this amends by name, the entry file and § Check by hand, if anything.
- At most 12 acceptance criteria, with invariants and synthetic examples. If it needs more, the SPEC divides them over two follow-up tasks with at most 12 each.
- § Out of scope, with a `Follow-up task:` line for each later piece in the order in which they must be built: the code, and the chore that adds the step for the end of the year to `docs/runbooks/monthly-loan-balances.md`.

Not in this task:
- Code, and any change to the output of `show`, `enter`, `withdraw` and `payments`.
- Any change to `checkLoanYear`, to how a balance counts, or to how payments are found, divided and added up.
- Storing the figures or the result, reading the tax return from a file or from Skatteetaten, and filing or correcting one.
- A config field for the lender or for a share of a loan, a page, and the projection of the year's tax (roadmap G11).

## Acceptance criteria (copied from the approved SPEC section)
For the follow-up task that builds `year-end`. X1 to X10 are in § Synthetic examples of `src/loan-command/SPEC.md`.

- [ ] LR1 (amends LC1 and LY1) `src/loan-command/index.ts` exports no new name. The module's source files import only what § Imports and disk allows with the changes of § Payments and § Year-end check: of `src/loans` only the eight named functions and types. No new dependency.
      The test-writer changes the approved tests of "Approved tests that change (T166)" below, only as stated there.
- [ ] LR2 (amends the usage message of LC2 and LY2) Each of these `args` gives 1, the new usage line and nothing on `out`, with and without a terminal and with `FINANCE_CONFIG` unset: `["year-end"]`, `["year-end", "2030"]`, `["year-end", "loan-y"]`, `["year-end", "loan-y", "2030"]`, `["year-end", "30", "loan-y"]`,
      `["year-end", "02030", "loan-y"]`, `["year-end", "0000", "loan-y"]`, `["year-end", "२०३०", "loan-y"]`, `["year-end", "2030", ""]`, `["year-end", "2030", "-x"]`, `["year-end", "2030", "loan-y", "loan-y"]`, `["year-end", "2030", "loan-y", "--show-amounts"]`, `["Year-end", "2030", "loan-y"]`, and
      `["year-end", <marker>, "loan-y"]`, whose marker is in no line. With `interactive` false, `year-end 2030 loan-y` gives 1 and `year-end needs a terminal`, also with both environment variables unset, and no store file has been made.
- [ ] LR3 Start: X9 gives the stated refusals. An unset `FINANCE_CONFIG`, a config that is not valid, a missing facts file, an unset `FINANCE_SECRETS_DIR`, another key than that of the existing store, and a stored balance of a loan in the group that is not valid or cannot be opened each give 1, their message and nothing on
      `out`, and `ask` is not called. When two steps would fail, the message is that of the first; with two loans whose balances cannot be read, it names the first in the arguments. A balance that is not valid of a loan outside the group changes nothing.
- [ ] LR4 Comparison: X1 and X2 give exactly the stated prompts, lines and code 0: both differences 0; and two loans in the order of the arguments, not of the config, with one difference above 0 and one below.
- [ ] LR5 A figure that is not there: X3 gives the stated lines and code 0. With only the first or only the second answer empty, the other comparison is as in X1. An answer of only spaces counts as empty. The answers `0` and `0` give `tax return 0.00 kr` and the app's amounts as differences.
- [ ] LR6 Ending: `1.234`, `-100` and `kr 100` at either question give the message for the amount three times, then `nothing was compared`, nothing on `out` and code 2; two unusable answers and then a usable one go on. Null from `ask` at each question, and `stopped()` true before and after each question, also after the last answer, give
      `nothing was compared`, nothing on `out` and code 2. A `stopped()` that turns true after it was read as false after the last answer changes nothing.
- [ ] LR7 Gaps: X4 and X7 give the stated lines and code 0: each of the five gaps, in the order of the table, `with gaps` in the comparison, and an interest that is unknown with its gaps. X7 with the record y0 has the gap `no payment for` with the 12 payment days of 2030 in one line.
- [ ] LR8 Unknown amounts: X5 and X6 give the stated lines and codes 0 and 2. X6 is the same with an imported day that is not valid, with a record that cannot be opened, and with an exception from the store. Without `loan-y` in the arguments, X6 has code 0 and only the lines of `loan-c` and its group.
- [ ] LR9 Fees, rates and later records: X8 gives the stated lines and code 0. X1 with the last balance on 2030-12-20 and the December payment on 2030-12-22 has `loan-y: debt 12000.00 kr, balance on 2030-12-20, later records up to 31 December 1`.
- [ ] LR10 Calls, with the store and the functions of `src/ingest` and `src/loans` observed: `list` is called once for each loan in the group and for no other; each account that a configured loan names is read once, first its imported day and then its records; `ask` is first called after the last read; `checkLoanYear` is called once,
      after the last answer. A record without a KID, which also fits a configured loan outside the group in part, is in `unclear records` of the loan in the group; a record that fits only the loan outside the group completely is not. A sum outside the safe range (X9) gives its one line and code 2.
- [ ] LR11 Privacy and failures: with distinctive markers in the record ids, the descriptions, every value of `fields`, the account ids, the nicknames, the lenders and the three matchers, no marker is in a line on `out` or `err` in X1 to X9 and with an unexpected error. An answer with a marker, which is not usable, is in no line on `out` or `err`. In X1 with the debt typed as `12 345,60`, no line holds that text, `12345.60` is on `out` only in `tax return 12345.60 kr`, and it is not on `err`. An exception from `now`, `ask` or
      `stopped`, and a `TypeError` from a function of `src/loans`, give `unexpected error`, 1 and nothing on `out`, and their text is in no line. An exception from `out` changes neither the code nor the other lines. After every run each row of the store is unchanged, and the store file is closed.
- [ ] LR12 Whole command and properties: the terminal copy gives X10. SIGTERM at each of its two prompts gives code 2, `nothing was compared` as the only line on stderr, and a stdout that ends with that prompt and one line break. The repository's own `main.ts`, started with pipes, gives `year-end needs a terminal`, code 1 and an empty stdout.
      Property tests (fast-check) check every T166 invariant below.

## Progress / hand-off (written by /end-session)
- **Phase and state:** spec phase done; waits at the spec gate, round 2.
- **Done:** `src/loan-command/SPEC.md` § Year-end check with LR1 to LR12, invariants, examples X1 to X10, the approved tests that change, § Out of scope and § Open questions; the rules in the module's `CLAUDE.md`; the entry in `src/loans/SPEC.md` § Out of scope. Commit "T166: hand-off spec".
- **Repaired after round 1 of the spec gate** (second commit with the same subject):
  - S5 and S6, typed text: § Privacy and the last invariant for `main.ts` now name the exception for the typed year and figures, and "Privacy of `year-end`" says what of the typed text is shown. LR11 checks it.
  - S5, stop signal: the change table, "Exit codes and failures of `year-end`" and LR6 now say the same: a signal counts until `stopped()` was read after the last answer.
  - S6, change table: new rows for § Start of a command, § Input from outside, § Privacy, § Stop signal and § Invariants.
- **Next step:** the spec gate. After the merge, create the two follow-up tasks of § Out of scope in their order: the command `year-end`, then the step in the runbook.
- **Failing checks:** none known. `pnpm public:check` passes; no test was run, because only text changed.
- **Not computed:** X1 to X10 were not run. X1 to X7 take their amounts from the approved examples of `src/loans/SPEC.md` § Year-end check; X8 and the lines were worked out by hand [L]. The tests phase of the follow-up task confirms them and stops if one differs.
- **Files changed:** `src/loan-command/SPEC.md`, `src/loan-command/CLAUDE.md`, `src/loans/SPEC.md`, `docs/STATUS.md`, this file.

## Decisions and assumptions (with labels)
- `src/loans/SPEC.md` § Out of scope (T153) names this spec, then its code, then the step in the runbook, in this order. [V] (read there)
- The task waits for T164, because the reading of the records and the usage message are then fixed in code, and for T165, because the lines show its result. [U]
- Recommended: the group is named with loan ids in the arguments, as `enter` takes one, because the ids are no financial data and a config field for the lender was decided against (T153). The spec phase decides. [U]
- The figures are typed at each check and not stored. [V] (`src/loans/SPEC.md` § The figures)
- `LoanCommandIo` probably needs no new field, because `ask`, `now` and `interactive` are in it already. The spec phase checks this. [U]
- What the tax return shows, how it counts interest and how it divides a shared loan are not confirmed: the facts `tax.return.loan_figures`, `tax.return.loan_interest_basis` and `tax.return.joint_loans` are [?]. The section
  claims none of them and points to § The differences. [U]
- The risk is money: the command shows debt, interest and differences. The privacy rules of the module hold too. [U]
- No new dependency, host, port or secret is needed. If the spec phase finds that one is, that is a question for the owner. [U]

Decided in the spec phase, in an unattended run:
- The command is `year-end <year> <loan> ...`: the year has four digits, and the loans named are the group of one pair of figures. It has no `--show-amounts`, because it needs a terminal for its questions anyway. [U]
- `LoanCommandIo`, the entry file, the config and the facts need no change, nor does the check by hand of the entry file: the questions use the same `ask` as `enter`. [V] (read in the code of T146, T150 and T164)
- Everything is read before the first question, so a refusal comes before a figure is typed. The balances of a loan in the group that cannot be read are a refusal; an account that cannot be read is not, because the debt can still be compared. [U]
- The accounts of all configured loans are read and all these loans are in the search, exactly as in `payments`, so that both commands find the same payments. [U]
- An empty answer means that the figure is not there; both may be empty. No confirmation is asked, because nothing is stored. [U]
- A figure takes at most 3 answers, as in `enter`. An end without a comparison gives `nothing was compared` and code 2. [U]
- Gaps, unknown amounts, an account that was not imported and any difference give code 0; an account that cannot be read and an amount outside the safe range give a line with `error` and code 2. [U]
- The lines about the group start with `year <yyyy>: `, which no loan id can be. [V] (the pattern of ids in `src/config/SPEC.md`)
- A `RangeError` gives one line for the whole group, because the sum of the group can be the cause. [U]
- The rule that typed text is not written gets an exception for the year and the two figures of `year-end`, on stdout in a terminal only, because a result without the figures cannot be checked for a digit too many. [U]
- A stop signal right after the last answer ends the command without a comparison, as after the `yes` of `enter`: the same code asks both questions (`askOnce` in `src/loan-command/questions.ts`). [V] (read in the code of T146)
- 12 criteria in one follow-up task: the questions, the reading and the lines cannot be used without each other. [U]

## Before first use
- With the user's own data, outside this repository: compare one year with the tax return, for each pair of figures that it shows, and check that the named loans are the right group (also in the task file of T153).
