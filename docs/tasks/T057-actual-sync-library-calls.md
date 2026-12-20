---
id: T057
title: "Actual sync: implement the library calls"
module: actual-sync
type: feature
risk: security
spec: src/actual-sync/SPEC.md#library-calls
allow_deps: false
paths: []
created: 2026-12-20
---
## Goal
Implement the first part of "Library calls" in `src/actual-sync/SPEC.md` (specified in T055, amended and split in the
spec phase of this task): the replaced `fetch` that refuses redirects and other servers (`library-fetch.ts`), and what
each of the seven client calls does with the library (`library-calls.ts`). Tests use a stand-in library and servers on
localhost. No dependency is added, and `index.ts` exports nothing new.

The spec phase also changed the SPEC: when the downloaded budget file cannot be opened because its version does not fit
the library, `open` gives `incompatible`, not `failed`.

Not in this task:
- Follow-up task: Actual sync: client with the real library. The program that loads `@actual-app/api`, the export of
  `createActualClient`, the dependency (`allow_deps: true`) and every test with the real library (B10, B11, B14, B15).
- The config fields for the work directory, the account mapping and the run settings: a follow-up config task.
- The handler for stop signals, storing the `pushed` list, the push command with `--disable-sigusr1`, wiring fetch,
  store and push together, and the check by hand on a local test server.

## Acceptance criteria (copied from the approved SPEC section)
From `src/actual-sync/SPEC.md` § Acceptance criteria, "The client: library calls". L1 to L16 and M1 to M5 must still hold.

- [ ] B1 The code of T057 is in `library-fetch.ts` and `library-calls.ts`. They export exactly the names in §Library
      calls, and `index.ts` exports no new name. They import no package and no built-in, and use no timer, clock,
      console, disk or global `process`. `library-fetch.ts` calls only the `realFetch` that it is given, and
      `library-calls.ts` uses no network itself.
- [ ] B2 With a server on localhost, `guardFetch` passes a request to the server's origin on with the same method,
      headers and body, and gives its answer back, also for statuses 200, 304, 400 and 500. A request to another host,
      port or scheme, or to a `data:` address, is refused before anything is sent. All this holds for an address given
      as a text, a `URL` and a `Request`.
- [ ] B3 Answers with 301, 302, 303, 307 and 308 are refused, for GET and POST, to another origin and to the same one,
      and also when the caller sets `redirect: "follow"`. The target gets no request. A refusal is a `TypeError` whose
      text holds no marker from the address or headers. `refused` gives null, `"redirect"` or `"address"`, and keeps the
      first one.
- [ ] B4 `open` calls, in this order: `load`, `init`, `downloadBudget`, `getBudgets`, `loadBudget`, `sync` and
      `getServerVersion`, each once and with exactly the arguments in "Opening", with and without an encryption password.
      `loadBudget` gets the `id` of the item with the right `groupId`, also when the list has other budgets before and
      after it, and an item with the same `groupId` but no `id`. `serverVersion` is the `version` that the library gives.
      It is null, and `open` still succeeds, when `getServerVersion` throws, rejects, or gives `{error: "no-server"}`,
      null or a version that is not a string.
- [ ] B5 When `init`, `downloadBudget`, `getBudgets`, `loadBudget` or `sync` fails during `open`, the result is the kind of
      that error, and no later step is called. `loadBudget` with the code `out-of-sync-migrations` gives `incompatible`,
      also when `downloadBudget` has succeeded. When `load` fails, the result is `failed`, also with a `code` in the table.
      These answers of `getBudgets` give `invalid-response` and no later step: null, an object, a list with null in it, an
      empty list, a list with only other budgets, one where the `id` is missing, `""` or a number, and one with two
      matching items.
- [ ] B6 For each of the seven calls, every `code` in the table gives its kind, also when the library throws instead of
      rejecting. An unknown code, a code that is not a string, an error without a code, and a rejection with undefined,
      null or a text give `failed`. With markers in the message, the code and other fields of the error, no marker is in
      a result.
- [ ] B7 After a refused redirect, a call that fails gives `redirected`, whatever its code, and after a refused address
      it gives `failed`. A call that succeeds after a refusal gives its value.
- [ ] B8 `accounts` and `entries` give the table in "Reading", in the library's order: open and closed accounts, entries
      with and without `imported_id`, reconciled ones, one side of a transfer, and a split with its parts, which is given
      once with the full amount. `entries` calls `getTransactions` with the account id and without dates. Further fields
      in the library's answer change nothing.
- [ ] B9 Each of these gives `invalid-response`: an answer that is not a list, an item that is not an object, an item
      without one of the fields `id`, `closed`, `amount`, `date`, `cleared`, `reconciled` or `is_parent`, one of these
      with a wrong type (for example `cleared` 1), an amount of 0.5 or NaN, the date `2026-02-30`, an `imported_id` that
      is a number, a `transfer_id` that is `""` or a number, and an item with `is_child` true.
- [ ] B12 `create` calls `addTransactions` once, with the options in "Writing" and items with exactly the fields of
      `NewTransaction`; `payee_name` is absent when `payeeName` is null. An empty list gives `ok` without a call.
      `update` sends exactly the fields in `changes`, and `remove` only the id. Each gives null, whatever the library
      returns, also an empty list. `sync` gives `ok` only after the library's `sync` has succeeded.
- [ ] B13 Every Library calls example below passes as a test; every fixture carries `"_synthetic": true`.

## Progress / hand-off (written by /end-session)
- **Phase and state:** plan phase done; the plan is ready for the plan gate. One fact that the SPEC wants checked first is
  still unknown (see the SPEC-QUESTION line).
- **Done:** `docs/tasks/T057-plan.md`, five steps and two new files. Commit: "T057: hand-off plan". Before that, tests for
  B1 to B9, B12, B13 and the five invariants of the library calls. Commit: "T057: hand-off tests".
  - `library-fetch.test.ts`: B2, B3, and B1 (only the given `realFetch` is called). Servers on localhost.
  - `library-calls.open.test.ts`: B4, B5.
  - `library-calls.errors.test.ts`: B6, B7.
  - `library-calls.read.test.ts`: B8, B9.
  - `library-calls.write.test.ts`: B12.
  - `library-calls.examples.test.ts`: B13, W1 to W14 from `fixtures/actual-sync/library-calls-examples.json`.
  - `library-calls.properties.test.ts`: the property tests of § Invariants for the library calls.
  - `library.types.test.ts` (amended): B1, the types equal those of the SPEC.
  - `push.boundaries.test.ts` (amended): B1, exported names, imports and globals of the two files.
- Proof: 265 tests in 9 files pass with the throwaway implementation. Shown to fail: 244 on the stubs, 1 on 34
  deliberate faults, 0 by the type check only. Not checked (names that existed before): 20.
- **Next step:** before the plan is approved, check the fact `actual.api.budget_list`
  (`pnpm task facts actual.api.budget_list`). If the form differs, change the SPEC, then the tests for B4, B5, W1,
  W13 and W14 with `BUDGETS` in `tests/helpers/library-calls.ts`, then the plan. Otherwise the implement phase, from
  step 1 of the plan. The follow-up task "Actual sync: client with the real library" (`allow_deps: true`) must still be
  created.
- **Failing checks:** `pnpm test`, as reported by the tests phase and not run again: the 244 new tests fail until
  `library-fetch.ts` and `library-calls.ts` exist; all others pass. The type check passes.
- **Files changed:** `docs/tasks/T057-plan.md`, this file and `docs/STATUS.md`.

SPEC-QUESTION: § Open questions says to check the form of the `getBudgets` list before the tests are written, but the
fact `actual.api.budget_list` is still unknown [?]. The tests follow the SPEC as it stands. Is the form right?
SPEC-QUESTION: After a refused redirect, does an answer with a wrong form (the library did not throw) give
`invalid-response` ("Errors") or `redirected` (B7, "a call that fails")? No test covers it.

## Decisions and assumptions (with labels)
Decided by the owner in the spec phase (2026-12-20):
- The task is split. T057 has B1 to B9, B12 and B13 (11 criteria, no dependency). The follow-up task has B10, B11, B14
  and B15 (the real library). So `allow_deps` is now false here.
- After every download, `open` calls `getBudgets` and `loadBudget`, so that a file that does not fit the library gives
  `incompatible`. It is not done only after a failure, so that every run uses the same path.
- The separate `sync` in `open` stays, as a check that a budget is open and in step with the server.
- An automated test with the real library and a server on localhost must show `incompatible` (B14, follow-up task). If it
  cannot be built, the implementation stops and asks.

Settled by the spec-writer, for the owner to check at the gate:
- The downloaded budget is the one item of `getBudgets` with the right `groupId` and an `id`. Anything else gives
  `invalid-response`. The form of the list is not checked yet [?] (fact `actual.api.budget_list`).
- A failure to load the library gives `failed`, whatever its `code`. [U]
- The old B1 is now B15. The new B1 covers only the two files of this task.
- No automated test covers a successful `open` with the real library; the check by hand does. [U]

Settled by the test-writer, for the owner to check at the gate:
- No stubs: the two new files are not exported from `index.ts`, so the tests load them by name and fail until they exist.
- Approved checks in `push.boundaries.test.ts` were widened for the two new files only: L1 and M1 accept them, and P13
  accepts `globalThis` and a method named `fetch` in `library-fetch.ts`, because the SPEC's signature needs the first.
  B1 has stricter checks: `globalThis` only in `typeof globalThis.fetch`, and no use of the global `fetch` as a value.
- An error with a known `code` counts also when it is not an `Error` object. [L]
- The text of a refusal is the same for every refused redirect, and for every refused address; the two may differ.
- `imported_id` `""` is passed on as `""`, because values are never converted.

Settled by the planner, for the owner to check at the gate:
- The two new files import only types. The program cannot read `src/core`, which `library-messages.ts` loads. [L]
- Addresses are compared by scheme, host and port, not by `origin`, because a `blob:` address has the origin of the
  address inside it (tried on Node.js 26.13.1). [L]
- An address that `Request` itself does not accept is a failure of `fetch`, not a refusal. Nothing is sent. [L]
- A call before a successful `open` gives `failed`. The app never makes one. [L]
- Unless the owner answers otherwise, a wrong answer after a refused redirect gives `invalid-response`. [U]

Assumptions made when the task was created (the dependency points now belong to the follow-up task):
- Risk is `security`: the code handles the API key, the encryption password and network access, and adds a dependency
  with native code. [L]
- `allow_deps: true` is for `@actual-app/api` only, with an exact version at least 7 days old. The facts were checked
  against release 26.12.0 of 2026-12-01 [V] (fact `actual.release.latest`). Check the indirect dependencies and install
  scripts in the lockfile again when it is added (fact `actual.api.dependencies`). No install script was found, so
  `allowBuilds` should stay empty. [L]
- If the real library does not work within the limits of § Library process, the implementation stops and asks. No limit
  is loosened (§ Library calls).

Input to the spec phase, all settled above or in the SPEC. The three facts that T055 waited for are now [V], from
reading the source and not from a run. What they meant for the SPEC:
- `actual.api.open_methods`: `downloadBudget` already syncs after the download [V], so the separate `sync` in step 4 of
  "Opening" is a second one. Keep it or drop it, and correct the reason given there.
- `actual.api.open_methods`: for a budget file that cannot be opened, `downloadBudget` probably resolves with no budget
  open, and the next `sync` rejects without a code [L]. With the SPEC as it is, `open` would give `failed`. This is the
  SPEC change in the goal. A possible way: after the download, call `loadBudget` with the id from `getBudgets`, which
  does reject with the code [V]. That adds two methods to `ActualLibrary` and a step to "Opening", so it changes at
  least B4 and B5. The spec phase chooses the way [U], and a test with the real library should show it if possible.
- `actual.api.open_methods`: a refused key is recognised by the body of the answer to `GET /account/validate`, not by
  its status [V]. The localhost server in B10 must answer that way.
- `actual.api.payee_name`: the field is accepted, so "Writing" can stay. An existing payee is matched without regard to
  case and keeps its own spelling, and the text is trimmed [V].
- `actual.api.offline_budget`: a budget can be created without a server, so B11 can stay. `sync` and `downloadBudget`
  do not work there, so the test opens the budget in another way than `open` [L].
