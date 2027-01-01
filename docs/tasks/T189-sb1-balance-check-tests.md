---
id: T189
title: "Tests only: the balance check on the SB1 route"
module: reconcile
type: tests-only
risk: money
spec: src/reconcile/SPEC.md#sb1-balance-check
allow_deps: false
depends_on: [T186, T187]
paths: []
created: 2026-12-30
source: roadmap G10
---
## Goal
New tests show that an account at a bank with the adapter `sb1` is checked like one at the aggregator, as `src/reconcile/SPEC.md` § Balance check on the SB1 route describes (T187). Part of them run the import command (T186)
and then the check command on one store file, which no approved test does for this route. The others run `compareBalances`, `compareWithActual` and `balanceCheckRules` on the examples for lags, signs and settings, because
the user of the app reads the results of a trial by these. The bank is a fake, the clock is fixed, and all data is synthetic.

Not in this task:
- A change to code of the app or to a SPEC. When a test shows that the code does something else than the section says, stop and report it: the repair is a task of its own.
- A change to an approved test or to an existing fixture. Helpers in `tests/helpers/` may be added, and existing ones reused.
- The entry files (`main.ts`), started processes, the consent command, the push command and a real Actual server. BV2 calls the pure function only.
- Another rule for lags in a row, credit cards, and balances that include pending items (§ Out of scope on the SB1 route).

## Acceptance criteria (copied from the approved SPEC section)
Copied from § Acceptance criteria on the SB1 route. In BV5 to BV8 a day is a day with one import, `acc` is one account at an SB1 bank with a booked item in the first answer, every other change of its balance is explained by an
item unless stated, and "own profile" is the synthetic one of § Settings. Q1 to Q16 are in § Synthetic examples on the SB1 route, and the invariants in § Invariants on the SB1 route.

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
- [ ] BV9 **Invariants.** Property tests check every invariant below.

## Progress / hand-off (written by /end-session)
- **Phase and state:** merge gate: status written as merged
- **Done:** tests for BV1 to BV9 (commit "T189: hand-off tests"). Every test passes on the present code, so no repair task is needed. No code, SPEC, approved test or existing fixture changed.
- **Next step:** the tests gate.
- **Failing checks:** none. `pnpm typecheck`, `pnpm fixtures:check`, `pnpm public:check` and `pnpm secrets:scan` pass; lint and all other tests ran as part of the proof. `pnpm format:check` reports only a placeholder file of the AI sandbox that it cannot read.

Files changed, besides this file and `docs/STATUS.md`:

- `src/reconcile/sb1-route.examples.test.ts`: BV1 (Q1 to Q13, one test per stage) and BV2 (Q14 to Q16, one test per stage, and the balance check of Q16).
- `src/reconcile/sb1-route.properties.test.ts`: BV3 (both rules on days) and BV9 (one property for each of the four invariants).
- `src/reconcile/sb1-route.settings.test.ts`: BV4 (rows 1 to 5 of § Settings, both names of the balance, no store call for the rows that give `unknown`).
- `src/reconcile/sb1-route.commands.test.ts`: BV5 to BV8 (the import command and then the check command on one store).
- Helpers: `tests/helpers/reconcile-sb1.ts` (examples, own profile) and `tests/helpers/sb1-balance-chain.ts` (one account at a fake SB1 bank, one import a day).
- Fixtures: `fixtures/reconcile/sb1-lag-examples.json` (Q1 to Q13) and `fixtures/reconcile/sb1-push-examples.json` (Q14 to Q16). Q11, Q12 and Q14 have more than one case, so their parts have a letter.

Proof: 71 tests in 4 files pass on the existing code. Shown to fail: 0 on the stubs, 71 on 26 deliberate faults, 0 by the type check only. Not checked (names that existed before): 0. Slow (over 1 s): none.

## Decisions and assumptions (with labels)
- The criteria describe what the present code does, so the tests should pass on the code as it is. `pnpm test:prove` then needs a deliberate fault for each new test file. [U]
- `module: reconcile`, because its section is under test. The tests of BV5 to BV8 call both commands through `tests/helpers/`, as the chain tests of T101 do. The module rules on imports are read as rules for code of the app. The
  tests phase chooses the directory of these tests. [U]
- `tests/helpers/import-command-sb1.ts` has a fake SB1 bank and a store with a stored access, and `tests/helpers/check-command.ts` runs the check command. Both build on the setup of `tests/helpers/consent-give.ts`, so one config
  and one store can serve both. [L] (read there, not tried)
- The repository's own facts have an unknown login scope and row limit, so an import on this route needs a synthetic facts file, as in the tests of T186. [V] (read in `data/facts.json`)
- The stored access is put in the store by the test before the first import. After that only the import writes to the store. [U]
- `risk: money`, because the tests are about amounts and balances. They need no new storage or network code. [U]
- The lines that call this a follow-up task (`src/reconcile/SPEC.md` § Out of scope on the SB1 route, `src/adapters/sb1/SPEC.md` § Out of scope) stay as they are, because a tests-only task changes no SPEC. The next spec phase of
  each module brings them up to date. [U]
- No other task is planned with this one. The two spec follow-ups in `src/ingest/SPEC.md` § Out of scope of an incomplete answer are recommended there only when the first imports show the need, and one of them adds a stored field
  on which the user of the app decides. Credit cards wait for the fact `sb1.personal_client.api.card_transactions` [?]. [V] (read there)
- The warning before a new login is decided for this route by the functions that exist (`readBankConsent`, `consentAlerts`). Sending it belongs to roadmap G5 (T161 to T163, then the alert command), so no task here repeats it. [L]
- No new dependency, config option, fact, outside host or listening port. [U]
- The tests of BV5 to BV8 are in `src/reconcile`, beside the other tests of the section, and reach the commands only through `tests/helpers/`. [U]
- The fixtures give the whole result of a stage. What a row of the SPEC does not name (days, counts, the state of a gap) follows from §Which balances are used and §Gaps. [U]
