---
id: T085
title: "Reconcile: balance check of stored records against the bank's balance (spec)"
module: reconcile
type: spec-only
risk: money
spec: src/reconcile/SPEC.md#balance-check
allow_deps: false
depends_on: []
paths: []
created: 2026-12-26
source: roadmap G4
---
## Goal
Write `src/reconcile/SPEC.md` for the balance check, in place of its "TBD" lines. For each account the check compares the balance
that follows from the stored records with the balance that the bank gave, and reports the difference in øre. It never corrects
anything. `src/ingest/SPEC.md` § Out of scope, `src/import-command/SPEC.md` § Out of scope and `src/push-command/SPEC.md` § Out of
scope leave this work to reconcile. It builds on `storedRecords` (T067), `imports.balances` of the store (T065), the balances
that an import saves (T068, T069) and `alerts.balance_mismatch_tolerance_ore` of the config, all merged. No code.

In scope:
- § Balance check: the types, the pure function that compares, the function that reads the stored data and checks its form, the
  outcomes for each account, and the errors. At most 12 acceptance criteria, with invariants and synthetic examples.
- What runs the check and shows its result to the user of the app, and what alerts (roadmap G5) will read from it.
- § Config options, § Out of scope and § Open questions for this part. Each piece of later work, also a new config field, gets
  its own `Follow-up task:` line, in the order in which the pieces must be built.
- `src/reconcile/CLAUDE.md`, and the lines in other specs that call this spec still to be written.

Not in this task:
- Code.
- § Transfer matching: T086 specifies it. Its "TBD" lines stay until then.
- Sending an alert (roadmap G5), and any correction of a record, a balance or an entry in Actual.
- A change to the rules of an import, or to which balance type the adapter reports.

## Acceptance criteria (copied from the approved SPEC section)
This task has no code. The task that builds the balance check takes these over (`src/reconcile/SPEC.md` § Acceptance criteria).

- [ ] BC1 `src/reconcile/index.ts` exports exactly the types and the three functions of §Balance check, with these
      signatures.
- [ ] BC2 Every row of the Balance check examples below passes as a test of `compareBalances`; the fixture carries
      `"_synthetic": true`.
- [ ] BC3 A record counts for a balance exactly when its number is at or below that of the balance, whatever its booking
      date: a record booked on the day of a balance, one that arrives with the next response, and one that arrives late
      with an earlier booking date each behave as in §Which records count for a balance.
- [ ] BC4 A balance that fails one of the four rules of §Which balances are used has no effect on `kind`, `from`, `to`,
      `compared`, `difference` and `gaps`: they are the same as without it. Each rule is tested on both sides of its
      limit (`day` equal to `rules.from` and to `importedTo`, `bookingDate` equal to `referenceDate`, and `bookingDate`
      equal to `day` in rule 4). `newerNotCompared` counts every balance with a number above that of the newest one
      used, of any type.
- [ ] BC5 A step equal to the tolerance opens no gap, and one øre more does. Steps within the tolerance that together are
      above it open one gap. A later step that solves one gap, or a run of gaps, within the tolerance removes exactly
      those, chosen as in §Gaps, step 3, and the others keep their days and differences.
- [ ] BC6 `confirmed` is false exactly for a gap that the newest used balance opened. `kind` is `equal` without gaps,
      `mismatch` with at least one confirmed gap, and else `unconfirmed`. Fewer than two used balances give `unknown`
      with `too-few-balances`, never `equal`.
- [ ] BC7 `compareBalances` throws `RangeError` in each case of §Wrong input. It does not change its input, and the order
      of `balances` and `records` has no effect on the result.
- [ ] BC8 `balanceCheckRules` gives each result of §Rules from the config: a bank without a profile, a profile without
      `balance_type`, one without `balance_check`, `includes_pending` true, and the rules with both values of `sign`,
      with and without `balance_check_from`.
- [ ] BC9 `checkBalances` returns one result per configured account, in config order, and an empty list without accounts.
      For an account without rules it makes no store call. For every other one without a failure it reads the balances,
      the imported day and the records once each, in that order. It never calls `commit`, and the stored data is the
      same before and after.
- [ ] BC10 With a store that holds records, a state and balances in the forms of `src/ingest`, `checkBalances` gives the
      result of `compareBalances` for the same data. Pending and vanished records have no effect on it.
- [ ] BC11 Each fault in a stored balance (a missing or extra key, another account, an amount that is not `Money`, an
      empty type, a wrong date, a wrong `rawRef`, a number that occurs twice) and a wrong `rawRef` of a booked record
      give `stored-invalid` for that account. An error or a rejection of each of the three reads, and an amount out of
      range, give the code in the table of §Reading the stored data. The other accounts get their normal result.
- [ ] BC12 `checkBalances` never rejects and writes nothing to `console`. With distinctive markers in the text of a
      stored balance, a record and a store rejection, no `error` or `unknown` result and no message of a `RangeError`
      holds a marker.

## Before first use
- With each bank that gets `balance_check`, once the check is built: check whether the bank gives a balance as of an earlier
  day without a reference date. That would cause false gaps [?] (`src/reconcile/SPEC.md` § Open questions). Needs a person with
  a real bank connection.

## Progress / hand-off (written by /end-session)
- **Phase and state:** merge gate: status written as merged
- **Done:** § Balance check of `src/reconcile/SPEC.md` with BC1 to BC12, invariants, 18 examples, config options, follow-up tasks
  and open questions; `src/reconcile/CLAUDE.md`; references in four other specs; one fact placeholder. Repaired after round 1:
  the property about a new response (S5) with example B18; and, for S6, the import rule of alerts, the export lists of
  `src/ingest` and a line in `src/actual-sync/SPEC.md` that this check made wrong. Repaired after round 2, all for S6: the line
  on an entry moved to before `start_date` and two more lines in `src/actual-sync/SPEC.md` that gave the comparison with Actual
  to reconcile; the sign of `AccountBalance.amount` in `src/core/SPEC.md`, which now says "as delivered"; and the follow-up
  tasks name the code comment to correct and say that no approved config test changes. Commits: `T085: hand-off spec`.
- **Next step:** the spec gate. After the merge: T086, and the five `Follow-up task:` lines of `src/reconcile/SPEC.md`
  § Out of scope, in their order. The fact can be checked with `pnpm task facts enable_banking.balance_semantics`.
- **Failing checks:** none (`pnpm check:fast`: types pass, no affected test; `pnpm public:check` passes; the tests of `src/facts`
  passed in the first session, and `data/facts.json` was not changed by hand after it).
  `pnpm check` was not run by hand. The examples were worked out by hand, not run.
- **Files changed:** `src/reconcile/SPEC.md`, `src/reconcile/CLAUDE.md`, `src/ingest/SPEC.md`, `src/import-command/SPEC.md`,
  `src/push-command/SPEC.md`, `src/actual-sync/SPEC.md`, `src/core/SPEC.md`, `data/facts.json`, `docs/STATUS.md`, this file.

## Decisions and assumptions (with labels)
- Spec first, because the SPEC of this module is a draft. The two parts of the module are separate spec tasks, so that each stays
  within 12 criteria. The tasks that build them are written after the specs are approved, because the specs decide which
  config fields and functions are needed. [U]
- The risk is money: the check adds and compares amounts. [U]

Read from the specs and the code, to keep:
- One balance is stored per account and day: that of the latest fetch of the day. It is stored under the day of the attempt, and
  has the type that the profile names in `balance_type`, the bank's own reference date or null, and a `rawRef`. [V]
- The first import covers a limited window, and no opening balance is stored. The sum of all stored records is therefore not the
  balance of the account. [V]
- A stored record has no import day. Its `rawRef` names the response that its stored version came from; a delivery that changes
  nothing leaves it as it is. [V]
- The user enters the starting balance in Actual, and the app never writes a balance (ADR 0014). A run of the push returns
  `actualBalance`, which is not stored. [V]
- `src/reconcile/CLAUDE.md` does not allow an import of `src/ingest`, but `src/ingest/SPEC.md` names reconcile as a reader of
  `storedRecords`. [V]

Decided in the spec phase (no interview; each is the recommended answer):
- The proposals below are adopted, with the additions here. [U]
- Records are ordered against balances by the number in `rawRef`, not by booking date. A booked record keeps the `rawRef` of
  the response that first delivered it as booked [V] (read in `src/ingest/plan.ts`), so late records need no special rule. [U]
- A balance is left out, not guessed, when no transactions are imported for its day, when its reference date is before the
  booking date of a record already delivered, or when it is older than the first import of the records. [U]
- A gap opened by the newest balance is `unconfirmed`, because the record can still arrive with the next fetch. A later step
  that is the opposite of one gap, or of a run of gaps, solves it. [U]
- The first rule needs `importedTo` of the fetch state. Only ingest may read that state, so a follow-up task adds a small
  function that reads it, `storedImportedTo`. [U]
- A balance that includes pending items is `unknown`: the store does not keep when an item was first seen as pending. [V]
- The sign is turned round in the check and not in the adapter, so balances that are already stored are read right too. [U]
- `accounts[].balance_check_from` is added to the proposals: the way to start again after an old gap that was looked into. [U]
- The command is its own module, because it reads secrets and `src/reconcile` must not. Amounts and days are shown only with an
  option that needs a terminal. [U]
- Comparing Actual's balance with the bank's is a follow-up task: a push returns it, and it is not stored. [U]
- 12 criteria, so no split. The examples and properties were worked out by hand; no code was run on them. [U]
- After round 1 of the spec gate: the property about a new response is limited to inputs without a balance after `importedTo`,
  and example B18 shows the other case. Rule 2 itself stays: a balance that was left out is used once its day is imported. [U]
- Alerts may import `checkBalances`; its spec task changes the import rule in `src/alerts/CLAUDE.md`, not this task, because
  that module has no approved spec yet. [U]
- The ninth export of `src/ingest` changes two approved export lists (D23, D28). The follow-up task names them, as T067 to T069
  did, so its tests phase may change exactly those. [U]
- After round 2: `src/core/SPEC.md` said that a negative balance means a debt, but the adapter keeps the sign as delivered [V]
  (its criterion A24) and nothing in the code reads the sign of a stored balance [V]. So the core text was wrong, not the
  setting `sign`. The SPEC is corrected here; the same comment in `src/core/types.ts` is code, so the follow-up task that builds
  the check corrects it. This replaces the proposal below that `AccountBalance` defines the sign. [U]
- ADR 0014 says that Actual's balance is read back for reconcile. It stays as it is: the comparison is a follow-up task that
  the SPEC of reconcile names. [U]
- New fact placeholder `enable_banking.balance_semantics` [?]. It blocks nothing.

What the task proposed for the spec phase:
- What is compared. Proposed: the change between two saved balances of an account, against the sum of the records that belong
  between them. An account with fewer than two saved balances gets an outcome that says so; it is never reported as equal. [U]
- Which records belong between two balances, when a record is booked on the day of a balance or arrives late with an earlier
  booking date. Proposed: a rule that uses only stored data, with an example for each of these cases, and no mismatch reported
  while the stored data cannot tell. [U]
- Whether a balance includes pending items. This follows from the balance type and can differ by bank [?]. Proposed: an optional
  profile setting; without it the outcome is "unknown", not a guess. The spec describes the field, and a follow-up task of the
  module `config` adds it. [U]
- Card accounts whose balance has another sign, or is an available amount that includes a credit limit [?]. Proposed: `AccountBalance`
  already defines the sign (negative means that the account owes money), so a bank that delivers it otherwise needs a profile
  setting too. A credit limit that does not change has no effect on a difference between two balances. [U]
- The tolerance. Proposed: `alerts.balance_mismatch_tolerance_ore`, where a difference equal to the tolerance is not a mismatch. [U]
- A mismatch that later solves itself, or stays forever after one missing record. Proposed: the result names the days between
  which the difference arose, so that one old gap does not hide a new one. [U]
- The import of `storedRecords`. Proposed: allow only `storedRecords` and types of `src/ingest`, as the push command does, so that
  the check of a stored record exists once. [U]
- What runs the check. Proposed: a separate small command that only reads the store, contacts no bank and opens no port; its
  output rules follow those of the import command (no amounts), and the spec says how the user of the app can see the
  difference itself. [U]
