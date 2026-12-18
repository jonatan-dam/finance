# Plan: T041 Planner web: tests for the generated client files and forbidden tokens

Spec: `src/planner-web/SPEC.md` § Interactive pages (T039), criteria W47 and W48. Tests only, one new file,
no new dependency.

**Route:** implement this in an ad-hoc session on the task branch, not with `pnpm task`. The runner aborts
the implement phase when a `*.test.ts` file changes after the plan gate (see Risks).

Below, "the test file" is `src/planner-web/planner-web.client-files.test.ts`.

## Steps (at most 7)

1. **Set up the test file and the drift tests (G1, G2, G3, G5)**: the test file.
   - Read the text and `mtimeNs` of `client-files.ts` at the top level, **before** the generator loads, then
     load it with `await import("./build-client.js")`. A static import is hoisted: if the generator ever
     wrote on import, it would repair the drift before G1 compared anything.
   - G1: `expect(buildClientFiles(readClientSources()), "<message>").toBe(committed)`. The message says that
     `client-files.ts` is out of date and to run `pnpm build:client`.
   - G2: two runs are equal, and a run on the same entries in reverse key order is equal too. Afterwards the
     text and `mtimeNs` of `client-files.ts` are unchanged.
   - G3: list `client/` with `readdirSync` in the test, not with `readClientSources`. Every entry ends in
     `.ts`, there is at least one, and the sorted names with `.js` for `.ts` equal the sorted keys of
     `CLIENT_FILES`.
   - G5: `scripts["build:client"]` in `package.json` is `node src/planner-web/build-client.ts`.

   Done when these tests pass.

2. **Parse check (G4)**: the test file. A helper `parseError(js): string | null` runs Node's own parser on
   the text and executes none of it: `spawnSync(process.execPath, ["--input-type=module", "--check"],
   { input: js, encoding: "utf8" })`. Null means exit code 0; otherwise it returns stderr. A failure to
   start the process throws.
   - Every `CLIENT_FILES` entry gives null; the failure names the entry.
   - `export const a = ;` is refused. `with (a) b;` is refused too, which shows that the text is parsed as a
     module and not as a script. A small valid module with an import passes.

   Done when these tests pass. If this Node does not take `--check` from standard input in module mode, use
   the fallback in Risks.

3. **Scanner and its own tests (F3)**: the test file. `findings(file, text): string[]` returns
   `<file>: <token>` for each rule broken.
   - **Text rules**, on the raw text with comments included, as W48 says "contains". Plain substrings:
     `innerHTML`, `outerHTML`, `insertAdjacentHTML`, `document.write`, `eval`, `.style`, `"style"`,
     `localStorage`, `sessionStorage`, `indexedDB`, `XMLHttpRequest`, `WebSocket`, `sendBeacon`,
     `postMessage`, `import(`, `location`, `.submit(`, `https:`. `Function` is matched as a whole word
     (`/\bFunction\b/`), because W48 calls it an identifier.
   - **Syntax rules**, on `ts.createSourceFile(file, text, ts.ScriptTarget.ES2024)`:
     - an assignment to an `on…` property: a `BinaryExpression` whose operator is between
       `SyntaxKind.FirstAssignment` and `LastAssignment`, and whose left side, with parentheses removed, is
       a property access or an element access with a string literal, with a name that matches `/^on[a-z]/`;
     - a string that starts with `//`: `ts.isStringLiteralLike(node)` or `ts.isTemplateHead(node)` with
       `node.text.startsWith("//")`.
   - One table (`it.each`) with a row per rule: a synthetic snippet that must be reported with that token,
     and a near miss that must give no finding. Near misses include `el.onclick === null` for the assignment
     rule, a `//` comment and the string `"/a//b"` for the string rule, `isFunction` and `function` for
     `Function`, and `textContent` for `innerHTML`. The assignment rule also gets `el["onclick"] = f` and
     `el.onclick ||= f` as reported snippets, and the string rule a template literal.
   - A check that the table has a row for every rule, so that a rule cannot be added without a test.

   Done when every row passes.

4. **Scan the real files (F1, F2)**: the test file.
   - F1: collect `findings` over every file in `client/` (the test's own listing from step 1) and over every
     **value** of `CLIENT_FILES`, named `client/<name>.ts` and `CLIENT_FILES["<name>.js"]`. Expect `[]`.
     Scan the imported values, not the text of `client-files.ts`: there the JavaScript is JSON-escaped, so
     `"style"` is written `\"style\"` and a text search would miss it.
   - F2: collect every `http:` with its file name. The sources have exactly one, in `client/dom.ts`, and
     `CLIENT_FILES` exactly one, in `dom.js`. In both, `http://www.w3.org/2000/svg` is there once.

   Done when these tests pass.

5. **Show that the tests can fail, then check everything**: no file is left changed.
   - By hand, one at a time: add a harmless statement to a client source (G1 must fail with the
     `pnpm build:client` message), and add `location` in a comment in a client source (F1 must fail and name
     the file and the token). Undo each with an edit, and confirm with `git diff --stat`.
   - Run `pnpm check`, then compare `git diff --name-only main...HEAD` with C1.

   Done when `pnpm check` passes and the diff holds only the files C1 allows.

## Files to touch
- `src/planner-web/planner-web.client-files.test.ts` (new): everything above.
- `docs/tasks/T041-client-files-static-tests.md` (Progress) and `docs/STATUS.md`: through `/end-session`.
- Not touched: `client/`, `client-files.ts`, `build-client.ts`, `package.json`, SPEC, existing tests and
  `tests/helpers/`. The scanner stays in the test file, as `paths:` has no other file.

## Acceptance criteria
- [ ] G1 generated text equals the committed file, with the message: met by step 1, checked by the test file
      and by hand in step 5.
- [ ] G2 same text from two runs and from another key order, no file written: met by step 1, checked by the
      test file.
- [ ] G3 keys of `CLIENT_FILES` match the directory: met by step 1, checked by the test file.
- [ ] G4 every entry parses as an ES module, a broken source is refused: met by step 2, checked by the test
      file.
- [ ] G5 `build:client` as in the SPEC: met by step 1, checked by the test file.
- [ ] F1 no forbidden token, the failure names file and token: met by steps 3 and 4, checked by the test file
      and by hand in step 5.
- [ ] F2 `http:` once in the sources and once in `CLIENT_FILES`: met by step 4, checked by the test file.
- [ ] F3 every rule reports its snippet and not its near miss: met by step 3, checked by the test file.
- [ ] C1 `pnpm check` passes and the diff is limited: met by step 5, checked by `pnpm check` and
      `git diff --name-only main...HEAD` (this plan file is one more document, see Risks).

## Risks
- **The runner cannot finish this task.** Its implement phase aborts on a new `*.test.ts` file after the plan
  gate [V: `scripts/task.mjs`, `postcondition`, and `frozen_test_globs` in `.claude/roles.json`, read
  2026-12-18]. Mitigation: stop the runner after this plan and follow the task file: ad-hoc session, then
  `/review-task T041` and `/security-pass T041`.
- **C1 does not name this plan file**, because the task was written for a route without a plan phase.
  Reading used here: `docs/tasks/T041-plan.md` is part of the task's own documents [U]. The owner can drop it
  from the branch if C1 is meant literally.
- **`node --input-type=module --check` with the text on standard input** was not run in this session, as it
  needed an approval that nobody could give [U]. Fallback: a child process with `--experimental-vm-modules`
  that builds a `vm.SourceTextModule` from standard input and does not evaluate it. T039 used
  `vm.SourceTextModule` for this by hand [V: T039 Progress]. Do not fall back to the pinned `typescript`
  alone: its syntax diagnostics accept `with (a) b;`, a top-level `return` and a double `let`
  [V: run locally 2026-12-18, typescript 6.0.3].
- **A real deviation.** None is expected: a read-only run today gave the committed text, also with reversed
  keys, and found no token of the text rules and one `http:` on each side [V: run locally 2026-12-18]. The
  two syntax rules were not run on the real files [U]. If a test finds a deviation, stop and report it.
- **The generator writes when it is the main file.** In the test runner `import.meta.main` is false [L: the
  installed runner sets `main: false` on its module meta; not run]. The read before the import and the
  `mtimeNs` check in step 1 catch a change in that.
- **Substring rules are strict.** `evaluation` or `allocation` in a client file, also in a comment, would be
  reported. This is W48 as written, and no file has such a word today. Loosening it is a SPEC change, not a
  change to the test.
- **The scan is a guard against mistakes, not a proof.** It does not see a name built at run time, an escaped
  identifier, or `setAttribute` with an `on…` name; W48 does not list these. The CSP and the DOM tests
  (W59) cover part of it [L].

## Check commands
- `pnpm test -- src/planner-web/planner-web.client-files.test.ts` while working
- pnpm check:fast after each step; pnpm check before /end-session
