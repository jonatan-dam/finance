---
id: T050
title: "Actual sync: implement the push run"
module: actual-sync
type: feature
risk: money
spec: src/actual-sync/SPEC.md#connection
allow_deps: false
paths: []
created: 2026-12-19
---
## Goal
Implement `runPush` from the Connection section of `src/actual-sync/SPEC.md` (specified in T049). One run
opens the budget through an injected `ActualClient`, plans each account with the existing push logic, carries
out the plan, reads the result back and always closes the client. Preview mode changes nothing, too many
deletes block only that account, and a failed client call stops the run. Tests use a fake client with
synthetic entries; nothing talks to a real Actual server yet.

Not in this task:
- The client that wraps `@actual-app/api`, with the API key, time limits and the folder for the budget copy:
  needs its own spec task, after the placeholder facts are checked.
- The config fields for the account mapping and the run settings: a follow-up config task. `runPush` takes
  its own input types, so it does not wait for it.
- Storing the `pushed` list, and wiring fetch, store and push together.

## Acceptance criteria (copied from the approved SPEC section)
Copied from `src/actual-sync/SPEC.md` § Acceptance criteria › Connection (T049, amended in T050); awaiting the
spec gate. Tests use a fake `ActualClient` that keeps synthetic entries in memory and records its calls.

- [ ] C1 `index.ts` exports exactly the names in §Push and §Connection; the only new runtime export is
      `runPush`. No source file of the module imports a package or a `node:` built-in, or uses the network,
      disk, a timer, a clock or the console. (The client task widens this for its own file.)
- [ ] C2 A push of one account with creates, updates and deletes calls, in this order: `open`, `accounts`,
      `entries`, one `create` with the plan's whole list, each `update`, each `remove`, `sync`, `entries`,
      `close`. An empty list gives no call. A second account starts only after the first one's read-back.
- [ ] C3 When no account has `config.actual`, also for an empty list of accounts, no client call is made and
      every account has the issue `unmapped`.
- [ ] C4 Every input account appears exactly once in `issues` or `accounts`, each in input order. Issues do
      not stop other accounts, and no call names an Actual account that is not a target. When accounts are
      mapped but none is a target, the calls are `open`, `accounts` and `close`, and `stopped` is null.
- [ ] C5 Preview calls only `open`, `accounts`, `entries` (once per target) and `close`. Each valid account
      within the delete limit is `planned`, with the counts and `kept` that a push would have had.
- [ ] C6 An account whose data gives a `PushError` is `invalid` with that error. It gets no write or `sync`
      call, and the other accounts are handled as usual.
- [ ] C7 With `maxDeletes` 2, a plan with 2 deletes is carried out. One with 3 gives `too-many-deletes` with
      the plan's counts and no write or `sync` call, in both modes, and the next account is handled. With 0,
      any delete gives it.
- [ ] C8 For each of `open`, `accounts`, `entries`, `create`, `update`, `remove`, `sync` and the read-back, an
      error result stops the run: `stopped` holds the step, the account (null for the first two) and the kind.
      No further call but `close` is made. The current and later accounts are `not-done`, and earlier
      outcomes stay. After a stop in `open` or `accounts`, accounts without `config.actual` have the issue
      `unmapped` and all others are `not-done`.
- [ ] C9 A client call that throws or rejects gives `unexpected` and otherwise behaves as C8. An exception
      while planning or adding up, for example a balance outside the safe range, does the same.
- [ ] C10 `close` is called exactly once after every `open`, also when `open` fails. If `close` fails or
      throws, `closeError` is set, and `stopped` and all outcomes are the same as with a working `close`.
- [ ] C11 A `done` account has the plan's `counts` and `kept`, and the balance of the entries from the
      read-back. When the read-back matches the plan, `pushed` is the plan's `pushedAfter` and `differences`
      is 0.
- [ ] C12 When a created entry is missing at read-back, its id is not in `pushed`, `differences` counts it, and
      the next run creates it. When a rule in the fake changes the amount of a created entry, its id is in
      `pushed` and `differences` is 1.
- [ ] C13 A target with an empty plan is `done` after one `entries` call, with no write or `sync` call. Its
      balance comes from that read and `differences` is 0.
- [ ] C14 `log` gets one entry per client call, in call order, with the step, account, count and error from
      §Logging and privacy, and no other key. An exception from `log` does not change the result.
- [ ] C15 With distinctive markers in record ids, descriptions, entry ids, Actual account ids and exception
      texts, no marker appears in a log entry, `stopped`, `closeError` or `issues`. `serverVersion` is
      returned for `"26.12.0"`, and is null for text with a space or line break, for 33 characters and for "".
- [ ] C16 `maxDeletes` −1, 1.5 and NaN, a `mode` other than the two (for example `"Push"`, `""` or
      undefined), and two accounts with the same `config.id`, each reject with `RangeError` and no client
      call, also when no account is mapped. The message holds no id and not the given mode. No other input
      of the declared types makes `runPush` reject, and no input is changed.
- [ ] C17 Every Connection example in the SPEC (Y1 to Y10) passes as a test; every fixture carries
      `"_synthetic": true`.

## Progress / hand-off (written by /end-session)
- **Phase and state:** implement phase done; all four plan steps are finished.
- **Done (implement phase):** "T050: arguments, client calls, opening and closing of a run" (steps 1 and 2) and
  "T050: plan, write and read back each account" (step 3). Step 4 was the read-through and `pnpm check`.
  No test, fixture or helper was changed.
- **Tests (approved at the tests gate):** C1 to C17 and the Connection invariants, in `src/actual-sync/` unless
  stated:
  - `push.boundaries.test.ts` (amended): C1, P13: the exported names; its static checks of imports, network,
    disk, timers, clock and console read every source file, so they cover the run too.
  - `run.types.test.ts`: C1: the Connection types and the signature of `runPush`.
  - `run.calls.test.ts`: C2 to C7 and C13: the calls and their order, issues, preview, invalid data, the
    delete limit, an empty plan.
  - `run.failures.test.ts`: C8, C9, C10: an error, a throw or a rejection in each step; `close`.
  - `run.outcome.test.ts`: C11, C12: counts, kept, pushed, balance and differences.
  - `run.log.test.ts`: C14, C15: log lines, privacy markers, `serverVersion`.
  - `run.arguments.test.ts`: C16: `RangeError`, unusual but allowed input, inputs unchanged.
  - `run.examples.test.ts`: C17: Y1 to Y10 from `fixtures/actual-sync/run-examples.json`.
  - `run.properties.test.ts`: the five Connection invariants, and C4/C8 for mixed input.
  - `tests/helpers/actual-run.ts`: the fake client and the builders.
- **Proof (tests phase):** 205 tests in 9 files pass with the throwaway implementation. Shown to fail: 189 on
  the stubs, 2 on 42 deliberate faults, 6 by the type check only. Not checked (names that existed before): 8.
- **Next step:** review of the branch against the SPEC and the plan.
- **Failing checks:** none. `pnpm check` passes, with all 355 tests in `src/actual-sync`.
- **Files changed (implement phase):** `src/actual-sync/run.ts`, `src/actual-sync/run-account.ts`,
  `src/actual-sync/client-calls.ts`, `src/actual-sync/index.ts`, `docs/STATUS.md`, this file.

## Decisions and assumptions (with labels)
Settled in the spec phase (2026-12-19, owner decisions from the interview):
- A `mode` that is neither `"push"` nor `"preview"` is refused with `RangeError` before any client call (C16).
- ADR 0015 is accepted. Its text now also says that an account without changes is done without a sync.
- Not split: 17 criteria. They describe one function, and most cover a single failure case. The tests phase
  may need a second session.

Settled by the spec-writer, for the owner to check at the gate:
- Apart from the changes listed here, the behaviour from T049 stands (C1 to C17, invariants, examples). [L]
- C4 and C8 now state what § Order of a run and § Failures already said or implied: the calls when no account
  is a target, and the outcomes after a stop in `open` or `accounts`. [L]
- A `PushError` at the read-back gives `unexpected`. It can only happen when the caller changes the records
  during the run. [L]
- `log` is synchronous; a promise that it returns is not awaited. [L]

Settled by the test-writer, for the owner to check at the gate:
- The test for a `PushError` at the read-back changes the records during the run. It accepts `unexpected` at
  `read-back`, and also `done` from an implementation that works on its own copy of the records. [L]
- The fake keeps an opened copy next to the server's budget, so a run that forgets `sync` is noticed. The
  invariants run both with changes sent by `sync` only and with changes sent at once. [L]
- C16 is also tested with `maxDeletes` Infinity and one above the largest safe integer, and with the modes
  null and `"push "`. These follow from § Order of a run, step 1. [L]

Settled by the planner:
- `mode` and `maxDeletes` are read once, before the first client call, so that a later change of the options
  object cannot turn a preview into a push. [L]
- An exception while the accounts from the client are matched to the config stops the run at step `accounts`
  with `unexpected`. The SPEC names no step for it; `close` still follows. [L]

Settled by the implementer:
- Plan steps 1 and 2 are one commit, because both build the frame of `run.ts`. The behaviour follows the plan
  without deviations. [L]

Assumptions made when the task was created:
- Risk is `money`: the run creates, changes and deletes entries with amounts and returns balances. The API
  key, network and disk belong to the client task. `security` would select the same phases [V]
  (`.claude/roles.json`).
- `allow_deps: false`: the run only uses the `ActualClient` interface, so `@actual-app/api` is not needed. [L]
- The tests phase has to amend the export list in `push.boundaries.test.ts`, because `runPush` becomes a new
  runtime export (C1, P13 as amended in T049). The implement phase must not touch that test. [L]
- The six open `actual.api.*` placeholder facts do not block this task (SPEC § Open questions). [L]
