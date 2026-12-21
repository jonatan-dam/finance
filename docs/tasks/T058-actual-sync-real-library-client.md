---
id: T058
title: "Actual sync: client with the real library"
module: actual-sync
type: feature
risk: security
spec: src/actual-sync/SPEC.md#library-calls
allow_deps: true
paths: []
created: 2026-12-21
---
## Goal
Implement the second part of "Library calls" in `src/actual-sync/SPEC.md` (B10, B11, B14, B15, B16 and B17): the program
that loads `@actual-app/api` only after replacing the global `fetch` and removing `flush` from `fs.promises.writeFile`
(`library-main.ts`, `library-write-file.ts`, ADR 0018), `create-client.ts`, and the export of `createActualClient` and
`ActualClientOptions` from `index.ts`. The task adds `@actual-app/api` 26.12.0 as a
dependency and holds the only tests that run the real library, against small servers on localhost and invented budgets,
within all limits of §Library process. It also adds tests for four points of T057 that had none (B16).

Not in this task:
- The config fields for the work directory, the account mapping and the run settings: a follow-up config task.
- The handler for stop signals, storing the `pushed` list, the push command with `--disable-sigusr1`, wiring fetch,
  store and push together, and the check by hand on a local test server.

## Acceptance criteria (copied from the approved SPEC section)
T058 implements B10, B11, B14, B15, B16 and B17 (B17 and the changes to B11, B14 and B15 after ADR 0018). B10, B11 and
B14 are the only tests with the real library. If one of them cannot be built or fails because of the library, the
implementation stops and asks. B1 to B9, B12, B13, L1 to L16 and M1 to M5 still hold. The tests with the real library,
and B17's test under the limits, run in `pnpm test`, `pnpm check` and CI, like every other test, each with its own
generous time limit. Their work directories are temporary directories outside the repository. A test program for B11,
B14 or B17 is started with `libraryStarter`, with the `readable` of `actualLibraryProgram()` plus the test program's own
directory and nothing else. A test program for B11 or B14 calls `removeFlush` with `node:fs` before it loads the library,
as `library-main.ts` does, and changes nothing else in `fs`. Data that a test creates carries `"_synthetic": true` where
it has a place for it.

Where these tests cannot run: the development sandbox of an AI session denies reading `*.sqlite` files, so B11 and B14
fail there [L, tried 2026-12-21]. The implementer then asks the owner to run those test files outside the sandbox, and
changes no test or setting for it. `pnpm test:prove` links `node_modules` in its copy to a path outside `readable`, so
B10, B11 and B14 are expected to show as not proven there [L]; `readable` is never widened for it.

- [ ] B10 The real library runs through `createActualClient`, within all limits of §Library process, against small
      servers on localhost. A server that refuses the key, with status 401 and the body
      `{"status": "error", "reason": "unauthorized"}`, gives `unauthorized`. One that redirects every request gives
      `redirected`, and the second server gets no request at all. A closed port gives `unreachable`. After `close`, only
      `actual-lock` is left in the work directory. The first two also show that the library uses the replaced `fetch`
      and that its native code loads.
- [ ] B11 The real library runs within the same limits on an invented budget that a test program creates in the work
      folder, without a server. In the library that `libraryCalls` gets, only `init`, `downloadBudget`, `getBudgets` and
      `sync` are replaced, because they need a server. `open` gives `ok`, and loading the budget that is already open
      changes nothing in what is read. `libraryCalls` creates entries with and without a payee, reads them back with the
      same date, amount, cleared status and `imported_id`, changes each of the three fields alone and together, and
      deletes one. It reads a closed account, a split, a transfer and a reconciled entry as in "Reading". An `imported_id`
      of 2000 characters with quotes, line feeds and letters outside ASCII comes back unchanged. Entries dated
      2005-01-03 and 2035-01-03 are read too. Creating an entry equal to a hand-typed one gives two entries.
- [ ] B14 The real library runs through `createActualClient`, within the same limits, against a server on localhost that
      accepts the key, lists one invented budget and hands out its file. A test program has made that file with the
      library, without a server. When its list of migrations does not fit the library, for example because of an unknown
      one that is older than the library's cutoff, `open` gives `incompatible`. The same file without that change does not
      give `incompatible` or `invalid-response`. After `close`, only `actual-lock` is left in the work directory. The
      test's zip of the budget file is written by a test helper, uncompressed, with the checksum from `node:zlib`; no
      package is added for it.
- [ ] B15 `index.ts` also exports `createActualClient` and the type `ActualClientOptions`, and nothing else new. The code
      is in the five files named in §Library calls; `create-client.ts` exports exactly `createActualClient` and
      `actualLibraryProgram`, `library-write-file.ts` exactly `FilePromises`, `withoutFlush` and `removeFlush`, and
      `library-main.ts` exports nothing. Only `library-main.ts` names `@actual-app/api`, no file imports
      `library-main.ts`, and loading `index.ts` loads neither. Only `library-main.ts` imports `library-write-file.ts`. Of
      these files, only `create-client.ts` and `library-main.ts` import built-ins: `create-client.ts` only `node:path`,
      `node:url` and `node:module`, and `library-main.ts` only `node:module` and `node:fs`. `actualLibraryProgram()`
      gives as `entry` the file `library-main.ts` of the module, and as `readable` exactly the module's directory and
      the repository's `node_modules`, in this order, absolute and normalised as in "The client". Every symbolic link in
      the two directories leads to a place in them. `package.json` has `@actual-app/api` at exactly `26.12.0` in
      `dependencies` and no other new dependency. `pnpm-workspace.yaml` still has `minimumReleaseAge` of at least
      10080, `minimumReleaseAgeStrict: true`, `strictDepBuilds: true` and `allowBuilds: {}`.
- [ ] B16 With the stand-in library and a recorded `fetch`: a `blob:` address that holds the server's address, given as a
      text, a `URL` and a `Request`, is refused as `"address"` before anything is sent. An answer whose `type` is
      `"opaqueredirect"`, with status 0 and with status 200, is refused as `"redirect"`, also when the caller sets
      `redirect: "follow"`. Each of `accounts`, `entries`, `create`, `update`, `remove` and `sync`, made before `open`
      and after an `open` that failed, gives `failed` and calls nothing in the library. After a refused redirect, a
      `getBudgets` answer that is not a list, an `accounts` answer of null and an `entries` answer with an amount of 0.5
      each give `invalid-response`, not `redirected`. The examples W15 to W17 pass as tests.
- [ ] B17 (after ADR 0018) With a recorded `writeFile`: `withoutFlush` passes on file, data and every other argument
      unchanged, in the same number; leaves `flush` out when it is `true`, `false` or `undefined`, together with other
      options such as `encoding`, `mode` and `signal`, which are kept; passes an options text and an object without
      `flush` on as they are; never changes the caller's object; and gives back the same promise, also a rejected one.
      `removeFlush` replaces only `fs.promises.writeFile`, on an object with other properties that stay the same. Under
      the limits of §Library process and without the library, a test program shows in the work folder: plain
      `fs.promises.writeFile` succeeds, with `flush: true` it is rejected with the code `ERR_ACCESS_DENIED`, and after
      `removeFlush` the same call with `flush: true` succeeds and the file holds the data. `library-main.ts` calls
      `removeFlush` before it imports `@actual-app/api`. The examples W18 to W20 pass as tests.

## Progress / hand-off (written by /end-session)
- **Phase and state (third implement session, 2026-12-21):** done; every plan step is complete and the task is ready
  for review.
- **Done:** no code changed. Ran `pnpm check`: typecheck, lint, format and 7783 tests pass. Only the 9 B11/B14 tests
  fail, at `open`. That is the known sandbox-only failure, and those 9 passed in the owner's run (below). The steps
  after `test` also pass when run alone: test:tools, test:golden (11), fixtures, secrets, public.
- **Next step:** review (`/review-task T058`, `/security-pass T058`). CI, outside the sandbox, runs B11/B14.
- **Failing checks:** `pnpm check` in the AI sandbox only: B11 (7) and B14 (2) give `failed` at `open`. They pass
  outside the sandbox [V, owner run].
- **Files changed:** this file.

Earlier (second implement session):
- **Owner run, plan step 4 (2026-12-21, outside the AI sandbox):**
  `pnpm exec vitest run src/actual-sync/create-client.offline-budget.test.ts src/actual-sync/create-client.download.test.ts`
  gave 2 files and 9 tests passed (B11 7/7, B14 2/2) [V, owner's terminal output]. So the 9 failures in the sandbox
  come from the sandbox, not the code. Step 4 is done; the task is ready for review. The implement session does not
  re-run these 9 and does not block on them again.
- **Phase and state (second implement phase, 2026-12-21):** plan steps 1, 2, 3 and 5 done; step 4 done by the owner
  (above).
- **Done:** commits "T058: library-write-file.ts with withoutFlush and removeFlush" and "T058: library-main.ts removes
  flush before it loads the library". In the sandbox, every test in `src/actual-sync` passes except B11 (7) and
  B14 (2): B17 (unit tests and the limits test, W20, the order in `library-main.ts`), B15, B16, B10 (5/5) and all the
  older criteria. `removeFlush(fs)` type-checks with `node:fs` and no cast.
- **Next step:** owner, outside the sandbox:
  `pnpm exec vitest run src/actual-sync/create-client.offline-budget.test.ts src/actual-sync/create-client.download.test.ts`.
  If they pass, record that here and the task is ready for review. If they fail, the cause is the library: stop and
  decide (SPEC; a SPEC or ADR change), per plan step 4.
- **Failing checks:** `pnpm test`: the 9 B11/B14 tests give `failed` at `open` within about 0.3 s (they used to take
  about 9 s, the fsync timeout, before `removeFlush`). In the sandbox the cause could not be confirmed again: the
  library process's stderr is ignored by design, and the guard refuses temporary directories for a separate
  reproduction. A read check of a new `*.sqlite` file in a temporary directory succeeded, so the sandbox may not be
  the cause [U]. An earlier session saw EACCES on the library's `*.sqlite` file in the sandbox [V, that session].
  `pnpm check` stops at `test` because of these 9. Run alone, every later step passes: typecheck, lint, format
  (`src`), test:tools (207), test:golden (11), fixtures, secrets, public. Biome reports "Permission denied" only on
  the sandbox's placeholder `.mcp.json` (environment only). `pnpm test:prove`: 14 not proven (B10 x5, B11 x7,
  B14 x2), as the SPEC and plan expected; no B17 or B15 test among them.
- **Files changed:** `src/actual-sync/library-write-file.ts` (new), `src/actual-sync/library-main.ts`, this file,
  `docs/STATUS.md`.

Earlier (second plan phase):
- Plan rewritten for the work left after ADR 0018 (5 steps). No code, test or SPEC changed.

Earlier (third tests phase):
- **Phase and state (third tests phase, 2026-12-21):** done, ready for the tests gate. Tests for B17 and the
  ADR 0018 changes to B11, B14 and B15.
- **Done:** commit "T058: hand-off tests" (the test files below, this file, `docs/STATUS.md`).
- **Files changed:** `src/actual-sync/library-write-file.test.ts`, `src/actual-sync/library-write-file.limits.test.ts`,
  `src/actual-sync/create-client.boundaries.test.ts`, `src/actual-sync/push.boundaries.test.ts`,
  `tests/helpers/actual-real.ts`, this file, `docs/STATUS.md`.
- **Test files (new or changed in this phase):**
  - `src/actual-sync/library-write-file.test.ts` (new): B17 with a recorded `writeFile`: file, data and every other
    argument unchanged and in the same number (also `undefined`/`null` options); `flush` left out when `true`,
    `false` or `undefined`, with `encoding`, `mode` and `signal` kept; an options text, an object without `flush` and
    an object with an inherited `flush` passed on as they are; the caller's object never changed (also frozen); the
    same promise back, also a rejected one; `removeFlush` replaces only `fs.promises.writeFile` and the new one is
    `withoutFlush` of the old; `removeFlush(fs)` type-checks with `node:fs` without a cast. The invariant on
    `withoutFlush` (two fast-check properties). Examples W18 and W19.
  - `src/actual-sync/library-write-file.limits.test.ts` (new): B17 under the limits of § Library process without the
    library: W20 (plain write ok, `flush: true` refused with `ERR_ACCESS_DENIED`, ok after `removeFlush`, the file
    holds the last data; only `actual-lock` left after `close`). `library-main.ts` calls `removeFlush` before it
    imports `@actual-app/api`: `library-main.ts` runs as it is with the package resolved to a stand-in in the test
    program's directory, and `open` must give `budget-not-found` (the stand-in's code for "fetch replaced and a
    write with `flush: true` works when the package is loaded").
  - `src/actual-sync/create-client.boundaries.test.ts` (changed): B15 five files; `library-write-file.ts` exports
    exactly `FilePromises`, `withoutFlush`, `removeFlush` and imports nothing; only `library-main.ts` imports it;
    loading `index.ts` does not load it; built-ins per file (`create-client.ts`: `node:path`, `node:url`,
    `node:module`; `library-main.ts`: `node:module`, `node:fs`), and `library-main.ts` imports `node:fs`.
  - `src/actual-sync/push.boundaries.test.ts` (changed, as § Imports now allows): `node:fs` allowed in
    `library-main.ts` only; `library-write-file.ts` in the known file list, outside the library-process files; new
    check that it uses no timer, clock, console, disk, global `process` or network.
  - `tests/helpers/actual-real.ts` (changed): the B11 and B14 test programs call `removeFlush` with `node:fs` before
    they load the library, and change nothing else in `fs`; new programs for W20 and for the `library-main.ts` order
    check, with the same `readable` rule.
- **Proof:** `Proof: 67 tests in 4 files pass with the throwaway implementation. Shown to fail: 30 on the stubs, 13 on
  24 deliberate faults, 0 by the type check only. Not checked (names that existed before): 24.` (`pnpm test:prove`
  with the runner's base, and with `--base HEAD`). `pnpm typecheck`, eslint and biome on the changed files, and
  `pnpm fixtures:check` pass.
- Decisions of this phase: see "Decisions and assumptions", "Test-writer (third tests phase)".
- **Not run here [L]:** B11 and B14 (this sandbox denies reading `*.sqlite`), and B10 inside a proof copy (linked
  `node_modules`); both as the SPEC expects. B10 passes in the repository (5/5, 2026-12-21). On the existing code the
  `library-main.ts` order check gives `unauthorized`, as expected before `removeFlush` is called.
- **Next step:** owner: tests gate (`pnpm task approve T058 tests`). Then implement: `library-write-file.ts` and the
  `removeFlush` call in `library-main.ts`; the owner runs B11 and B14 outside the sandbox.
- **Failing checks:** on the existing code, the 30 new B17/B15 tests (expected until implemented), B11 x7 and B14 x2.

Earlier (second spec phase):
- **Phase and state:** second spec phase done (2026-12-21), ready for the spec gate. SPEC amended per ADR 0018.
- **Done (second spec phase):** commit "T058: hand-off spec". `src/actual-sync/SPEC.md`: Library process
  (Permissions note), § Library calls (task list, `library-write-file.ts` signatures, "The program", new "Writing
  files without fsync"), T058 criteria intro (B17, sandbox, `test:prove`), B15 (five files, `node:fs` for
  `library-main.ts`), new B17, an invariant, examples W18–W20, Out of scope, Open questions. `src/actual-sync/CLAUDE.md`
  invariants and §Imports. Placeholder fact `node.permission_fsync` in `data/facts.json`. Owner decisions in
  "Decisions and assumptions".
- **Next step:** owner: spec gate (`pnpm task approve T058 spec`); owner may run `pnpm task facts node.permission_fsync`.
  Then a tests phase: B17 tests; B11/B14 test programs in `tests/helpers/actual-real.ts` call `removeFlush`;
  `create-client.boundaries.test.ts` and `push.boundaries.test.ts` widen to the five files and `node:fs` for
  `library-main.ts`. Then plan update and implement.
- **Failing checks:** `pnpm test`: B11 x7 and B14 x2 until the fix is built (expected). `pnpm test:prove`: those plus B10
  x5 (accepted in the SPEC).
- **Files changed (second spec phase):** `src/actual-sync/SPEC.md`, `src/actual-sync/CLAUDE.md`, `data/facts.json`,
  this file, `docs/STATUS.md`.

Earlier (implement phase, blocked; ad-hoc session):
- **Done (ad-hoc session):** owner runs of both files: 9 fail at `open` after about 9 s with `failed`. A by-hand
  script with the B14 library steps showed: under `--permission` (with an empty or a normal environment) the
  library's atomic write of `metadata.json` fails 21 times; without `--permission` it succeeds. A step-by-step run
  under `--permission` showed only `writeFile` with `flush: true` is refused (fsync disabled). ADR 0018 written,
  accepted by the owner. The earlier sandbox explanation (`*.sqlite` reads) was true in the sandbox but not the
  whole cause. `pnpm test -- <file>` runs the whole suite; one file is `pnpm exec vitest run <file>` [L].
- **Next step:** spec phase for T058: amend `src/actual-sync/SPEC.md` § Library calls and B15 per ADR 0018, then a
  tests phase, then implement. The owner still decides how `test:prove` treats B10 with a linked `node_modules`.
- **Earlier (implement session):** the owner installed the dependency and committed the code ("T058: add @actual-app/api 26.12.0 and the
  client work in progress"). This session ran plan steps 1 (lockfile checks), 5, 6 and 7:
  - Lockfile [V] (lockfile, 2026-12-21): 35 new packages = `@actual-app/api` + 5 direct + 29 indirect, the same count
    as fact `actual.api.dependencies`. No `requiresBuild` entry. One difference: the lockfile has `better-sqlite3`
    13.2.0, but the fact read the v13.0.3 source. The prebuilt `linux-x64.node` (and the other 7 platforms) is in
    `prebuilds/`. `pnpm-workspace.yaml` unchanged.
  - `pnpm test -- src/actual-sync`: 7754 pass, 9 fail. **B10 passes (all 5)**: the real library loads under
    `--permission` from the bare specifier, uses the replaced `fetch`, and its native code loads. B15 (including
    the symbolic-link test and `package.json`), B16, push.boundaries and the old module tests pass.
  - The 9 failures are B11 (7) and B14 (2). Every one fails at the test program's `open` (`failed`), before any `src/`
    code runs. Cause, shown outside the tests with the library alone and no permission model: `runImport` gets
    `EACCES` opening `default-db.sqlite`. The AI sandbox denies reads of `*.sqlite*` files. So these were
    **not run in the sandbox**. No workaround.
  - `pnpm check`: typecheck, lint, format, test:tools, golden, fixtures, secrets and public:check pass. `pnpm test`
    fails only on the 9 above.
  - `pnpm test:prove`: 14 not proven = the 9 above + the 5 B10 tests. B10 passes in `pnpm test`. In the proof copy,
    `node_modules` is a symbolic link to the repository's real one, so under `--permission` the library's files
    resolve outside `readable` [L] (read from the proof script, not tried). This comes from the proof harness, not
    from `src/`. `readable` was not widened.
- Files changed then: this file, `docs/STATUS.md`, `docs/adr/0018-actual-library-no-fsync.md`. Its SPEC question (the
  module's name and file) is answered: `library-write-file.ts`.

Earlier (plan phase):
- **Plan:** done. `docs/tasks/T058-plan.md` is ready for the plan gate: 7 steps, with
  dependency, `create-client.ts`, `library-main.ts`, the `index.ts` export, B15/B16, the real library, and the full check.
- **Done:** commit "T058: hand-off plan". The planner ran the module's tests on 2026-12-21: the B16 tests already pass
  on the merged code. The B15 structure tests, the `package.json` test and B10/B11/B14 fail as expected.
  Earlier, in the tests phase: "T058: tests for B15 and B16, and the createActualClient stub", "T058: tests for B10
  and the dependency part of B15", "T058: tests for B11 and B14".
- **Test files (approved, frozen):**
  - `src/actual-sync/library-fetch.t058.test.ts`: B16 `blob:` addresses (text, `URL`, `Request`), `"opaqueredirect"`
    with status 0 and 200 and every `redirect` option; W17.
  - `src/actual-sync/library-calls.t058.test.ts`: B16 calls before `open` and after six kinds of failed `open`; wrong
    form after a refusal gives `invalid-response`; W15, W16.
  - `src/actual-sync/create-client.boundaries.test.ts`: B15 the four files, exports of `create-client.ts` and
    `library-main.ts`, only `library-main.ts` names the package, nothing imports it, loading `index.ts` (in Node.js)
    loads neither, built-ins, `actualLibraryProgram()` paths, symbolic links in the readable directories.
  - `src/actual-sync/create-client.dependency.test.ts`: B15 `package.json` and `pnpm-workspace.yaml`.
  - `src/actual-sync/create-client.real-library.test.ts`: B10 (401 `unauthorized`, redirect to a second server and
    to the same server, closed port, only `actual-lock` left after `close`).
  - `src/actual-sync/create-client.offline-budget.test.ts`: B11 (`open` gives ok and the reads match what the
    library gave before `open`; closed account, split, transfer and reconciled entry as in "Reading"; create with and
    without a payee; date, amount and cleared changed alone and together; delete; 2000-character `imported_id`;
    2005-01-03 and 2035-01-03; an entry equal to a hand-typed one gives two).
  - `src/actual-sync/create-client.download.test.ts`: B14 (an unknown migration with id 1 gives `incompatible`; the
    unchanged file gives neither `incompatible` nor `invalid-response`; the server handed out the file to the key;
    only `actual-lock` left after `close`).
  - `src/actual-sync/push.boundaries.test.ts` (approved T048–T057 checks): widened only as § Imports allows the two
    new files; index lists add `createActualClient` and `ActualClientOptions`.
  - Helper `tests/helpers/actual-real.ts`: `actualLibraryProgram`, the B11 and B14 test programs (started with
    `libraryStarter`, readable = `actualLibraryProgram().readable` plus their own directory), the budget server on
    localhost, the stored zip writer (CRC-32 from `node:zlib`) and the `node:sqlite` edit of the budget copy.
    Stub: `createActualClient` in `index.ts`.
- **Proof:** `NOT PROVEN: 15 tests do not pass with the throwaway implementation` — exactly the B10 (5), B11 (7) and
  B14 (2) tests and the `package.json` test, because `@actual-app/api` is not installed. The earlier proof of the
  other files still holds: `Proof: 109 tests in 4 files pass with the throwaway implementation. Shown to fail: 16 on
  the stubs, 78 on 7 deliberate faults, 0 by the type check only. Not checked (names that existed before): 15.` No
  fault in `src/` can break the `pnpm-workspace.yaml` test. `pnpm typecheck`, lint of the new files and
  `pnpm fixtures:check` pass.
- Assumptions in the B11 and B14 tests, from the facts, not run [L]: a budget made offline with `runImport` lies
  in a directory below the work folder with `db.sqlite` and `metadata.json`; applied migrations are in the table
  `__migrations__` (column `id`) and the clock in `messages_clock` (column `clock`); `getServerVersion` without a
  server gives no version, so `open` gives `serverVersion: null`; the library's sync answer is protobuf with the
  merkle tree as field 2. If one of these is wrong, the test fails because of the library setup, and the SPEC says
  the implementation then stops and asks.
- The sandbox of an AI session denies reading `*.sqlite` files, so B11 and B14 may not run there [U] (see the
  decision below and the plan's Open questions).
- **Next step:** owner: plan gate for `docs/tasks/T058-plan.md`. Then the implementer follows it, starting with
  `pnpm add --save-exact @actual-app/api@26.12.0`, and stops and asks wherever the plan says so.
- **Failing checks:** `pnpm test:prove`: the 15 tests above, until the dependency and the two files exist (expected).
- **Files changed:** `docs/tasks/T058-plan.md`, this file, `docs/STATUS.md`.

## Decisions and assumptions (with labels)
Implementer (second implement phase, 2026-12-21):
- `withoutFlush` copies the options with a spread, then `delete kept.flush`, because the lint rule on unused
  variables refuses a rest pattern. A spread copies own enumerable properties only, as the SPEC asks [V, tests pass].
- `removeFlush` passes `promises.writeFile.bind(promises)` on, so the original keeps its `this` [L].
- Only a third argument with `typeof "object"` is changed. A function with an own `flush` is passed on unchanged
  (the SPEC says "object", and the invariant test uses `typeof === "object"`) [L].

Planner (second plan phase, 2026-12-21):
- `withoutFlush` is a plain, not `async`, function, so that the caller gets back the same promise [V, the tests use `toBe`].
- `removeFlush(fs)` with `node:fs` and no cast relies on method bivariance of the SPEC's `FilePromises` [L, not
  compiled]. If it fails, the implementer stops and asks (SPEC change).
- `library-main.ts` imports `node:fs` statically and `./library-write-file.js` with a literal dynamic import after
  the resolve hook. Both forms count as imports in the boundary tests [V, `tests/helpers/boundaries.ts`].

Test-writer (third tests phase, 2026-12-21):
- The code came first for B10 to B16, but `library-write-file.ts` and the `removeFlush` call in `library-main.ts` did
  not exist (the SPEC added them after ADR 0018). The proof lays a throwaway version of only those two parts over the
  existing code; no stub was written and `index.ts`/`types.ts` are unchanged [L].
- The new unit test loads `library-write-file.ts` through `import.meta.glob`, as the other T058 helpers do, so the
  type check passes before the file exists; the `node:fs` type point is checked at test time with `typeErrors` [L].
- "Passed on as it is" is read as the same value (`toBe`), also for an options object without an own `flush` [L].
- Node.js 26.13.1 under `--permission` refuses `writeFile` with `flush: true` with `ERR_ACCESS_DENIED` [V, tried in
  this session, 2026-12-21].

Decided by the owner in the spec phase (2026-12-21):
- `@actual-app/api` is pinned at exactly 26.12.0, the release that the facts were read against [V] (fact
  `actual.release.latest`). An upgrade is its own task that re-checks the facts first.
- After a refused redirect, an answer of the wrong form gives `invalid-response`, not `redirected`. This answers the
  second SPEC-QUESTION of T057 and matches the merged code. "Errors" in the SPEC now says so.
- T058 adds tests for the four T057 points without a test (B16): `blob:` addresses, `"opaqueredirect"`, a call before a
  successful `open`, and the point above. The merged code already behaves as specified, read but not run [L].
- `entry` and `readable` come from the location of `create-client.ts` (`import.meta.url`), not from `repoDir`, so the
  config can never widen what the library may read. `actualLibraryProgram` is exported from `create-client.ts` (not
  from `index.ts`) so that B15 can test the paths.
- The tests with the real library run in every `pnpm test`, `pnpm check` and CI run, with a generous time limit each.
- The budget zip for B14 is written by a small test helper (uncompressed, checksum from `node:zlib`); no zip package.

Decided by the owner in the implement phase (2026-12-21), [ADR 0018](../adr/0018-actual-library-no-fsync.md):
- B11/B14 fail outside the AI sandbox too: under the permission model Node.js refuses fsync [L, tried on Node.js
  26.13.1], and the library writes its budget files with `writeFile(..., { flush: true })` [V, dist code 26.12.0].
- Fix: keep every ADR 0017 limit; a small `src/actual-sync` module removes `flush` from `fs.promises.writeFile`
  before the library loads. The B11/B14 test programs import the same module (a change to approved tests, owner
  approved in principle; done in a tests phase). Rejected: patching the dependency; turning off the permission model.

Decided by the owner in the second spec phase (2026-12-21, after ADR 0018):
- The fix is a pure module `library-write-file.ts` (`FilePromises`, `withoutFlush`, `removeFlush`) that imports
  nothing. `library-main.ts` imports `node:fs` and calls `removeFlush` in `load`, after replacing `fetch` and before
  importing the library. B15 and the module's §Imports (CLAUDE.md) widen for that only [V, owner].
- Only `fs.promises.writeFile` changes; `flush` is dropped whatever its value, from a copy; nothing else in `fs` [V, owner].
- New criterion B17: unit tests of `withoutFlush`/`removeFlush`, a test program under the limits (without the library)
  showing that `flush: true` is refused and works after `removeFlush`, and the B11/B14 test programs call `removeFlush`
  before loading the library. Runs in every `pnpm test` [V, owner].
- `pnpm test:prove` may show B10, B11 and B14 as not proven (linked `node_modules`); `readable` is not widened, and
  changing the proof script is an owner chore outside the task [V, owner].
- Taken as the default (not asked separately): B11/B14 cannot run in the AI sandbox (`*.sqlite` reads denied); the
  implementer asks the owner to run them outside it [L].

Settled by the spec-writer in the second spec phase, for the owner to check at the gate:
- Not split: 6 criteria (B10, B11, B14, B15, B16, B17). B17 is small and needed for B11/B14 to pass [L].
- The tests phase changes approved tests: the B11/B14 test programs in `tests/helpers/actual-real.ts` (call
  `removeFlush`), `create-client.boundaries.test.ts` (five files, `node:fs` for `library-main.ts`) and
  `push.boundaries.test.ts` (`T058_BUILTINS` and the file list, as §Imports now allows). Owner approval at the tests gate.
- Only an own property `flush` of the options object is removed; the library passes a literal object [L]. An inherited
  `flush` is not handled [U].
- `removeFlush(fs)` must type-check with `node:fs` without a cast; the exact TypeScript form of `FilePromises` is for the
  plan [L].
- New placeholder fact `node.permission_fsync` (label `?`): whether the Node.js documentation says fsync is refused
  under the permission model, and for which releases.

Settled by the spec-writer in the first spec phase, for the owner to check at the gate:
- The first SPEC-QUESTION of T057 (form of the `getBudgets` list) is answered by the fact `actual.api.budget_list`,
  now [L] (checked 2026-12-21, by reading the source, not by running it). It matches the form the SPEC assumed; no
  change to "Opening", B4, B5 or the examples. B11 and B14 run it.
- Not split: 5 criteria (B10, B11, B14, B15, B16). B10, B11 and B14 are large, but each needs the same dependency and
  test setup, and B16 is small [L].
- `pnpm-workspace.yaml` is not changed: no install-script permission and no exception to the age or trust rules. If the
  install fails under them, the implementation stops and asks [L].
- Paths in `readable` are normalised but not resolved, because `create-client.ts` may not use `node:fs` [L].
- Whether the development sandbox of an AI session lets tests read the budget file `db.sqlite` in a temporary
  directory is unknown [U]; if not, the implementer stops and asks.
- If B10, B11, B14 or B15 cannot be built or fails because of the library, the implementation stops and asks (SPEC) [V].

Implementer (2026-12-21):
- `library-main.ts` takes its types from `import("./library-calls.js")` type expressions rather than an
  `import type` line, so that its only static import stays `node:module` as the plan says [L]. `refused` is passed as
  `() => guarded.refused()` to satisfy the lint rule on unbound methods; same behaviour [V].
- Node's permission model allows the bare import of `@actual-app/api` from `library-main.ts` with only the module
  directory and `node_modules` readable: B10 passes [V] (run 2026-12-21). This settles the planner's [U] point.
- B11 and B14 fail in the AI sandbox only because it denies reads of `*.sqlite*` files (EACCES on
  `default-db.sqlite`, reproduced with the library alone) [V]. Whether they pass outside it is unknown [?].
- `pnpm test:prove` fails B10 because its copy links `node_modules` to a path outside `readable` [L].

Planner (2026-12-21):
- `library-main.ts` statically imports only `node:module`, registers the `.js`-to-`.ts` resolve hook, then loads the
  module's own files and `@actual-app/api` with literal dynamic imports. P13 forbids computed imports and the word
  `createRequire` [V] (`push.boundaries.test.ts`).
- Whether Node's permission model lets `library-main.ts` resolve the bare specifier `@actual-app/api` when only
  `src/actual-sync` and `node_modules` are readable is unknown [U]. Not tried: the planner's guard denies writes
  outside its files. If it is refused, the implementer stops and asks.
