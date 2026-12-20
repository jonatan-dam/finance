---
id: T057
title: "Actual sync: implement the library calls"
module: actual-sync
type: feature
risk: security
spec: src/actual-sync/SPEC.md#library-calls
allow_deps: true
paths: []
created: 2026-12-20
---
## Goal
Implement "Library calls" in `src/actual-sync/SPEC.md` (specified in T055): the program that loads `@actual-app/api` in
the library process, the replaced `fetch` that refuses redirects and other servers, what each of the seven client calls
does with the library, and the export of `createActualClient`. This adds `@actual-app/api` to `package.json`. Tests use
a stand-in library, and the real library only against small servers on localhost and on an invented budget without a
server.

This task includes a small change to the SPEC, made in the spec phase before the tests: when the downloaded budget file
cannot be opened because its version does not fit the library, `open` must give `incompatible`, not `failed`
(§ Library calls, "Opening" and "Errors", with the criteria and examples that it affects).

Not in this task:
- The config fields for the work directory, the account mapping and the run settings: a follow-up config task.
- The handler for stop signals, storing the `pushed` list, the push command with `--disable-sigusr1`, wiring fetch,
  store and push together, and the check by hand on a local test server.

## Acceptance criteria (copied from the approved SPEC section)
(filled at the spec gate: B1 to B13 from "The client: library calls (T055)"; L1 to L16 and M1 to M5 must still hold)

## Progress / hand-off (written by /end-session)
Not started.

## Decisions and assumptions (with labels)
Assumptions made when the task was created:
- Risk is `security`: the code handles the API key, the encryption password and network access, and adds a dependency
  with native code. [L]
- `allow_deps: true` is for `@actual-app/api` only, with an exact version at least 7 days old. The facts were checked
  against release 26.12.0 of 2026-12-01 [V] (fact `actual.release.latest`). Check the indirect dependencies and install
  scripts in the lockfile again when it is added (fact `actual.api.dependencies`). No install script was found, so
  `allowBuilds` should stay empty. [L]
- If the real library does not work within the limits of § Library process, the implementation stops and asks. No limit
  is loosened (§ Library calls).

For the spec phase. The three facts that T055 waited for are now [V], from reading the source and not from a run, but
the SPEC's § Open questions still has them as [?]. What they mean for the SPEC:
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
