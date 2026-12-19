# Plan: T050 Actual sync: implement the push run

Spec: `src/actual-sync/SPEC.md` § Connection, with C1 to C17, § Invariants (Connection) and Y1 to Y10. All
changes are in `src/actual-sync/`. The types in `types.ts` already match the SPEC and do not change.

State before the work: 189 of the 355 tests in `src/actual-sync` fail, all on the stub of `runPush`. All other
tests pass, and so do `pnpm typecheck`, `pnpm lint` and `pnpm format:check` [V: run 2026-12-19].

`pnpm check:fast` stays red until step 3, because the tests for all steps are already there. After steps 1
and 2, run `pnpm typecheck`, `pnpm lint` and the tests the step names.

## Steps (at most 7)

1. **Arguments and nothing to do**: `run.ts` (new), `index.ts`.
   - `runPush` is an `async` function, so that a wrong argument rejects and never throws at the call.
   - First read `mode` and `maxDeletes` into constants, before any `await`, and use only those afterwards. A
     caller that changes the options object during a run can then never turn a preview into a push.
   - Check `mode` as a plain `string` (`const mode: string = options.mode`); otherwise the linter is likely to
     call the second comparison unnecessary [L]. `maxDeletes` must pass `Number.isSafeInteger` and be 0 or
     more. The ids are distinct when a `Set` of them has as many members as there are accounts.
   - The `RangeError` messages are fixed texts that name the argument only: no id and no given value.
   - Without any `config.actual`: return at once with `unmapped` for every account and no client call.
   - `index.ts`: the stub, its `eslint-disable` lines and the `import type` block go; `runPush` becomes a
     re-export.

   Done when the tests named "C16 a wrong argument" and "C3" pass, and `push.boundaries.test.ts`.

2. **Client calls, opening and closing**: `client-calls.ts` (new), `run.ts`.
   - One internal wrapper makes every client call, `close` included. It gets the step, the account id or null,
     a function that makes the call, and a function that gives the count. It returns the value, or the
     `stopped` object with the step, account and error kind.
   - The call itself, reading its answer and counting are inside one `try`, so a throw before the promise, a
     rejection and an answer of the wrong form all give `unexpected`. The exception is not bound to a name.
   - Call the client as a method (`() => client.open()`), never as a detached function: the real client may
     use `this`.
   - The wrapper writes one log line after each call: a new object with exactly the four keys, and `count`
     null on failure. `log` is called in its own `try` with an empty, commented `catch`, and not awaited.
   - A second small helper runs the module's own code on client data (a synchronous function with a step and
     an account id) and turns an exception into `unexpected`, without a log line.
   - `run.ts`: `open`, then `accounts`, then `resolvePushTargets` in the second helper with step `accounts`.
     Everything between `open` and `close` goes through one of the two helpers and returns values, so `close`
     is always reached. Its error goes to `closeError` only.
   - `serverVersion`: null stays null; text passes only when it matches the SPEC's pattern. Check null first,
     because `RegExp.test(null)` tests the text "null". Do this inside the `open` call.
   - After a stop in `open` or `accounts`: `unmapped` for accounts without `config.actual`, `not-done` for all
     others, in input order.
   - Until step 3, every target gets `not-done`.

   Done when these pass: in `run.failures.test.ts` the tests for `open` and `accounts` (C8, C9) and "without
   any target" (C10), in `run.calls.test.ts` "mapped accounts but no target", and Y9.

3. **One account**: `run-account.ts` (new), `run.ts`.
   - `run.ts` goes through the input accounts in order and looks up each target in a `Map` by account id (not
     a plain object: an id can be `"__proto__"`). Accounts without a target are already in `issues`. The
     next account starts only when the previous one is finished. After a stop, each later target is `not-done`
     without any call.
   - `run-account.ts` handles one target and returns its outcome or the `stopped` object, in this order:
     1. `entries` (step `entries`).
     2. In the second helper, step `plan`: `planPush`. A `PushError` gives `invalid`. More deletes than
        `maxDeletes` gives `too-many-deletes`, in both modes. Any mode but push gives `planned`. An empty
        plan gives `done` with `actualBalance` of these entries, the plan's `pushedAfter` and `differences` 0.
        The order matters: a preview never adds up a balance, and an empty plan in a preview is `planned`.
     3. `create` once when there are creates, then each update, then each delete, one `await` at a time. The
        first failure returns.
     4. `sync`, then `entries` again with the step `read-back`.
     5. In the second helper, step `read-back`: leave out of `pushedAfter` the created ids without an entry
        in the read-back. Plan again with the same records, the read-back and that list. A `PushError` here
        gives `unexpected`. `differences` is the number of creates, updates and deletes of the new plan;
        `counts` and `kept` come from the first plan; `balance` is `actualBalance` of the read-back.
   - Only one place can write: the code after the `planned` return, reached only when the mode is exactly
     `"push"`.
   - No own arithmetic on amounts: balances come from `actualBalance`, and only counts are added here.

   Done when `pnpm test src/actual-sync` passes: 355 tests in 16 files.

4. **Full check**: no new files.
   - Read the three new files once more against § Order of a run, § Failures and § Logging and privacy: every
     client call goes through the wrapper, nothing is retried, and no id of a record, entry or Actual account
     and no exception text reaches a log line, `stopped`, `closeError` or `issues`.
   - Run `pnpm check`.

   Done when `pnpm check` passes, and the diff of this phase shows no change in tests, fixtures or helpers.

## Files to touch
- `src/actual-sync/run.ts` (new): `runPush`: arguments, opening, the loop over the accounts, closing.
- `src/actual-sync/run-account.ts` (new): one target, internal.
- `src/actual-sync/client-calls.ts` (new): the two helpers for calls, errors and log lines, internal.
- `src/actual-sync/index.ts`: the stub replaced by a re-export; the exported names stay the same.

## Acceptance criteria
- [ ] C1 exact exports, no package, `node:` built-in, network, disk, timer, clock or console: met by steps 1
      to 3, checked by `push.boundaries.test.ts`, and `run.types.test.ts` with `pnpm typecheck`
- [ ] C2 the calls of a push in order, one account after the other: met by step 3, checked by
      `run.calls.test.ts`
- [ ] C3 nothing mapped gives no client call: met by step 1, checked by `run.calls.test.ts`
- [ ] C4 every account once, in input order, and only targets are named: met by steps 2 and 3, checked by
      `run.calls.test.ts` and `run.properties.test.ts`
- [ ] C5 a preview only reads: met by step 3, checked by `run.calls.test.ts` and `run.properties.test.ts`
- [ ] C6 a `PushError` gives `invalid` and the others go on: met by step 3, checked by `run.calls.test.ts`
- [ ] C7 the delete limit: met by step 3, checked by `run.calls.test.ts`
- [ ] C8 an error result in any step stops the run: met by steps 2 and 3, checked by `run.failures.test.ts`
- [ ] C9 an exception gives `unexpected`: met by steps 2 and 3, checked by `run.failures.test.ts`
- [ ] C10 `close` exactly once, and its failure changes only `closeError`: met by step 2, checked by
      `run.failures.test.ts` and `run.properties.test.ts`
- [ ] C11 what a `done` account returns: met by step 3, checked by `run.outcome.test.ts`
- [ ] C12 a missing or changed entry at read-back: met by step 3, checked by `run.outcome.test.ts`
- [ ] C13 an empty plan is `done` after one read: met by step 3, checked by `run.calls.test.ts`
- [ ] C14 one log line per client call: met by step 2, checked by `run.log.test.ts`
- [ ] C15 no private content in logs or errors, and the form of `serverVersion`: met by steps 2 and 3, checked
      by `run.log.test.ts`
- [ ] C16 wrong arguments reject with `RangeError`, no input is changed: met by steps 1 and 3, checked by
      `run.arguments.test.ts`
- [ ] C17 examples Y1 to Y10 pass and fixtures are marked: met by step 3, checked by `run.examples.test.ts` and
      `pnpm fixtures:check`

## Risks
- An exception between `open` and `close` outside the two helpers would skip `close` and leave an unencrypted
  budget copy on disk: all work on client data goes through them, and step 4 checks this by reading. The
  tests cover a failure in every call, but not every possible wrong answer of a client. [L]
- A write in preview mode: one place that writes, after the `planned` return, with the mode read once. The
  preview invariant covers mixed input. [L]
- Saving an id in `pushed` whose entry does not exist would hide a purchase for good: the list is made from
  the read-back (C12, and the "interrupted" invariant). [L]
- Two accounts mapped to the same Actual account are not refused by `runPush`; the SPEC leaves that check to
  the config task. Do not add one here.
- `push.boundaries.test.ts` searches the code for words such as `process`, `crypto`, `console` and `fetch(`,
  also in names and strings (comments are removed). Do not use them as names. [V: read 2026-12-19]
- Nothing here calls the real library. The open `actual.api.*` facts [?] concern the client task only.

## Open questions
None

## Check commands
- `pnpm typecheck`, `pnpm lint` and the step's tests after steps 1 and 2
  (`pnpm test src/actual-sync/<file> -t "<name>"`)
- pnpm check:fast after step 3; pnpm check before /end-session
