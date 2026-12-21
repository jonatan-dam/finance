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
Implement the second part of "Library calls" in `src/actual-sync/SPEC.md` (B10, B11, B14, B15 and B16): the program that
loads `@actual-app/api` only after replacing the global `fetch` (`library-main.ts`), `create-client.ts`, and the export
of `createActualClient` and `ActualClientOptions` from `index.ts`. The task adds `@actual-app/api` 26.12.0 as a
dependency and holds the only tests that run the real library, against small servers on localhost and invented budgets,
within all limits of §Library process. It also adds tests for four points of T057 that had none (B16).

Not in this task:
- The config fields for the work directory, the account mapping and the run settings: a follow-up config task.
- The handler for stop signals, storing the `pushed` list, the push command with `--disable-sigusr1`, wiring fetch,
  store and push together, and the check by hand on a local test server.

## Acceptance criteria (copied from the approved SPEC section)
T058 implements B10, B11, B14, B15 and B16. B10, B11 and B14 are the only tests with the real library. If one of them
cannot be built or fails because of the library, the implementation stops and asks. B1 to B9, B12, B13, L1 to L16 and
M1 to M5 still hold. The tests with the real library run in `pnpm test`, `pnpm check` and CI, like every other test,
each with its own generous time limit. Their work directories are temporary directories outside the repository. A test
program for B11 or B14 is started with `libraryStarter`, with the `readable` of `actualLibraryProgram()` plus the test
program's own directory and nothing else. Data that a test creates carries `"_synthetic": true` where it has a place
for it.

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
      is in the four files named in §Library calls; `create-client.ts` exports exactly `createActualClient` and
      `actualLibraryProgram`, and `library-main.ts` exports nothing. Only `library-main.ts` names `@actual-app/api`, no
      file imports `library-main.ts`, and loading `index.ts` loads neither. Of these files, only `create-client.ts` and
      `library-main.ts` import built-ins, and only `node:path`, `node:url` and `node:module`. `actualLibraryProgram()`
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

## Progress / hand-off (written by /end-session)
- **Phase and state:** spec phase done; waits on the spec gate.
- **Done:** SPEC §Library calls amended for T058: "The client" (`actualLibraryProgram`, paths from the file's own
  location), "The dependency" (`@actual-app/api` exactly 26.12.0, no change to `pnpm-workspace.yaml`), `blob:` and
  `"opaqueredirect"` in "The replaced `fetch`", "Before `open`", the wrong-form rule in "Errors", the list form as [L],
  criteria B10, B11, B14, B15 amended and B16 new, examples W15 to W17, out of scope and open questions. Module
  CLAUDE.md: one invariant. Commit: "T058: hand-off spec".
- **Next step:** the owner approves or rejects the spec (`pnpm task approve T058 spec`); then the tests phase.
- **Failing checks:** none; `pnpm public:check` passes.
- **Files changed:** `src/actual-sync/SPEC.md`, `src/actual-sync/CLAUDE.md`, this file, `docs/STATUS.md`.

## Decisions and assumptions (with labels)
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

Settled by the spec-writer, for the owner to check at the gate:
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
