---
id: T076
title: "Store: named pipe as baseline, too large busy timeout, commit entries that are not objects"
module: store
type: bug
risk: security
spec: src/store/SPEC.md#scenarios
allow_deps: false
paths: []
created: 2026-12-25
---
## Goal
Close three small gaps in how `src/store` treats wrong input (`src/store/SPEC.md` § Scenarios, "Arguments" and "Baseline", and
§ Import data, "Arguments"). They were noted in T015 and T065 and left open:

1. A named pipe at the baseline path blocks the read for as long as nobody writes to it, so the planner page waits without an
   error. It must give `unreadable`, like everything else that is not a regular file.
2. `openStore` accepts a `busyTimeoutMs` that SQLite ignores. The store then does not wait for a lock at all, although the
   caller asked for a very long wait. Such a value must be refused.
3. `commit` already refuses a `putRaw`, a `putBalance` or an element of a record list that is not an object, but the SPEC does not say
   so and no test checks it.

Not in this task:
- Any change to the schema, the encryption, stored data or the exported types.
- Other values of the constants that callers pass (`src/planner-web/limits.ts`, `src/push-command`): they are far below the limit.
- A limit on how long a read of a regular file may take.
- Repair of a stored state that is not valid. Follow-up of ingest.

## Acceptance criteria (S4, S33 and IM6 are approved; the additions are marked)
- [ ] S4 `openStore` rejects with `RangeError`, and creates no file or directory, for: a relative path; a path with a `..`
      segment; a key of 31 or 33 bytes; a key that is not a `Uint8Array`; `busyTimeoutMs` −1, 1.5 or 2^53;
      `maxScenarioBytes` 0, −1 or 1.5. **Added:** also for `busyTimeoutMs` 2147483648, while 2147483647 is accepted.
- [ ] S33 A directory at the path, a symbolic link at the path (to a valid file, and dangling), and a file whose size is
      `maxBytes + 1` give `unreadable`. A file of exactly `maxBytes` is read. A file without read permission gives `unreadable`
      (POSIX only; skipped as root). **Added:** a named pipe at the path gives `unreadable` without waiting for a writer,
      and the pipe is still there afterwards (POSIX only).
- [ ] IM6 Each case under "Arguments" rejects with its error type, writes nothing, and its message holds no marker from an
      argument. With both a wrong argument and a document that cannot be written, the error is the `RangeError`. After
      `close()`, every call with valid arguments gives `storage`. No call writes to `console`. **Added under "Arguments":**
      `RangeError` for a `putRaw`, a `putBalance` or an element of `insertRecords` or `updateRecords` that is null or not an object, also
      when the element comes after a valid one.

## Progress / hand-off (written by /end-session)
- **Phase and state:** plan phase done; the plan is ready for the plan gate.
- **Done:** `docs/tasks/T076-plan.md`, 3 steps, no open questions (commit "T076: hand-off plan"). Before it, the spec ("T076: hand-off
  spec") and the tests ("T076: hand-off tests"):
  - `src/store/scenarios.arguments.test.ts`: S4, `busyTimeoutMs` 2147483648 and 2^53 − 1 are refused, 2147483647 is accepted.
  - `src/store/scenarios.repository.test.ts`: Scenarios example 15, as the last step of the examples in order.
  - `src/store/baseline.test.ts`: S33, a named pipe without a writer (also Baseline example 8), and one that holds valid JSON, from
    which nothing is read (§ Baseline, step 2).
  - `src/store/import-data.arguments.test.ts`: IM6, a `putRaw`, a `putBalance` or an element of a record list that is not an
    object, for elements alone and after a valid one; and with a state that cannot be written the error is still the `RangeError`.
  - `src/store/import-data.test.ts`: IM7, Import data example M10, as the last step of the examples in order.
  - `tests/helpers/files.ts`: `withUnwrittenPipe`, which frees a call that waits for a writer, so that the test fails by itself.
  - `src/store/types.ts`: only the comment of `busyTimeoutMs`, as in the SPEC.
- Proof: 220 tests in 5 files pass with the throwaway implementation. Shown to fail: 4 on the stubs, 31 on 6 deliberate faults, 0 by
  the type check only. Not checked (names that existed before): 185. Slow (over 1 s): none.
- **Next step:** implement phase: step 1 of the plan (`checkBusyTimeout` in `src/store/args.ts`, called in `src/store/open.ts`).
- **Failing checks:** `pnpm test`: 4 new tests fail until gaps 1 and 2 are closed (`busyTimeoutMs` 2147483648 and 2^53 − 1, Scenarios
  example 15, the pipe without a writer, which takes 5 s to fail). The 9 tests of B11 and B14 fail in the AI sandbox only.
- **Files changed:** in this phase `docs/tasks/T076-plan.md`, `docs/STATUS.md`, this file

## Decisions and assumptions (with labels)
Checked when the task was created, with throwaway scripts on this machine (Node 26.13.1, SQLite 3.54.1, 2026-12-25):
- `PRAGMA busy_timeout` takes 2147483647. For 2147483648 and more it keeps the value from before, without an error. So the
  earlier note that SQLite "may clamp" the value is not right. [V]
- Opening a named pipe with `O_RDONLY | O_NOFOLLOW` waits for a writer. With `O_NONBLOCK` it returns at once, and `isFile()` of its
  `stat` is false. [V]
- `prepareChanges` (`src/store/import-changes.ts`) already gives a `RangeError` for every case of gap 3. So the code does not
  change for it. [V] (read in the code)

Decided, so that no session has to ask:
- **Baseline.** Step 1 of § Baseline opens with `O_RDONLY | O_NOFOLLOW | O_NONBLOCK`, as `src/secret-refs` and the access-link
  file already do. Step 2 then refuses what is not a regular file. For a regular file the flag changes nothing. [L]
- **Busy timeout.** The value is refused, not cut to the limit: it is a constant of the caller, and rule 1 of "Arguments" refuses
  every other wrong one. The largest accepted value is 2147483647, a technical constant of SQLite and not config or a fact. The
  type `OpenStoreOptions` stays the same; its comment names the limit. [U]
- This refuses input that was accepted before. No caller passes such a value: the constants are 1000, and tests use at most
  that. [V]
- **Commit.** `null` counts as not an object. An array counts as an object here, and is then refused because its `number`, `day` or `id`
  is missing; the error is a `RangeError` either way. Elements of `appendEvents` are documents and may be any JSON value. [V] (read
  in the code)
- The message names the argument, never its value, as rule "Arguments" says. [V]

Decided in the spec phase:
- Three amended criteria, so the task is not split. No new invariant: "A commit either applies all its changes … or changes
  nothing" and "the source never writes" already cover the new cases. [U]
- No config option and no fact is added. [V]

For the tests phase:
- With today's code the test of the pipe would hang. It must fail by itself instead: give the read a time limit of its own, and
  when that has passed, open the pipe for reading and writing without blocking and close it, so that the waiting read ends and
  the test run is not held up. `src/store/access-link-file.test.ts` shows how a test makes a pipe.
- The tests of gap 3 pass on the code as it is, so the proof (`pnpm test:prove`) needs a deliberate fault for each.
- The existing tests of S4, S33 and IM6 stay as they are; only cases are added.

Decided in the tests phase:
- Scenarios 15 and Import data M10 are added as last steps to the tests that run the examples in order, so the names of those tests now
  end at row 15 and M10. No earlier step changed. [V]
- `undefined` as an element of a record list is tested as "not an object"; as `putRaw` or `putBalance` it means that the field is
  absent, so it is not tested there. [L]

Decided in the plan phase:
- The busy timeout gets a check of its own in `src/store/args.ts`. The shared check of non-negative integers stays as it is, because
  revisions and record positions use it and have no such limit. [U]

Decided when the task was created:
- Type is `bug`: gaps 1 and 2 are wrong behaviour of code that exists. [L]
- Risk is `security`, as for the other tasks of this module: it covers how the encrypted store and a private file are opened. [L]
- `allow_deps: false`: only `node:` built-ins are needed. [V]
- The task depends on no other task, no fact and no ADR change. [V]
