# Plan: T057 Actual sync: implement the library calls

Two new files in `src/actual-sync/`: `library-fetch.ts` and `library-calls.ts`. No existing source file, export of
`index.ts` or dependency changes. Until the follow-up task, only tests use the new files.

Both files import only types (`import type`). The program may read `src/actual-sync` and `node_modules` and nothing
else, and `library-messages.ts` loads `src/core` when it runs. A value import from it would pass every test here and
then fail in the real process.

## Steps (at most 7)

1. The replaced `fetch`: `library-fetch.ts`. Done when `library-fetch.test.ts` and the `guardFetch` test in
   `library-calls.properties.test.ts` pass.
   - Export `GuardedFetch` and `guardFetch` with the SPEC's signatures and comments, and nothing else.
   - Build one `new Request(input, init)` and use only that: check its `url`, then call
     `realFetch(request, { redirect: "manual" })`. Do not copy the options with `{ ...init }`: see Risks.
   - Compare the scheme and the host with port (`protocol` and `host` of `URL`) with those of `serverUrl`, not
     `origin`: a `blob:` address has the origin of the address inside it.
   - Refuse the statuses 301, 302, 303, 307 and 308, and also an answer whose `type` is `"opaqueredirect"`. Node.js gives
     the real status today; the second check is for a version that hides it.
   - A refusal notes its kind only when nothing was noted before, then throws a `TypeError` with one of two fixed
     texts and no `cause`. The function is `async`, so this rejects the promise.
   - An address that `Request` itself does not accept (not an address, or one with a user name in it) is a failure of
     `fetch`, not a refusal. Nothing is sent.
   - `fetch` and `refused` use no `this`, because the follow-up task passes them on separately.

2. Types, errors and `open`: `library-calls.ts`. Done when `library-calls.open.test.ts` passes.
   - Export `ActualLibrary`, `NewTransaction`, `LoadedLibrary` and `libraryCalls` as in the SPEC. `LibraryStart`,
     `LibraryErrorKind`, `LibraryCalls` and `GuardedFetch` come from the module's own files, as types.
   - One helper makes every call to the library: it awaits the call inside a `try`, so that a throw and a rejection are
     the same, and gives `ok` with the `unknown` value, or the kind of the error.
   - The kind: first `refused()`, asked after the failure, then the table, then `failed`. The table is a `Map`, so that a
     code such as `constructor` finds nothing. Read `code` once, only when it is a string, and nothing else of the error.
     Reading it may throw too; that gives `failed`.
   - `load` has its own `try`: every failure gives `failed`, without looking at the code.
   - The steps of `open` in the SPEC's order, each returning at the first failure. Without an encryption password,
     `downloadBudget` gets one argument, not a second one that is `undefined`.
   - The budget list: go through it with `for…of`, which does not skip holes. An item that is not an object (a list
     counts as not an object) gives `invalid-response`, also after the right item was found.
   - Keep the loaded library for the other calls only when `open` has succeeded. Before that they give `failed`.

3. Reading: `accounts` and `entries` in `library-calls.ts`. Done when `library-calls.read.test.ts` passes.
   - Build new objects with exactly the fields of `ActualAccount` and `ActualEntry`, because the app refuses a further
     field. Pass wrong values on as they are; the app's check refuses them.
   - `importedId` is `imported_id ?? null`, not `||`, so that `""` stays `""` and a wrong `0` or `false` is refused.
   - Here only the list, the items, `transfer_id` and `is_child` true are checked, and give `invalid-response`.
   - The values are `unknown`, so one cast to the result type is needed, with a comment that the app checks them
     (`isAccounts`, `isEntries`). Do not import those checks here: see the top of this plan.

4. Writing and sync: `create`, `update`, `remove` and `sync` in `library-calls.ts`. Done when
   `library-calls.write.test.ts`, `library-calls.errors.test.ts`, `library-calls.examples.test.ts` and
   `library-calls.properties.test.ts` pass.
   - `create` with an empty list gives `ok` without a call. Otherwise one `addTransactions`, with `payee_name` left out
     when `payeeName` is null (an `undefined` field is a difference for the tests).
   - `update` passes `changes` on; `remove` passes the id on. Each gives null after the library has succeeded, and
     the returned value is not looked at.

5. Check everything, with no new code. Done when `pnpm check` passes and Progress is written.
   - Read both files once for `import` lines without `type`, and for the words `process`, `globalThis` and `fetch(` in
     strings: the checks in `push.boundaries.test.ts` remove comments but not strings.

## Files to touch

- `src/actual-sync/library-fetch.ts` (new): `GuardedFetch`, `guardFetch`.
- `src/actual-sync/library-calls.ts` (new): the three types and `libraryCalls`.
- `docs/STATUS.md` and the Progress section of the task file, at the hand-off.

## Acceptance criteria

- [ ] B1 two files, exact names, no package, built-in, timer, clock, console, disk or global `process`, only the given
      `realFetch`: met by steps 1 to 4, checked by `push.boundaries.test.ts` ("B1", "P13"), `library.types.test.ts` ("B1")
      and `library-fetch.test.ts` ("B1")
- [ ] B2 requests to the server pass unchanged, other addresses are refused before anything is sent: met by step 1,
      checked by `library-fetch.test.ts` ("B2")
- [ ] B3 redirects are refused, the target gets no request, fixed texts, `refused` keeps the first: met by step 1, checked
      by `library-fetch.test.ts` ("B3") and `library-calls.properties.test.ts`
- [ ] B4 the steps of `open`, their order and arguments, and `serverVersion`: met by step 2, checked by
      `library-calls.open.test.ts` ("B4")
- [ ] B5 the first failing step of `open` gives the result, and wrong budget lists give `invalid-response`: met by step 2,
      checked by `library-calls.open.test.ts` ("B5")
- [ ] B6 every code gives its kind, anything else `failed`, no marker in a result: met by steps 2 to 4, checked by
      `library-calls.errors.test.ts` ("B6")
- [ ] B7 a failing call after a refusal gives `redirected` or `failed`, a succeeding one its value: met by steps 2 to 4,
      checked by `library-calls.errors.test.ts` ("B7")
- [ ] B8 accounts and entries as in the table of "Reading": met by step 3, checked by `library-calls.read.test.ts` ("B8")
- [ ] B9 wrong answers give `invalid-response`: met by step 3, checked by `library-calls.read.test.ts` ("B9")
- [ ] B12 `create`, `update`, `remove` and `sync`: met by step 4, checked by `library-calls.write.test.ts` ("B12")
- [ ] B13 the examples W1 to W14: met by steps 2 to 4, checked by `library-calls.examples.test.ts`
- [ ] L1 to L16 and M1 to M5 still hold: no file of theirs changes, checked by `pnpm test -- src/actual-sync`

## Risks

- The form of the `getBudgets` list is unknown [?]. If it differs, step 2, the SPEC and the tests for B4, B5, W1, W13 and
  W14 change. See Open questions.
- `{ ...init }` would lose the fields of an `init` that is itself a `Request`: tried on Node.js 26.13.1 with localhost, a
  PUT with a body became a GET without one. With one `Request`, method, headers and body arrived as with `fetch` itself,
  and cancelling with a signal still worked after garbage collection. [L]
- No test covers `blob:` addresses, `"opaqueredirect"`, a value import in the two files, or a call before `open`. The
  reviewers should look at these four points. [L]
- An amount that is a `bigint` cannot be written as JSON, so the call would give `failed` instead of
  `invalid-response`. The library gives plain numbers [L], and the run stops in both cases. Accepted without extra code.
- The replaced `fetch` protects against a mistake or a hostile redirect, not against a compromised library (SPEC
  "Limits"). Whether the library uses a `fetch` that was replaced before it is loaded is [L]; B10 of the follow-up task
  tests it.
- The approved tests are frozen. If one is red for another reason than the code, write a `TEST-DISPUTE:` line and stop.

## Open questions

- Which form does the `getBudgets` list have? The SPEC says to check it before the tests are written, but the fact
  `actual.api.budget_list` is still [?]. Recommended: run `pnpm task facts actual.api.budget_list` before this plan is
  approved. If the form is as in "Opening", nothing changes. If it differs, the SPEC comes first, then the tests, then
  this plan. Without an answer, the code can be written as specified, but the risk is carried into the follow-up task.
- After a refused redirect, does an answer with a wrong form give `invalid-response` or `redirected`? No test covers it.
  Recommended: `invalid-response`. "Errors" in the SPEC applies only when the library throws or rejects, and both
  results stop the run. Without another answer, the implementer does this.

## Check commands

- `pnpm typecheck`, `pnpm lint` and the test files named in the step, after steps 1 to 3; `pnpm check:fast` is expected
  to be red until step 4
- `pnpm test -- src/actual-sync` after step 4
- `pnpm check` before `/end-session`
