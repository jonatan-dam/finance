# Plan: T058 Actual sync: client with the real library

Spec: `src/actual-sync/SPEC.md#library-calls` ("The program", "Writing files without fsync", B15, B17, examples
W18 to W20, the invariant on `withoutFlush`). ADR 0018. Type feature, risk security, `allow_deps: true` (only
`@actual-app/api` 26.12.0, already installed and committed).

This is the second plan for T058, written after ADR 0018 and the third tests phase. The first plan's steps are done
and committed: the dependency, `create-client.ts`, `library-main.ts`, the `index.ts` export (commit "T058: add
@actual-app/api 26.12.0 and the client work in progress"). State at this planning (2026-12-21, from Progress):
B10, B15 (old parts) and B16 pass. B11 (7) and B14 (2) fail at `open`, because Node's permission model refuses
fsync and the library writes with `flush: true` [L, tried by the owner]. The 30 new B17/B15 tests fail because
`library-write-file.ts` does not exist and `library-main.ts` does not call `removeFlush` yet.

## Steps (at most 7)
1. `library-write-file.ts` (new): `src/actual-sync/library-write-file.ts`. Done when
   `pnpm exec vitest run src/actual-sync/library-write-file.test.ts` passes, together with the B15 tests
   "library-write-file.ts exports exactly FilePromises, withoutFlush and removeFlush" and "imports nothing" in
   `create-client.boundaries.test.ts`, and the B17 check in `push.boundaries.test.ts`.
   - Copy the three signatures from the SPEC as they are: `FilePromises` with `writeFile` in method form,
     `withoutFlush(writeFile)` and `removeFlush(fs: { readonly promises: FilePromises })`.
   - `withoutFlush` gives back a plain arrow function `(file, data, ...rest) => …`, **not** `async`. An `async`
     function would wrap the promise, and the tests check that the very same promise comes back (`toBe`).
   - Change only the third argument, and only when it is there, is an object, is not `null` and
     `Object.hasOwn(options, "flush")`. Then pass a new object: a spread copy of the options without `flush`
     (for example `const kept = { ...options }; delete kept.flush` on a `Record<string, unknown>`, or a rest
     pattern, whichever the lint rules accept). Every other argument goes through as it is, in the same number:
     `writeFile(file, data, kept, ...rest.slice(1))`, otherwise `writeFile(file, data, ...rest)`. An inherited
     `flush`, an options text, `undefined` and `null` pass through unchanged. Never write to the caller's object,
     which may be frozen.
   - `removeFlush(fs)`: `fs.promises.writeFile = withoutFlush(original)`, where `original` is the old
     `fs.promises.writeFile`. If `@typescript-eslint/unbound-method` flags the method reference, use
     `fs.promises.writeFile.bind(fs.promises)`, as `library-main.ts` does with `fetch`. Nothing else in `fs` or
     `fs.promises` is touched.
   - No import at all. No `globalThis`, `process`, `console`, timer, `Date`, `fetch` or `require`, not even in a
     name (the B17 check in `push.boundaries.test.ts` searches for these words). Header comment: SPEC section and
     ADR 0018, written generically.
2. Call `removeFlush` in the program: `src/actual-sync/library-main.ts`. Done when both tests in
   `library-write-file.limits.test.ts` pass (W20, and "library-main.ts calls removeFlush before it imports
   @actual-app/api", which must give `budget-not-found`), and every test in `create-client.boundaries.test.ts`
   passes.
   - Add `import * as fs from "node:fs";` next to `node:module`. It is the only new built-in, and B15 and
     § Imports allow it in this file only.
   - After `registerHooks`, load the module with a literal dynamic import, like the other own files:
     `const { removeFlush } = await import("./library-write-file.js");`. Keep it literal: P13 flags computed imports.
   - In `load`, keep this order: `guardFetch`, then `globalThis.fetch = guarded.fetch`, then `removeFlush(fs)`, and
     only then `await import("@actual-app/api")`. The stand-in package in the test copies
     `fs.promises.writeFile` when it is loaded, so a call after the import fails the order test. `load` runs once
     per process, at the start of `open`, so `writeFile` is replaced once.
   - Update the header comment: the program replaces `fetch`, removes `flush` (ADR 0018), and only then loads the
     library. No `process`, no `console`, no output, no export.
3. Module tests in the sandbox: no new files. Done when every test in `src/actual-sync` passes except B11 and B14
   (`create-client.offline-budget.test.ts`, `create-client.download.test.ts`).
   - Run `pnpm exec vitest run src/actual-sync`. Progress records that `pnpm test -- <file>` runs the whole suite [L].
   - This covers B10 (`create-client.real-library.test.ts`, still 5/5), B15 (`create-client.boundaries.test.ts`,
     `create-client.dependency.test.ts`, `push.boundaries.test.ts`), B16 (`library-fetch.t058.test.ts`,
     `library-calls.t058.test.ts`), B17, and B1 to B9, B12, B13, L1 to L16 and M1 to M5 in the existing files. No
     test file is edited.
4. B11 and B14 with the real library: no files. Done when the owner has run both files outside the sandbox and the
   result is recorded in Progress.
   - In the AI sandbox both fail, because it denies reads of `*.sqlite*` files [L]. Confirm that the failure text
     is that EACCES and not something else. Then ask the owner to run
     `pnpm exec vitest run src/actual-sync/create-client.offline-budget.test.ts src/actual-sync/create-client.download.test.ts`
     outside the sandbox. Change no test, no setting and no limit for it (SPEC).
   - If they still fail outside the sandbox, the cause is the library, and the implementer **stops and asks**
     (SPEC). Examples: the library also writes another way (`writeFileSync` with `flush`, `FileHandle.sync`), or a
     [L] assumption of the tests is wrong (budget layout, `__migrations__`, `messages_clock`, `serverVersion: null`,
     an uncompressed zip). Record the failure text in Progress, without paths or data. Never widen `readable`,
     patch the library or change other `fs` calls (CLAUDE.md invariant).
5. Full check and hand-off: `docs/STATUS.md`, the task's Progress. Done when `pnpm check` passes, or every failure is
   recorded with its output, and only B11/B14 (in the sandbox) are among them.
   - Run `pnpm test:prove`. The B17 and new B15 tests must count as proven. B10, B11 and B14 may show as not
     proven, because the proof copy links `node_modules` outside `readable`. The SPEC accepts this, and changing the
     proof script is an owner chore outside this task.

## Files to touch
- `src/actual-sync/library-write-file.ts`: new. `FilePromises`, `withoutFlush`, `removeFlush`, with no import.
- `src/actual-sync/library-main.ts`: `node:fs` import, literal dynamic import of `./library-write-file.js`,
  `removeFlush(fs)` between the `fetch` replacement and the library import, and the header comment.
- `docs/STATUS.md`, `docs/tasks/T058-actual-sync-real-library-client.md` (Progress only).
- Not touched: `package.json`, `pnpm-lock.yaml`, `pnpm-workspace.yaml`, `create-client.ts`, `index.ts`,
  `library-fetch.ts`, `library-calls.ts`, every test file and `tests/helpers/*`, the SPEC, `CLAUDE.md`, `data/`.

## Acceptance criteria
- [ ] B10 real library through `createActualClient` against localhost servers: `unauthorized`, `redirected` (second
      server gets nothing), `unreachable`, only `actual-lock` left after `close`. Met by the first plan's code, kept
      by step 2 (`removeFlush` runs before the import). Checked in step 3 by
      `src/actual-sync/create-client.real-library.test.ts`.
- [ ] B11 invented budget without a server: reads, writes, long `imported_id`, dates in 2005 and 2035, a duplicate of
      a hand-typed entry. Met by steps 1 and 2: the test program calls the app's `removeFlush`. Checked in step 4 by
      `src/actual-sync/create-client.offline-budget.test.ts`, run by the owner outside the sandbox.
- [ ] B14 download from a localhost server, an unknown old migration gives `incompatible`, the unchanged file gives
      neither `incompatible` nor `invalid-response`, only `actual-lock` left. Met by steps 1 and 2. Checked in step 4
      by `src/actual-sync/create-client.download.test.ts`, run by the owner outside the sandbox.
- [ ] B15 the exports of `index.ts`; the five files and their exports; only `library-main.ts` names the package and
      imports `library-write-file.ts`; built-ins (`library-main.ts` only `node:module` and `node:fs`);
      `actualLibraryProgram()` paths; symbolic links; `package.json`; `pnpm-workspace.yaml`. Met by steps 1 and 2.
      Checked by `src/actual-sync/create-client.boundaries.test.ts`, `src/actual-sync/create-client.dependency.test.ts`
      and `src/actual-sync/push.boundaries.test.ts` (step 3).
- [ ] B16 `blob:` addresses, `"opaqueredirect"`, calls before or after a failed `open`, a wrong form after a refusal,
      W15 to W17. Already met by the merged code, kept in step 3. Checked by `src/actual-sync/library-fetch.t058.test.ts`
      and `src/actual-sync/library-calls.t058.test.ts`.
- [ ] B17 `withoutFlush` and `removeFlush` with a recorded `writeFile`, plus the invariant, W18 and W19. Met by
      step 1. Checked by `src/actual-sync/library-write-file.test.ts`.
- [ ] B17 under the limits: plain write ok, `flush: true` refused with `ERR_ACCESS_DENIED`, ok after `removeFlush`
      (W20), and `library-main.ts` calls `removeFlush` before the import. Met by steps 1 and 2. Checked by
      `src/actual-sync/library-write-file.limits.test.ts`.
- [ ] B1 to B9, B12, B13, L1 to L16, M1 to M5 still hold. Step 3, checked by `pnpm exec vitest run src/actual-sync`.
- [ ] The real-library tests and B17's limits test run in `pnpm test`, `pnpm check` and CI with their own time limit.
      Step 5, checked by `pnpm check` (the tests already set `GENEROUS_MS`).

## Risks
- `removeFlush(fs)` must type-check with the `node:fs` namespace and no cast. This relies on method bivariance: the
  SPEC's `writeFile` in method form accepts Node's narrower `writeFile` parameters [L, not compiled by the planner].
  The type test in `library-write-file.test.ts` shows it. If it fails with the SPEC's exact type, **stop and ask**:
  the type is in the approved SPEC, so changing it is a SPEC change, and a cast is not allowed.
- The library may take `writeFile` from the shared `fs.promises` object at call time, so that `removeFlush` reaches
  it [L, dist code read, SPEC § Open questions]. If it copied the function when loaded, or writes another way
  (`writeFileSync` with `flush`, `FileHandle.sync`), B11/B14 still fail outside the sandbox: stop and ask (step 4).
- B11 and B14 cannot run in the AI sandbox (`*.sqlite*` reads denied) [L, tried 2026-12-21]. Only the owner's run
  outside it settles them, and their other [L] test assumptions have never been run [?].
- Lint on the copy without `flush` (`no-dynamic-delete`, unused variables in a rest pattern) and on the method
  reference (`unbound-method`): pick a form the existing rules accept. Never add an `eslint-disable` that would hide a
  real problem.
- An `async` `withoutFlush` would quietly break the "same promise" tests: step 1 says plain function.
- `pnpm test:prove` shows B10/B11/B14 as not proven (linked `node_modules`) [L]. The owner has accepted this [V, owner];
  `readable` is not widened.
- Size: 5 steps, two small files. No split.

## Open questions
- The owner should know before implementation (no decision needed unless it fails): step 4 needs the owner to run
  the B11 and B14 test files outside the AI sandbox, because the sandbox denies reads of `*.sqlite*` files. Those two
  criteria cannot be shown green inside an AI session.
- If B11 or B14 still fail outside the sandbox, or the `node:fs` type check fails with the SPEC's `FilePromises`,
  every fix needs the owner (a SPEC or ADR change). The implementer stops and asks instead of choosing.

## Check commands
- `pnpm check:fast` after each step. Single files: `pnpm exec vitest run <file>`.
- `pnpm exec vitest run src/actual-sync` after step 2. `pnpm test:prove` and `pnpm check` before `/end-session`.
- Owner, outside the sandbox: `pnpm exec vitest run src/actual-sync/create-client.offline-budget.test.ts src/actual-sync/create-client.download.test.ts`.
