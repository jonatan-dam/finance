---
id: T101
title: "Tests only: import, balance check and push run one after the other on the same store, with synthetic data"
module: push-command
type: tests-only
risk: money
spec: src/push-command/SPEC.md#stored-records-t084
allow_deps: false
paths: []
created: 2026-12-27
---
## Goal
New tests run the import command, the check command and the push command one after the other, with one config and one store file, as
the user of the app will do. Today the tests of the check and push commands fill the store themselves, so no test shows that what the
import command stores is what the other two read. The bank and the Actual server are fakes, the clock is fixed, and all data is synthetic.

Each command is called through its function (`runImportCommand`, `runCheckCommand`, `runPushCommand`). Each opens and closes the
store itself, and between two commands nothing but the commands writes to the store.

Not in this task:
- A change to code of the app or to a SPEC. If a test shows a fault in the code, stop and report it: the repair is a task of its own.
- A change to an approved test. Helpers in `tests/helpers/` may be added, and existing ones reused.
- The entry files (`main.ts`), started processes, the real Actual library, a real server, and the consent command.
- Commands that run at the same time.
- The rules of each command alone: they have their own tests.

## Acceptance criteria (copied from the approved SPEC section)
The SPECs do not change. These criteria combine what `src/import-command/SPEC.md`, `src/check-command/SPEC.md` and
`src/push-command/SPEC.md` already describe. "A round" is import, check and push in that order, without arguments unless stated. The
config has at least two accounts on the aggregator route, both mapped to Actual. The start date is before every record.

- [ ] CH1 Everything agrees: after rounds on two days, with booked records whose sum explains the change of each bank balance, every
      command gives 0. The check says `equal` for each account. The fake Actual server has exactly one new entry for each booked
      transaction that the fake bank delivered, in the Actual account of its own account and with the same amount in integer øre.
- [ ] CH2 Pending, then booked: a transaction that is pending in the first round and booked in the second has one entry after each
      round, with the same record id, and the second push creates no second entry for it.
- [ ] CH3 Repeated round: the same round again at the same time sends no request to the bank, and its push makes no `create`, `update`,
      `remove` or `sync` call. The records, balances, events and saved lists in the store and the entries in the fake Actual server
      are the same as before it, and the check prints the same lines.
- [ ] CH4 A transaction that the bank leaves out: the bank balance of one account changes by more than its delivered records explain.
      Once a later balance confirms the gap, the check says `mismatch` for that account only and gives 2. With `--show-amounts` on a
      terminal the difference is exactly the missing amount. The push in the same round still gives 0 and pushes the stored records.
- [ ] CH5 A failed fetch: in the second round the transactions of one account cannot be fetched. The import gives 2. The push leaves that
      account's earlier entries as they are and pushes the new records of the other account. After a third round without failures the
      entries are the same as when no fetch had failed (apart from the ids that the fake server gives).
- [ ] CH6 Transfer: with the config section `reconcile`, a transfer between the two accounts that arrives through the import gives
      `transfers: matched, pairs 1, ambiguous groups 0`. The push creates both entries, each in its own Actual account.
- [ ] CH7 Who writes what: the check changes no row of the store. The push changes only the saved lists, and with `--preview` nothing,
      also not in the fake Actual server. The import changes no saved list.
- [ ] CH8 No line of the three commands without `--show-amounts` or `--show-transfers` holds a marker from the amounts, descriptions,
      bank ids of accounts or transactions, Actual account ids or secrets of the chain. Every new fixture carries `"_synthetic": true`,
      and the new test files remove their temporary directories.

## Progress / hand-off (written by /end-session)
- **Phase and state:** tests, done. The nine new tests pass on the existing code; no fault of the app was found.
- **Done:** commit "T101: hand-off tests". No code of the app, SPEC, approved test, `index.ts` or `types.ts` was changed.
  - `src/push-command/push-command.chain.test.ts`: CH1 to CH8, one test each and two for CH5.
  - `tests/helpers/chain.ts`: the one config, the fake bank, one function per command, and what the store and the fake Actual server
    hold afterwards. The lines of every command without an option that shows amounts or transfers are checked for markers here (CH8).
  - `fixtures/push-command/chain.json`: two accounts and three days, `"_synthetic": true`.
- Proof: 9 tests in 1 files pass on the existing code. Shown to fail: 0 on the stubs, 9 on 10 deliberate faults, 0 by the type check
  only. Not checked (names that existed before): 0. Slow (over 1 s): none.
- **Next step:** the tests gate.
- **Failing checks:** none from this task. In the AI sandbox nine tests of B11 and B14 (`src/actual-sync/create-client.*`) fail, as
  `docs/STATUS.md` describes. `pnpm typecheck`, `pnpm fixtures:check` and `pnpm public:check` pass.
- **Files changed:** `src/push-command/push-command.chain.test.ts`, `tests/helpers/chain.ts`, `fixtures/push-command/chain.json`,
  `docs/STATUS.md`, this file.

## Decisions and assumptions (with labels)
- The test stores the consent before the first command, because the consent command is not in this task. After that only the commands
  write to the store; the tests read it between commands. [U]
- CH3 compares the records, balances, events and saved lists after they are opened, not as encrypted bytes, since saving an equal list
  again may give other bytes. CH7 compares the rows byte for byte. [U]
- CH5 makes the fetch fail with a server error (status 500) and no retries; the balance of that account is still saved that day. Other
  kinds of failure are covered by the tests of the import command. [U]
- `module: push-command`, because the push is the last command of the chain and reads what the first one stored. No module owns the
  chain. The tests go in `src/push-command/`, since Vitest collects tests only from `src/` and `tests/golden/`. [U]
- The module rules say that nothing imports a command but its entry file and its tests. This is read as a rule for code of the app: the
  chain tests call the import and check commands through `tests/helpers/`, whose helpers for those commands import them already. [U]
- `risk: money`, because the tests are about amounts and balances. They need no new storage or network code. [U]
- The helpers of the import and check commands share one setup (`setUp` of `tests/helpers/consent-give.ts`). Those of the push command
  have another one, so the chain needs a small helper that adds the `actual` section, its secrets and the mapping. [V] (read there)
- The `configure` helpers of the import and check commands each write the whole config file. The chain writes one config once, with the
  balance type and `balance_check` of the profile set. [V] (read there)
- A gap that the newest balance opened is not confirmed, so CH4 needs at least three days with a saved balance. [V] (read in
  `src/reconcile/SPEC.md` BC6)
- The tests phase chooses the days and booking dates so that every balance needed is used by the check (`src/reconcile/SPEC.md`
  § Which balances are used). [U]
- The behaviour exists, so the tests should pass on the code as it is. `pnpm test:prove` then needs a deliberate fault for each changed
  test file. [U]
- No property tests: a few fixed rounds are enough here, and each command has its own property tests. [U]
- No new dependency, config option, fact, outside host or listening port. [U]
