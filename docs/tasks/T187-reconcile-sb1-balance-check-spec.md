---
id: T187
title: "Reconcile: balance check for accounts on the SB1 route (spec)"
module: reconcile
type: spec-only
risk: money
spec: src/reconcile/SPEC.md#sb1-balance-check
allow_deps: false
depends_on: [T186]
paths: []
created: 2026-12-30
source: roadmap G10
---
## Goal
Specify in `src/reconcile/SPEC.md` how the balance check (§ Balance check) treats an account at a bank with the adapter `sb1`, so that `pnpm finance:check` checks it like one at the aggregator. The follow-up line
"Balance check for accounts on the SB1 route" in `src/adapters/sb1/SPEC.md` § Out of scope asks for it: which balance and which sign the profile names, what the default is, and what happens with an item that the bank's
balance counts on a later day than the day on which it was performed. The new part gets the anchor `sb1-balance-check`. No code.

In scope:
- What the stored balances and records of this route look like to the check: the two names in `SB1_BALANCE_TYPES`, a `referenceDate` that is always null, a sign that is kept as delivered, and a `bookingDate` that is the
  day on which the item was performed.
- The profile: which `balance_type` and `balance_check` the user of the app sets, and what the check says for `profile: null` and for a profile without `balance_type` or without `balance_check`. `checkBank` fills in
  "balance" for the import, but `balanceCheckRules` reads the config, so the spec says whether these two may differ.
- While it is unknown which balance is the booked one, whether either includes pending items, and which sign a debt has (fact `sb1.personal_client.api.balance_fields`): the result stays `unknown`, and nothing is guessed.
- An item that is listed as booked before or after the balance counts it, worked through the rules of §Which records count for a balance, §Which balances are used and §Gaps. For each case the spec says whether the result
  is right, `unconfirmed`, or a confirmed gap that is solved later, and what the user of the app can do.
- The balance of an answer that was not complete: a reference to `src/ingest/SPEC.md` § Incomplete answer, What it means for the readers, and whether anything more is needed on this route.
- Whether the comparison after a push (`src/push-command/SPEC.md` §What is compared), which uses the same rules, needs a note too.
- Whether code has to change. If the present code already does all of this, the spec says so, and a `Follow-up task:` line asks for a tests-only task with the criteria, or says why no test is needed. If code has to change,
  the line names one code task with at most 12 criteria, the approved tests that change, invariants and synthetic examples.
- What the user of the app checks by hand before `balance_check` is set for such a bank, as a short list that the runbook can take over (T188).
- The follow-up line in `src/adapters/sb1/SPEC.md` § Out of scope, and the text there and in `src/reconcile/SPEC.md` that this part makes wrong.

Not in this task:
- Code and tests.
- Any change to what the check does for an account at the aggregator, or to which balance the import saves.
- A branch on a bank or an adapter in `src/reconcile`: bank behaviour comes from the profile only (ADR 0003), and the module may not import an adapter.
- Checking a balance that includes pending items, credit cards on this route, and loans.
- Marking in the store which answers were complete: a follow-up task of `src/ingest/SPEC.md` § Out of scope of an incomplete answer.

## Acceptance criteria (copied from the approved SPEC section)
From `src/reconcile/SPEC.md` § Balance check on the SB1 route, for the tests-only follow-up task. The settings, the examples Q1 to Q16, the invariants and the setup of BV5 to BV8 are there.

- [ ] BV1 **Lags.** Every row Q1 to Q13 gives the named results of `compareBalances` at each stage; the fixture carries `"_synthetic": true`.
- [ ] BV2 **After a push.** Every row Q14 to Q16 gives the named results of `compareWithActual`; the fixture carries `"_synthetic": true`.
- [ ] BV3 **Days.** With `referenceDate` null, any other `bookingDate` for records whose number is above the lowest one gives a deep-equal result of `compareBalances`. With an earlier `bookingDate` for a
      record with the lowest number, the balances used are the same or fewer, and each one left out has a number below that one.
- [ ] BV4 **Settings.** `balanceCheckRules` gives the result of each of the first five rows of §Settings, for a bank with the adapter `sb1` and for both names of the balance. For the rows that give `unknown`, `checkBalances` makes no
      store call.
- [ ] BV5 **Default, then a profile of its own.** After two days with `profile: null` the line is `acc: unknown, not-configured`. With the own profile, and without a new import, it is
      `acc: equal, compared 2, newer not compared 0, gaps 0`. The import of a third day adds only the new items, the ids of the stored records stay the same, and the line has `compared 3`. With the own profile without
      `balance_type` it is `acc: unknown, not-configured`.
- [ ] BV6 **The other balance.** After two days with the own profile, `balance_type` becomes `"availableBalance"`. The line is `acc: unknown, too-few-balances` before and after the import of the third day, and
      `acc: equal, compared 2, newer not compared 0, gaps 0` after that of the fourth, also when that balance is higher than `balance` by a constant amount.
- [ ] BV7 **Incomplete.** Two days are complete. The answer of the third day has errors and lacks an item that the balance includes: `acc: equal, compared 2, newer not compared 1, gaps 0`. The answer of the fourth day is complete
      and has the item: `acc: equal, compared 4, newer not compared 0, gaps 0`.
- [ ] BV8 **Pending, then booked.** An item is pending on the second day and booked on the third, with the same `date`. When `balance` has it from the third day on, the line is `equal` on both days. When `balance` has it from the
      second day on, it is `acc: unconfirmed, compared 2, newer not compared 0, gaps 1` and then `acc: equal, compared 3, newer not compared 0, gaps 0`.
- [ ] BV9 **Invariants.** Property tests check every invariant of § Invariants on the SB1 route.

## Progress / hand-off (written by /end-session)
- **Phase and state:** spec phase done; waits for the spec gate.
- **Done:** `src/reconcile/SPEC.md` § Balance check on the SB1 route (anchor `sb1-balance-check`): settings, the cases in which the balance and the list differ, incomplete answers, the comparison after a push, six
  checks by hand, BV1 to BV9, four invariants and the examples Q1 to Q16. No code has to change. Text of other places that this made wrong is corrected. Commit: `T187: hand-off spec`.
- **How the examples were found:** by calling the present `compareBalances` and `compareWithActual` with the synthetic numbers, without writing a file. BV5 to BV8 were worked out from the specs and not run.
- **Next step:** the spec gate; after the merge a new task "Tests only: the balance check on the SB1 route" (BV1 to BV9). T188 takes over the checks by hand.
- **Failing checks:** none. `pnpm check:fast` (no test is affected), `pnpm public:check` and `pnpm secrets:scan` pass. The full `pnpm check` was not run in this session.
- **Files changed:** `src/reconcile/SPEC.md`, `src/reconcile/CLAUDE.md`, `src/adapters/sb1/SPEC.md`, `src/push-command/SPEC.md`, `src/actual-sync/SPEC.md`, `docs/STATUS.md`, this file.

## Decisions and assumptions (with labels)
- It waits for T186, because both change `src/adapters/sb1/SPEC.md` § Out of scope, and T186 also changes the text of the check command on accounts that are not imported. [U]
- Recommended: the default profile stays without `balance_check`, so an account with `profile: null` is `unknown` with `not-configured`, as at the aggregator. The user of the app sets the two fields after a check by hand. [U]
- The check compares by the number of the stored response and not by the booking date, so a day of performance in place of a booking day probably needs no new rule. [L] (`src/reconcile/SPEC.md` §Which records count for a balance)
- The risk is money, because the result says whether amounts agree. [U]
- No new config option, fact or dependency is expected. If the spec phase finds that one of the owner's decisions is needed, it stops with an `OWNER:` line. [U]

Decided in the spec phase, in an unattended run; each choice is the recommended option:
- No code changes. The rules read stored records, balances and the profile, and none depends on the route. [L] (read in the code, and tried with the synthetic examples)
- The default profile stays without `balance_check`, and `"balance"` is the recommended `balance_type`, because the import saves it already. [U]
- The import and the check may differ about a missing `balance_type`: the default belongs to the adapter, which `src/reconcile` may not import. The check says `not-configured`, and no saved balance is lost. [U]
- When different items lag at two fetches in a row, the check gives a confirmed gap, although each lag is one fetch. The open question in `src/reconcile/SPEC.md` said otherwise and is corrected. [L] (tried with Q5 and Q6)
- The rules in §Gaps stay in spite of that. A change would also change the results at the aggregator, which this task excludes, and whether it happens is unknown [?]. A follow-up line names a spec task for when it does. [U]
- On this route the starting balance in Actual must include items that were performed before `start_date` and booked later, because their records are not pushed. This is a note in three specs, not a rule in code. [L] (Q14)
- Whether the balance includes pending items can only be seen by a trial of the setting, because no command shows a stored balance. During the trial the result is not relied on. [U]
- A tests-only follow-up is worth it: no approved test runs an import of this route and the check on one store. It has 9 criteria, so no split. [U]
- No new fact, config option, dependency or ADR. [U]

## Before first use
- By the user of the app, outside this repository, once a bank on this route is imported: the six steps of `src/reconcile/SPEC.md` § Checks by hand before the result is relied on.
