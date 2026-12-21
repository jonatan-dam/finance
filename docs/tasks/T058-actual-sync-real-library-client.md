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
Implement the second part of "Library calls" in `src/actual-sync/SPEC.md` (B10, B11, B14 and B15): the program that
loads `@actual-app/api` only after replacing the global `fetch` (`library-main.ts`), `create-client.ts`, and the export
of `createActualClient` and `ActualClientOptions` from `index.ts`. The task adds `@actual-app/api` as a dependency and
holds the only tests that run the real library, against small servers on localhost and invented budgets, within all
limits of §Library process.

Not in this task:
- The config fields for the work directory, the account mapping and the run settings: a follow-up config task.
- The handler for stop signals, storing the `pushed` list, the push command with `--disable-sigusr1`, wiring fetch,
  store and push together, and the check by hand on a local test server.

## Acceptance criteria (copied from the approved SPEC section)
(filled at the spec gate)

## Progress / hand-off (written by /end-session)
Not started.

## Decisions and assumptions (with labels)
- `allow_deps: true` only for `@actual-app/api`, as the SPEC (§ Out of scope) and `docs/STATUS.md` state; the version
  must be at least 7 days old [L].
- Module, type, risk and spec anchor follow T057 and the SPEC; not asked of the owner [L].
- Fact `actual.api.budget_list` is [?] and waits on the owner (`pnpm task facts actual.api.budget_list`); it should be
  checked before the spec phase of this task [U].
- If B10, B11, B14 or B15 cannot be built or fails because of the library, the implementation stops and asks (SPEC) [V].
