# Plan: T032 Planner-web: main.ts and resolving named secret references

Specs: `src/planner-web/SPEC.md` § Startup, `src/secret-refs/SPEC.md`, `src/store/SPEC.md` § Access link
file, `src/config/SPEC.md` § Access link file; ADR 0010 (amendment) and ADR 0012.

## Before implementation: two things for the owner

Do not approve the plan gate yet. The implement phase cannot end green until both are done.

- **P1 The planner-web tests are missing.** The tests gate was approved at the hand-off commit `e2bb9d6`,
  where the tests phase was still in progress [V: approvals log, task Progress]. W33–W45 have no tests, and
  `planner-web.exports.test.ts`, now frozen, still forbids `main.ts` and the imports that `run.ts` needs
  [V: the file]. Any correct implementation therefore fails `pnpm check`. Send the task back with
  `pnpm task unblock T032 tests`, before any code is written. The tests session follows "Next step" in the
  task's Progress. The runner then comes back to this phase, which checks this plan against the new tests.
- **P2 `package.json` needs two scripts (W45), and no role in this task may write that file**: the
  implementer may only with `allow_deps: true` [V: `.claude/roles.json`, guard]. Recommended: the owner
  commits these two lines on the task branch. Setting `allow_deps: true` also works, but it allows more than
  the task needs.
  - `"finance:web": "node src/planner-web/main.ts"`
  - `"finance:demo": "node src/planner-web/demo-main.ts"`

## Design (decisions for the implementer)

Store and secret-refs:
- D1 Both readers open with `O_RDONLY | O_NOFOLLOW | O_NONBLOCK`, then `fstat` the open descriptor, read a
  bounded number of bytes and close in `finally`. No check on the path before the open, so nothing can be
  swapped in between.
- D2 `openSecrets` keeps the resolved (`realpath`) directory and reads from it, so a symbolic link that is
  changed later cannot lead into the repository. Compare with `resolved === repo` or a prefix of
  `repo + "/"`; take care when `repo` is `/`.
- D3 Split paths on `/` and `\` when looking for `..`, as store's `checkAbsolutePath` does. Otherwise a path
  that passes here could make `openStore` throw.
- D4 Text: `TextDecoder("utf-8", { fatal: true, ignoreBOM: true })`, then refuse a leading U+FEFF and any
  NUL. `key` checks `bytes` first and returns a new `Uint8Array`, not a view on Node's shared buffer pool.
- D5 Link file, `write`: `ENOENT` means free; any other open error, or other content, is `not-replaceable`.
  `remove`: `ENOENT` and `ELOOP` (a symbolic link) give ok; other errors give `io-failed`. Compare the whole
  content with the link pattern plus `\n`. In JavaScript `$` without the `m` flag does not match before a
  final line break, so the SPEC's pattern is safe as written.

`run.ts` (the only file that may import facts, tax, store and secret-refs, so all of this stays in it):
- D6 An outer function catches everything and never rejects, also when `err` itself throws. The inner one runs
  the steps and pushes a closer for each thing it opens: store, link file, server. Closers always run in
  reverse order, which is the SPEC's stop order. Each runs even if another one throws.
- D7 `announce` has three states: hold (until step 10), deliver, and stopped (ignore). The last one prevents a
  login that is still in flight from writing the link file again after it was removed.
- D8 Create the link-file object in step 3. It touches no disk, and a path that store refuses then fails
  before any secret is read.
- D9 Every error and warning goes through one helper that splits on `\n` and puts `finance: ` before each
  line. The ready line, the demo line and the JSON log lines have no prefix. Write each log line from a new
  object with the four keys in SPEC order. Only an error's `kind` (and the listen `code`) is ever printed:
  `TablesError` carries a path.
- D10 `key.fill(0)` in a `finally` around the awaited `openStore`.
- D11 Pinned values: look ids up in `allFacts` (`getFact` throws on an unknown id). A fact with status
  `unknown` counts as missing. URL: the text before the first white space. Sizes: `^[0-9]+$`, then `Number`;
  store rejects 0 and unsafe numbers itself (`invalid-source`).

Entry files and demo:
- D12 Each entry file repeats the resolve hook of `src/facts/due-main.ts`, because a shared file could not be
  imported before the hook is in place. Order: hook, signal handlers, then `await import("./run.js")` or
  `"./demo.js"` (literal text, W1). Paths come from `import.meta.url`, never from the working directory. Set
  `process.exitCode`, and never call `process.exit`.
- D13 The demo takes the secret names from the references in the example config. `chmod` after `mkdtemp` and
  `mkdir`, so the modes do not depend on the umask. Deletion is in `finally`.
- D14 Cases the SPEC leaves open [U: decision]: a demo source without the marker gives `finance: demo files are
  not marked as synthetic`; a directory that cannot be deleted gives `finance: unexpected error` and 1.

## Steps (at most 7)
1. Config field: `access_link_file` in the `planner_web` schema, optional, with the existing
   `isAbsoluteNoDotDot` check; add the SPEC's synthetic value to the example config. Files:
   `src/config/schema.ts`, `config/example.json`. Done when the LF tests pass and all other config tests
   still do.
2. Access link file (D1, D5): atomic write through a temporary file with `wx`, mode `0o600`, flush and rename;
   `remove`. Files: `src/store/access-link-file.ts`, `src/store/index.ts`. Done when
   `access-link-file.test.ts` and the store boundary tests pass.
3. Secret references (D1–D4): directory checks, file reading, typed values, messages. Files:
   `src/secret-refs/directory.ts`, `read.ts`, `messages.ts`, `index.ts`. Done when all secret-refs tests pass,
   except the one on who imports the module (step 4).
4. Composition root without tables (D6–D10): the four constants, steps 1–5 and 7–10, log, stop and messages;
   the rules are built with `null` tables. Files: `src/planner-web/limits.ts`, `src/planner-web/run.ts`. Done
   when the tests for W33–W35 and W37–W42 and W44 pass, and the whole SR1 test.
5. Withholding tables (D11): pinned source, load, parse, and the two warnings. File: `src/planner-web/run.ts`.
   Done when the W43 tests pass.
6. Command (D12): `src/planner-web/main.ts`. Done when the W36 tests pass (another working directory,
   `SIGTERM`, `SIGINT`, exit codes).
7. Demo (D13, D14): `src/planner-web/demo.ts`, `src/planner-web/demo-main.ts`. Done when W45 and W1 pass, and
   `pnpm check` is green.

## Files to touch
- `src/config/schema.ts`: one optional field
- `config/example.json`: `planner_web.access_link_file`
- `src/store/access-link-file.ts` (new), `src/store/index.ts`: the function replaces the stub
- `src/secret-refs/directory.ts`, `read.ts`, `messages.ts` (new), `index.ts`: replace the stubs
- `src/planner-web/limits.ts`: `STORE_KEY_BYTES`, `STORE_BUSY_TIMEOUT_MS`, `MAX_SCENARIO_BYTES`,
  `MAX_BASELINE_BYTES`
- `src/planner-web/run.ts`, `main.ts`, `demo.ts`, `demo-main.ts` (new)
- Not touched: `src/planner-web/index.ts`, all tests, helpers and fixtures, SPEC and CLAUDE.md files, `data/`.
  `package.json` is for the owner (P2).

## Acceptance criteria
Tests marked "P1" do not exist yet.

- [ ] W1 exports unchanged, imports as listed: met by steps 4–7, checked by `planner-web.exports.test.ts` (P1:
      amendment)
- [ ] W33 one working link, then the next one: met by step 4, checked by P1
- [ ] W34 a scenario is still there in the next run: met by step 4, checked by P1
- [ ] W35 stop closes server and store, result 0: met by step 4, checked by P1
- [ ] W36 the command as a child process: met by step 6, checked by P1
- [ ] W37 each startup error: met by step 4, checked by P1
- [ ] W38 all bad secrets listed, no store file before step 7 of the SPEC: met by step 4, checked by P1
- [ ] W39 no values or tokens on stderr: met by steps 4 and 5, checked by P1
- [ ] W40 unexpected exception: met by step 4, checked by P1
- [ ] W41 link file mode, updates and removal: met by steps 2 and 4, checked by P1
- [ ] W42 a second run and other files: met by steps 2 and 4, checked by P1
- [ ] W43 tables and rules: met by steps 4 and 5, checked by P1
- [ ] W44 one JSON line per request: met by step 4, checked by P1
- [ ] W45 demo, and the two scripts: met by step 7 and P2, checked by P1
- [ ] SR1 exports and boundaries: met by steps 3 and 4, checked by `secret-refs.boundaries.test.ts`
- [ ] SR2, SR13 directory checks: met by step 3, checked by `secret-refs.directory.test.ts`
- [ ] SR3–SR9, SR11 values, modes, sizes, keys, no cache: met by step 3, checked by `secret-refs.values.test.ts`
      and `secret-refs.properties.test.ts`
- [ ] SR10 messages: met by step 3, checked by `secret-refs.messages.test.ts`
- [ ] SR12 examples S1–S10: met by step 3, checked by the values and directory tests
- [ ] AL1–AL7 link file: met by step 2, checked by `src/store/access-link-file.test.ts`
- [ ] LF1–LF3 config field: met by step 1, checked by `config.access-link-file.test.ts`, `config.planner.test.ts`
      and `config.planner-types.test.ts`

## Risks
- P1 and P2 above: the task cannot be finished as it stands [V]. If the implement phase starts anyway, stop
  and write `TEST-DISPUTE:` in Progress about `planner-web.exports.test.ts`. Do not work around the test.
- Once code is on the branch, a reopened tests phase may no longer change any `index.ts` or `types.ts`
  [V: `scripts/task.mjs`]. That is one more reason to write the tests first.
- The W-tests will run for the first time against this code. If one contradicts the SPEC, dispute it.
- The two SPEC questions in Progress (the T014 tests PL1 and PL14, and who may import the entry files) were
  part of the approved commit, so this plan takes both as confirmed [L].
- The frozen literal check: the four new constants, 0, 1 and the file modes equal no value in `data/`
  [V: run 2026-12-16]. Other new numbers need the same check.
- Derived store keys and strings read from secret files stay in memory; only the key array is overwritten
  [V: secret-refs SPEC, Out of scope].
- An access link file whose path has `..` between backslashes passes config but not store. With D8 it gives
  `unexpected error` before anything is opened [V: code]. The follow-up is one line in config's check.
- Parsing the real tables file (21 MB of text) at startup has not been timed [U].
- Whether `pnpm` passes `SIGTERM` on is [U]; W36 tests the `node` command.
- Security review: ask it to look at D1, D2, D6, D7 and D9.

## Check commands
- `pnpm test <file>` for the step's tests; `pnpm check:fast` after each step. It stays red until step 7,
  because the new tests go red and green step by step. `pnpm typecheck` and `pnpm lint` pass at every step.
- `pnpm check` before `/end-session`. The child-process tests (W36) need a real `node` process and loopback.
- By hand after the merge, by the user of the app: `pnpm finance:demo`, open the link, stop with Ctrl+C.
