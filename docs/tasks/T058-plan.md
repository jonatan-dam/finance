# Plan: T058 Actual sync: client with the real library

Spec: `src/actual-sync/SPEC.md#library-calls` ("The program", "What the program may read", "The client", "The
dependency"). Type feature, risk security, `allow_deps: true` (only `@actual-app/api` 26.12.0).

State at planning (2026-12-21, run by the planner): the B16 tests (`library-fetch.t058.test.ts`,
`library-calls.t058.test.ts`) already pass on the merged T057 code. Every B15 test in `create-client.boundaries.test.ts`
fails because `create-client.ts` and `library-main.ts` are missing and `index.ts` still holds the stub. The
`package.json` test and the B10, B11 and B14 tests fail because the package is not installed.

## Steps (at most 7)
1. Add the dependency: `package.json`, `pnpm-lock.yaml`. Done when `create-client.dependency.test.ts` passes and
   `pnpm install --frozen-lockfile` succeeds with `pnpm-workspace.yaml` unchanged.
   - Run `pnpm add --save-exact @actual-app/api@26.12.0`, so that it lands in `dependencies` and nowhere else.
     The sandbox needs the npm registry host for this one command.
   - Do not touch `pnpm-workspace.yaml`. If the install fails because of `minimumReleaseAge`, `trustPolicy`,
     `strictDepBuilds`/`allowBuilds: {}` or `blockExoticSubdeps`, **stop and ask** (SPEC "The dependency"). Give
     no package permission for an install script, and add no exception.
   - Compare the new lockfile entries with the fact `actual.api.dependencies`: 5 direct and 29 indirect packages,
     no install script, and the only native code is the prebuilt `better-sqlite3`. Note each difference in
     Progress as [V] from the lockfile, dated. Do not change `data/facts.json` (no label upgrade without a primary source).
   - Check that `node_modules/.pnpm/better-sqlite3@*/node_modules/better-sqlite3/prebuilds/` has the binary for
     this platform. If it doesn't, stop and ask.
2. `create-client.ts` (new): `src/actual-sync/create-client.ts`. Done when the "exports exactly", "entry",
   "readable", "normalised" and "imports no package" tests of `create-client.boundaries.test.ts` pass.
   - It imports only `dirname`/`join` from `node:path`, `fileURLToPath` from `node:url`, and `./library-client.js`
     and `./library-process.js`. Nothing else, so there are no other built-ins and no package.
   - `actualLibraryProgram()`: `dir = dirname(fileURLToPath(import.meta.url))`, `entry = join(dir, "library-main.ts")`,
     `readable = [dir, join(dir, "..", "..", "node_modules")]`. `join` normalises. Nothing comes from `repoDir` or config.
   - `createActualClient(options) = createLibraryClient(options, libraryStarter(actualLibraryProgram()))`, so it
     throws `RangeError` exactly where those two do. No other export, no side effect at load, and no
     identifier or text `process` outside the specifier `./library-process.js` (P13/L1 in `push.boundaries.test.ts`).
3. `library-main.ts` (new): `src/actual-sync/library-main.ts`. Done when "library-main.ts exports nothing",
   "imports the package", "imports no other built-in" and "imports no package but @actual-app/api" pass, and P13
   ("no computed import") still passes.
   - Its only static import is `registerHooks` from `node:module`. The hook retries a failed relative `.js`
     specifier with `.ts`, as in `src/planner-web/main.ts`, because Node.js runs the `.ts` files as they are.
   - After that it loads `./library-fetch.js`, `./library-calls.js` and `./library-serve.js` with `await import("…")`,
     each a string literal. No computed import, and the word `createRequire` does not appear: `hasComputedImport`
     flags it.
   - It calls `serveLibrary(libraryCalls(load))`. `load(start)`:
     `guarded = guardFetch(start.serverUrl, globalThis.fetch.bind(globalThis))`, then
     `globalThis.fetch = guarded.fetch`, and **only then** `await import("@actual-app/api")` (literal). The library
     is the module itself when its `init` is a function, otherwise `default`, as in the test helper's `loadApi`. It
     is cast through `unknown` to `ActualLibrary`, and `refused` is `guarded.refused`. No `console`, no output, no export.
4. Export from `index.ts`: `src/actual-sync/index.ts`. Done when "defined in create-client.ts and nowhere else",
   "no source file imports library-main.ts" and "loading index.ts in Node.js loads create-client.ts, but neither
   library-main.ts nor the package" pass, together with the index lists in `push.boundaries.test.ts`.
   - Remove the stub function and its two `import type` lines. Add `export { createActualClient } from "./create-client.js";`.
     Keep `export type { ActualClientOptions } from "./library-client.js";`. Export nothing else new.
5. B15 and B16 green, the old points still hold. Done when `pnpm test -- src/actual-sync` passes, apart from the
   real-library files covered in step 6.
   - This includes the symbolic-link test on `src/actual-sync` and the installed `node_modules`. pnpm's links
     should stay inside `node_modules/.pnpm` [L]. A link that leads out (for example into a global store) or leads
     nowhere is a reason to **stop and ask**. Do not widen `readable`.
   - B1 to B9, B12, B13, L1 to L16 and M1 to M5: the existing test files of the module must stay green, unedited.
6. The real library: B10, B11, B14. Done when `create-client.real-library.test.ts`,
   `create-client.offline-budget.test.ts` and `create-client.download.test.ts` pass.
   - Run them one at a time with `pnpm test -- <file>`. If one fails because of the library or the limits of
     §Library process, **stop and ask** (SPEC): package resolution under `--permission`, a native add-on refused,
     a different budget layout or migration table than the test's [L] assumptions, and so on. Loosen no limit,
     edit no approved test, and add nothing to `readable`. Record the failure text without paths or data in Progress.
   - If B11 or B14 fail only because the AI sandbox denies reads of `*.sqlite` files [U], note it in Progress as
     "not run in the sandbox". The owner then runs them outside the sandbox at the gate. No workaround.
7. Full check and hand-off: `docs/STATUS.md`, the task's Progress. Done when `pnpm check` passes, or every
   failure is recorded with its output.
   - Run `pnpm test:prove` again. The 15 tests that were unproven at the tests gate must pass now.

## Files to touch
- `package.json`: `@actual-app/api` at exactly `26.12.0` in `dependencies` (through `pnpm add --save-exact`).
- `pnpm-lock.yaml`: the new packages (generated).
- `src/actual-sync/create-client.ts`: new; `createActualClient`, `actualLibraryProgram`.
- `src/actual-sync/library-main.ts`: new; the program (resolve hook, guarded `fetch`, then the library).
- `src/actual-sync/index.ts`: stub replaced by the re-export from `create-client.ts`.
- `docs/STATUS.md`, `docs/tasks/T058-actual-sync-real-library-client.md` (Progress only).
- Not touched: `pnpm-workspace.yaml`, `library-fetch.ts`, `library-calls.ts` (B16 already passes), every test file
  and `tests/helpers/*`, SPEC, `data/`.

## Acceptance criteria
- [ ] B10 real library through `createActualClient` against localhost servers: `unauthorized`, `redirected` (second
      server gets nothing), `unreachable`, only `actual-lock` left after `close`: met by steps 1–4 and 6. Checked by
      `src/actual-sync/create-client.real-library.test.ts`.
- [ ] B11 invented budget without a server, only `init`/`downloadBudget`/`getBudgets`/`sync` replaced; reads,
      writes, long `imported_id`, 2005/2035 dates, duplicate of a hand-typed entry: met by steps 1, 3 and 6. Checked by
      `src/actual-sync/create-client.offline-budget.test.ts`.
- [ ] B14 download from a localhost server, unknown old migration gives `incompatible`, the unchanged file gives
      neither `incompatible` nor `invalid-response`, only `actual-lock` left: met by steps 1–4 and 6. Checked by
      `src/actual-sync/create-client.download.test.ts`.
- [ ] B15 exports, the four files, imports and built-ins, `actualLibraryProgram()` paths, symbolic links,
      `package.json` and `pnpm-workspace.yaml`: met by steps 1–5. Checked by
      `src/actual-sync/create-client.boundaries.test.ts`, `src/actual-sync/create-client.dependency.test.ts` and
      `src/actual-sync/push.boundaries.test.ts`.
- [ ] B16 `blob:` addresses, `"opaqueredirect"`, calls before or after a failed `open`, wrong form after a refusal,
      W15 to W17: already met by the merged code, kept by step 5. Checked by
      `src/actual-sync/library-fetch.t058.test.ts` and `src/actual-sync/library-calls.t058.test.ts`.
- [ ] B1–B9, B12, B13, L1–L16, M1–M5 still hold: step 5. Checked by `pnpm test -- src/actual-sync`.
- [ ] Real-library tests run in `pnpm test`/`pnpm check`/CI with their own time limit: step 7. Checked by
      `pnpm check` (the tests already set `GENEROUS_MS`).

## Risks
- Install refused by the supply-chain settings (`strictDepBuilds` with `allowBuilds: {}`, age, trust): stop and ask.
  The fact `actual.api.node_runtime` says there is no install script in the four main packages [V], but not every
  indirect one was checked [?] (fact `actual.api.dependencies`).
- Resolving the bare specifier `@actual-app/api` from `src/actual-sync/library-main.ts` under `--permission`, when
  only `src/actual-sync` and `node_modules` are readable: Node's resolver may need to look at `src/node_modules`
  or the repository's `package.json`, outside `readable` [U]. The planner's guard did not allow an experiment in a
  temporary directory. The test programs avoid this question because they import the resolved file address. If the
  import is denied: stop and ask. Do not use `createRequire` (P13 forbids it), and do not widen `readable` (SPEC).
- The `.js`-to-`.ts` resolve hook under `--permission`: the B11 and B14 test programs use the same hook under the
  same limits, so both work or both fail together [L].
- The package's exports may be CommonJS. The `init`-or-`default` choice covers both forms [L].
- Symbolic links in `node_modules` that lead out of it or nowhere would fail B15. pnpm's default layout keeps them
  inside `node_modules/.pnpm` [L]: stop and ask if not.
- The [L] assumptions of the B11 and B14 tests (budget directory with `db.sqlite` and `metadata.json`, table
  `__migrations__`, `messages_clock`, `serverVersion: null` offline, protobuf sync answer) are not run yet. A
  mismatch is a failure "because of the library": stop and ask, and do not edit the tests.
- The AI session's sandbox denies reading `*.sqlite` files, so B11 and B14 may not run there [U]: record it, and the
  owner runs them outside the sandbox.
- A prebuilt `better-sqlite3` binary for this platform and Node.js 26 is expected (N-API) [V] per fact
  `actual.api.node_runtime`, but it was never run [?]. Without it, B10 cannot show that the native code loads: stop and ask.
- Size: 7 steps. Steps 2 to 4 are small files. Most of the uncertainty is in steps 1 and 6, which only need running,
  not writing. No split proposed.

## Open questions
- For the owner to know before the implement phase (no decision needed unless it happens): the AI sandbox denies
  reading `*.sqlite` files. B11 and B14 work on a `db.sqlite` in a temporary directory, so they may only be provable
  when the owner runs `pnpm test` outside the sandbox [U].
- If Node's permission model refuses the bare import of `@actual-app/api` from `library-main.ts` (Risks), every option
  needs the owner: a SPEC change to `readable`, or another way to name the package. The implementer stops and asks
  instead of choosing.

## Check commands
- `pnpm check:fast` after each step. `pnpm test -- <file>` for the files named in each step.
- `pnpm test -- src/actual-sync` after step 5. `pnpm test:prove` and `pnpm check` before `/end-session`.
