---
id: T111
title: "Push command: compare Actual's balance with the bank's balance (spec)"
module: push-command
type: spec-only
risk: money
spec: src/push-command/SPEC.md#push-command
allow_deps: false
depends_on: []
paths: []
created: 2026-12-27
source: roadmap G6
---
## Goal
Specify how a push of stored records compares the balance that it reads back from Actual with the bank's stored balance, and how it
reports the result for each account. `src/reconcile/SPEC.md` § Out of scope has this as a `Follow-up task:` line that asks for a spec
of its own. The balance check of `src/reconcile` reads only stored records, so it cannot see a transfer that counts twice in Actual or
an entry that is also part of the starting balance (`src/actual-sync/SPEC.md` § Open questions). This comparison can. No code.

In scope:
- A section in `src/push-command/SPEC.md` with the signatures, rules, output lines, effect on the exit code, failures, invariants,
  synthetic examples and at most 12 acceptance criteria.
- Which module holds the pure comparison and which one reads the stored balance, within the import rules of the modules.
- Which stored balance is used, and what is done with booked records that the store got after that balance. The rules that
  `src/reconcile/SPEC.md` § Balance check has for a usable balance, the sign of a debt, pending items and the tolerance are reused,
  not written a second time.
- Which part of `ActualBalance` is compared, what a wrong or missing starting balance looks like, and what entries typed in by hand,
  `kept` entries and an outcome other than `done` mean for the result. Also what `--preview` and `--records` do.
- When the result is unknown: it is always named as such, never as equal.
- § Out of scope, with a `Follow-up task:` line for each later piece of code, in the order in which they must be built.
- Small matching changes in `src/reconcile/SPEC.md`, `src/actual-sync/SPEC.md`, `src/check-command/SPEC.md` and `CLAUDE.md` files, only
  where they call this comparison a follow-up task or list who may import a module.

Not in this task:
- Code, tests, and any change to the rules or results of the balance check.
- Writing or correcting a balance or an entry in Actual, and proposing a correction (ADR 0014).
- Storing Actual's balance or the result, and an alert for it (roadmap G5).

## Acceptance criteria (copied from the approved SPEC section)
From `src/push-command/SPEC.md` § Balance in Actual (T111, not built yet). BA1 to BA7 are for the follow-up task in `src/reconcile`, BA8 to
BA12 for the one in `src/push-command`.

- [ ] BA1 `src/reconcile/index.ts` also exports exactly the seven types and three functions of §Balance in Actual, with these signatures.
      The module imports only what `src/reconcile/SPEC.md` §Privacy and imports allows, so nothing of `src/actual-sync`.
- [ ] BA2 Every row J1 to J20 below passes as a test of `compareWithActual`; the fixture carries `"_synthetic": true`.
- [ ] BA3 A balance that fails one of the five rules has no effect on the result: it is the same as without that balance. Each rule is tested
      on both sides of its limit, for rule 5 with `day` equal to `startDate` and one day before it. Without a usable balance the result is
      `unknown` with `no-usable-balance`, also when `cleared` is 0.
- [ ] BA4 A difference equal to the tolerance is `equal`, in either direction, and one øre more is not. It is then `mismatch` exactly when a
      second newest usable balance exists and its difference is above the tolerance too, whatever its size and sign, and else
      `unconfirmed`. `day` and `difference` are always those of the newest usable balance.
- [ ] BA5 `compareWithActual` throws `RangeError` in each case of "Wrong input", for the first group also when the result would be `unknown`.
      With `M` = `Number.MAX_SAFE_INTEGER`, one balance of 0 with number 1 and `cleared` 0, records with number 2, booking dates after the
      day of the balance and the amounts `M`, 1 and −1 give the difference `M` in any order; the amounts `M` and 1 throw in both orders.
      No message holds a value of the input, and the input is not changed.
- [ ] BA6 `readStoredBalances` gives the reason of `balanceCheckRules` without a store call when there are no rules. Else it reads the balances
      and the state once each, in that order, never the records, and gives them as `read`. Each fault in a stored balance that BC11 names
      and a state that is not valid give `stored-invalid`. An error and a rejection of each read give `storage`, and no further read
      follows a failure. It never rejects and never calls `commit`.
- [ ] BA7 `checkActualBalance` returns each `unknown` and `error` of `stored` unchanged. With `read`, it gives the result of `compareWithActual`
      for the booked records; pending and vanished ones, also with a wrong `rawRef`, have no effect. A wrong `rawRef` of a booked
      record gives `stored-invalid`, and an amount out of range `amount-out-of-range`. It never throws, and with distinctive markers in
      the records no `unknown` or `error` result holds one.
- [ ] BA8 A push of stored records prints, after all account lines, exactly one `balance of` line for each mapped account in config order, with the
      form of "Lines" for each of: the three kinds of a comparison, the three reasons, the three codes, and `not-pushed` for each of the
      six cases there. An account without `actual` has none. For each mapped account with rules the balances and the state are read once, before
      its records, and no import data is read after the client is made.
- [ ] BA9 With `--preview`, with `--records F` and with both, no line starts with `balance of`, `imports.balances` and `imports.state` are not
      called, and the output, calls, saved lists and exit code are the same with and without stored balances that would give a `mismatch`.
- [ ] BA10 `--show-amounts` is accepted once, in any place. Twice gives 1 and the new usage message. With `stdoutIsTerminal` false it
      gives 1 and only the terminal message, also with `--preview`, with `--records F` and with `FINANCE_CONFIG` unset. With it, the lines of
      `equal`, `mismatch` and `unconfirmed` have the day and the difference, for a positive, a negative and a zero difference; every other
      line and the exit code are the same as without it. `main.ts` with its stdout to a pipe refuses it with 1.
- [ ] BA11 When all else is in order, a `mismatch` and each code of `error` in one account give 2, and `equal`, `unconfirmed` and each `unknown`
      give 0. For the same stored records and the same fake, the client calls, the saved lists, `err` and the other lines are the same
      whatever the stored balances are, valid or not. The import data is the same before and after.
- [ ] BA12 The examples D11 to D21 pass as tests, with `"_synthetic": true` in every fixture. With distinctive markers in the stored balances and records,
      no line holds a marker without `--show-amounts`, and with it only the day and the difference are added. From `src/reconcile`
      the module imports no value but `readStoredBalances` and `checkActualBalance`.

## Progress / hand-off (written by /end-session)
- **Phase and state:** merge gate: status written as merged
- **Done:** § Balance in Actual of `src/push-command/SPEC.md` (signatures, rules, lines, exit code, BA1 to BA12, invariants, J1 to J20, D11 to
  D21, H15 and H16, two `Follow-up task:` lines, open questions, and the list of approved tests that the code will change), with the
  matching lines in three other specs and `src/push-command/CLAUDE.md`. Commit: `T111: hand-off spec`. After round 1 of the spec gate:
  `push-command.arguments.test.ts` (PS2) added to the approved tests that may change, and PS10 and the command's table in § Entry file to
  the list of changes. Second commit with the same subject.
- **Next step:** the spec gate. After the merge, tasks for the two `Follow-up task:` lines in `src/push-command/SPEC.md` § Out of scope, in their
  order: reconcile, then the push command.
- **Failing checks:** none (`pnpm check:fast` and `pnpm public:check` pass). `pnpm check` was not run.
- **Files changed:** `src/push-command/SPEC.md`, `src/push-command/CLAUDE.md`, `src/reconcile/SPEC.md`, `src/actual-sync/SPEC.md`,
  `src/check-command/SPEC.md`, `docs/STATUS.md`, this file.

## Before first use
- H15 and H16 of `src/push-command/SPEC.md` § Balance in Actual, once the command's part is built.

## Decisions and assumptions (with labels)
- A spec of its own comes first, as for the balance check (T085) and the check command (T090), because the line in
  `src/reconcile/SPEC.md` asks for it. The code follows in later tasks. [V: read 2026-12-27]
- ADR 0014 already says that Actual's balance is read back for reconcile, so this changes no accepted decision. If the spec phase finds
  that it does, that is a question for the owner. [L]
- Output for a log holds no amount and no day, as in the push and check commands. An option that shows the difference is refused when
  stdout is not a terminal. [U]
- No new config option is expected: the settings of the balance check are enough. [U]
- What a bank's balance type includes stays unknown until the settings say it (fact `enable_banking.balance_semantics`) [?]. An account
  without those settings gives an unknown result. [U]

Decided in the spec phase, without an interview:
- The comparison and the reading of the stored balances go in `src/reconcile`, which has the rules for them. It gets Actual's balance as an
  amount, so its ban on importing `src/actual-sync` stays. The push command gets one new import. [U]
- The bank's side is the newest usable stored balance plus the booked records with a higher number. The records are the ones that were
  pushed, and the balances are read before them, so an import at the same time gives no false difference. [U]
- One rule is added to the four of the balance check: a balance from before the account's start date is not used. [U]
- One usable balance is enough. A difference that only the newest balance shows, or that no second balance can confirm, is `unconfirmed`, so
  a bank whose list is one fetch behind its balance gives no false `mismatch`. [U]
- Only `cleared` is compared. A balance that includes pending items stays unknown, as in the balance check. [U]
- `--preview` and `--records` compare nothing and print no line: Actual was not brought up to date, or the records are a test input. [U]
- An account that is not `done` is `unknown, not-pushed`. Kept entries do not change the result, only the reader's explanation of it. [U]
- A `mismatch` or an `error` gives exit code 2, as in the check command; `unconfirmed` and `unknown` do not. So one approved result
  changes when the command's part is built: in CH4 of T101 the push of the third round gives 2 in place of 0, because the confirmed missing
  entry is now seen there too. [U]
- The usage message, the exports, the output of a push of stored records and the "two sources agree" property also change then. The
  SPEC section names each approved test. No approved criterion is changed or removed by this task itself. [U]
- The option is called `--show-amounts`, as in the check command. It shows the day and the difference, never a balance. [U]
- 12 criteria for two follow-up tasks (7 and 5), so this spec is not split. No ADR, new fact, dependency or config option, and no change to
  stored data. [U]
- J1 to J20 were computed with a small model of the rules in this session, outside the repository. [V] D11 to D21 were worked out by hand. [L]
- The first balances in the chain test's fixture do not fit the starting balances of its fake server, so its helper needs others: worked
  out from `fixtures/push-command/chain.json`. [L]
- After round 1 of the spec gate: the table of approved tests that may change now also has `push-command.arguments.test.ts` (PS2 has the usage
  message as literal text), and the list of changes names PS10 and the command's table in § Entry file. The other tests of the module
  were read or searched for the usage message, whole outputs, `PushCommandIo` and import lists: no further one was found. [L]
