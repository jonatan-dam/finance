---
id: T049
title: "Actual sync: server connection (spec)"
module: actual-sync
type: spec-only
risk: security
spec: src/actual-sync/SPEC.md#connection
allow_deps: false
paths: []
created: 2026-12-19
---
## Goal
Write the Connection section of `src/actual-sync/SPEC.md`: how the app talks to the user's self-hosted Actual
server through `@actual-app/api`. The spec defines how it connects with the API key, reads accounts and
entries, carries out a `PushPlan`, reads the balances back and closes the connection again. It also settles
where the API's unencrypted local budget copy may live and when it is removed, what happens on errors, an
interrupted push or a version mismatch, and what may be logged. No code.

Not in this task:
- Code, and adding `@actual-app/api` to `package.json`: the implementation task.
- The config fields `accounts[].actual.account_id` and `.start_date`: a follow-up config task.
- Storing the `pushed` list, and wiring fetch, store and push together.

## Acceptance criteria (copied from the approved SPEC section)
Copied from `src/actual-sync/SPEC.md` § Acceptance criteria › Connection (T049); awaiting the spec gate.
Tests use a fake `ActualClient` that keeps synthetic entries in memory and records its calls.

- [ ] C1 `index.ts` exports exactly the names in §Push and §Connection; the only new runtime export is
      `runPush`. No source file of the module imports a package or a `node:` built-in, or uses the network,
      disk, a timer, a clock or the console. (The client task widens this for its own file.)
- [ ] C2 A push of one account with creates, updates and deletes calls, in this order: `open`, `accounts`,
      `entries`, one `create` with the plan's whole list, each `update`, each `remove`, `sync`, `entries`,
      `close`. An empty list gives no call. A second account starts only after the first one's read-back.
- [ ] C3 When no account has `config.actual`, also for an empty list of accounts, no client call is made and
      every account has the issue `unmapped`.
- [ ] C4 Every input account appears exactly once in `issues` or `accounts`, each in input order. Issues do
      not stop other accounts, and no call names an Actual account that is not a target.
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
      outcomes stay.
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
- [ ] C16 `maxDeletes` −1, 1.5 and NaN, and two accounts with the same `config.id`, each reject with
      `RangeError` and no client call. The message holds no id. No other input makes `runPush` reject, and no
      input is changed.
- [ ] C17 Every Connection example in the SPEC passes as a test; every fixture carries `"_synthetic": true`.

## Progress / hand-off (written by /end-session)
- **Phase and state:** spec phase done; waiting for the spec gate.
- **Done:** § Connection of the SPEC (C1 to C17, invariants, examples Y1 to Y10, config options), ADR 0015
  (proposed), module rules and six placeholder facts (commit "T049: hand-off spec").
- **Next step:** `pnpm task approve T049 spec` or `pnpm task reject T049 spec "<reason>"`. Then create the
  follow-up tasks listed under Decisions, and check the six facts before the client spec.
- **Failing checks:** `pnpm format:check` reported a permission error on a placeholder file that the session's
  sandbox creates (`.mcp.json`), and nothing else in the part of the output that was read. `pnpm test`,
  `public:check` and `secrets:scan` pass. Type check, lint and the full `pnpm check` were not run.
- **Files changed:** `src/actual-sync/SPEC.md`, `src/actual-sync/CLAUDE.md`,
  `docs/adr/0015-actual-client-and-budget-copy.md`, `data/facts.json`, `docs/STATUS.md`, this file.

## Decisions and assumptions (with labels)
Assumptions made when the task was created:
- Risk is `security`: the task covers the API key, network access and an unencrypted budget copy on disk.
  Amounts pass through unchanged; their rules are already settled in § Push. [U]
- `allow_deps: false`: this task writes no code. The implementation task needs `allow_deps: true` and must
  amend `push.boundaries.test.ts` in its own tests phase. [L]

Questions the spec has to settle:
- Local budget copy: `@actual-app/api` keeps an unencrypted copy under `dataDir`, and shutdown does not
  delete it [V] (fact `actual.api.local_budget_copy`). ADR 0003 lets only `src/store` write to disk, so the
  spec needs a decision here, probably a new ADR. [L]
- Creating entries: `addTransactions` does no matching, while `importTransactions` can merge a new entry into
  a hand-typed one, which would break P10 [V] (fact `actual.api.import_matching`).
- Record ids: no length limit on `imported_id` was found in the source [V] (fact `actual.api.imported_id`),
  but very long ids are untested [?]. If they do not fit, a shorter form is needed, which also affects § Push.
- Versions: the API does not compare its version with the server's, but refuses an incompatible budget file
  with `out-of-sync-migrations` [V] (fact `actual.api.version_compatibility`). The last open question about
  this in the SPEC still says unknown and should be updated.
- The order in which creates, updates and deletes are carried out, and what the caller gets back when only
  some of them succeeded. `pushedAfter` is saved only after all have succeeded (§ Push).
- Whether the user's Actual rules also run on an update. [?]
- Budgets with end-to-end encryption: whether they are supported, and how the extra password is handled. [?]

Settled in the spec phase (2026-12-19; owner decisions from the interview, lasting ones in ADR 0015):
- Split: T049 specifies the run against the `ActualClient` interface, tested with a fake. The client that
  wraps `@actual-app/api`, with the folder for the budget copy, is a follow-up spec task.
- Budget copy: a new private folder per run in a configured directory, deleted afterwards. The client file
  may create and delete it, which amends ADR 0003.
- End-to-end encrypted budgets are supported through an optional secret reference.
- Bad data skips one account. A failed client call stops the run, with no retry.
- Versions are never compared; the server's version is reported, and a budget that does not open stops the run.
- A preview mode that writes nothing, and a configured limit on deletes per account.

Settled by the spec-writer, for the owner to check at the gate:
- 17 criteria after the split: they describe one function, and most cover a single failure case. [U]
- Each account is read, written, synced and read back before the next one starts, so a later failure does not
  undo an earlier account's result. Creates go first, deletes last. [U]
- The returned `pushed` list leaves out created ids that are missing at read-back, so that they are created
  again instead of being taken for entries the user deleted. [U]
- P13 is amended: the export list grows by the names in § Connection.

Still open, as placeholder facts, needed only for the client task: `actual.api.api_key_login`,
`actual.api.sync_behaviour`, `actual.api.error_codes`, `actual.api.console_output`,
`actual.api.node_runtime` and `actual.api.rules_on_update` [?]. Very long record ids are still untested [?].

Follow-up tasks to create:
- "Actual sync: implement the push run" (feature, no new dependency; its tests phase amends the export list in
  `push.boundaries.test.ts`).
- "Actual sync: library client and work folder (spec)", after the facts are checked.
- "Config: Actual account mapping and run settings".
