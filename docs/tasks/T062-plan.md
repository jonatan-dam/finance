# Plan: T062 Actual sync: push command entry with signal handling and the check by hand

Spec: `src/push-command/SPEC.md` §Entry file (PE1 to PE9, E1 to E7) and `src/actual-sync/SPEC.md` §The client: message
channel (M6, M7). The approved tests are frozen. The new code is one file, `src/push-command/main.ts`, and one script in
`package.json`. No dependency, config option or fact is added.

## Steps (at most 7)
1. Entry file, start check and frame: new `src/push-command/main.ts`. Done when the PE2 tests in
   `src/push-command/push-command.entry-start.test.ts` pass (E1, E2).
   - The only static imports are `registerHooks` from `node:module` and `join` from `node:path`. Nothing is exported.
   - A module has no top-level `return`, so the steps go in one async function that gives `0 | 1 | 2`. The last line of
     the file is `process.exitCode = await <that function>()`.
   - The first thing it does: when `process.execArgv` does not include `--disable-sigusr1`, write the line of the SPEC to
     stderr and give 1. This comes before the output listeners, the signal handlers, the resolve hook and any `import()`.
   - The prefix `finance push: ` and the text `unexpected error` are written out in this file. They cannot be imported
     from `output.ts`: PE1 allows only the two index files, and loading may be the very thing that failed.
2. Output, signals and loading: `src/push-command/main.ts`. Done when the PE8 tests in
   `src/push-command/push-command.entry-start.test.ts` pass.
   - In the order of the SPEC: an `error` listener that does nothing on `process.stdout` and on `process.stderr`; then
     the handlers; then the resolve hook; then the two `import()` calls.
   - `stopped` is a promise that the handler of SIGINT, SIGTERM and SIGHUP resolves. The handlers are registered with
     `process.on` and never removed. Do not copy the `process.off` of `src/planner-web/main.ts`: there a second signal
     ends the process, here it must not.
   - The resolve hook is the one of `src/planner-web/main.ts`: a relative `.js` specifier that fails is retried as `.ts`.
     It is repeated, not shared, because a shared file could not be loaded before the hook exists.
   - `await import("./index.js")` and `await import("../actual-sync/index.js")`, with literal specifiers, inside a `try`.
     The `catch` writes only `finance push: unexpected error` and gives 1. It does not use the error's text.
3. Run and end: `src/push-command/main.ts`. Done when all of `src/push-command/push-command.entry-start.test.ts`,
   `src/push-command/push-command.entry-server.test.ts` and `src/push-command/push-command.entry-signals.test.ts` pass.
   - `runPushCommand` gets `args` = `process.argv.slice(2)`, `env` = `process.env`, `repoDir` = two directories above
     `import.meta.dirname`, `out` and `err` = the line plus a line feed to stdout and stderr, `stopped`, and
     `createClient` = `createActualClient`.
   - Its result goes into `process.exitCode`. There is no `process.exit`, as step 6 of §Entry file says (see Open
     questions).
4. Script and comment: `package.json` and `src/push-command/types.ts`. Done when `git diff main -- package.json` shows one
   added line, and `pnpm test -- src/push-command/push-command.exports.test.ts` passes.
   - Add `"finance:push": "node --disable-sigusr1 src/push-command/main.ts"` after `finance:demo`. Change nothing else
     in the file, and do not touch the lockfile.
   - The comment of `stopped` in `types.ts` says "the follow-up's entry file wires it". Make it "the entry file wires
     it", as in the SPEC. The type does not change.
5. All checks: no new files, only fixes in the files above. Done when the commands under Check commands pass, apart from
   B11 and B14 inside the AI sandbox.
   - M6 and M7 pass without a code change; run them once to confirm. If one fails, stop and report it: no change of
     `src/actual-sync` is planned.
   - In the hand-off, write that the check by hand (H1 to H10) is still open and belongs to the user of the app. Leave
     its table empty.

## Files to touch
- `src/push-command/main.ts` (new): the entry file.
- `package.json`: the script `finance:push`.
- `src/push-command/types.ts`: one comment.
- `docs/tasks/T062-push-command-entry.md` (Progress) and `docs/STATUS.md` at `/end-session`.

## Acceptance criteria
- [ ] PE1 entry file, its imports, no export, no importer: steps 1 to 3; `src/push-command/push-command.exports.test.ts`.
      The script and "no new dependency": step 4; no test, so the review reads the diff of `package.json`. B15
      (`src/actual-sync/create-client.dependency.test.ts`) pins the dependencies.
- [ ] PE2 refused without the flag, before anything else: step 1; `src/push-command/push-command.entry-start.test.ts`
- [ ] PE3 another working directory, refusals, secrets directory in the repository: step 3;
      `src/push-command/push-command.entry-start.test.ts`
- [ ] PE4 the refusing server gives 2, with the real client: step 3; `src/push-command/push-command.entry-server.test.ts`
- [ ] PE5 stop signals, once, many times and to the group: steps 2 and 3;
      `src/push-command/push-command.entry-signals.test.ts` (see Open questions for the last 2 ms)
- [ ] PE6 SIGUSR1 opens no inspector: steps 1 and 3; `src/push-command/push-command.entry-signals.test.ts`
- [ ] PE7 closed stdout and stderr: steps 2 and 3; `src/push-command/push-command.entry-server.test.ts`
- [ ] PE8 a package that cannot be found: step 2; `src/push-command/push-command.entry-start.test.ts`
- [ ] PE9 examples E1 to E7: steps 1 to 3; the three `entry-*` test files, whose test names hold E1 to E7
- [ ] M6 memory of a line in pieces of one byte: no code; step 5 runs `src/actual-sync/library.channel-pieces.test.ts`
- [ ] M7 byte order mark: no code; step 5 runs `src/actual-sync/library.channel-pieces.test.ts` and
      `src/actual-sync/library.channel.test.ts`
- [ ] PC2 to PC11 still hold: step 5; `pnpm test -- src/push-command`
- [ ] Before merge, not a test and not a step here: the check by hand (H1 to H10), done by the user of the app on the
      finished branch, with generic results in the task file.

## Risks
- `pnpm check:fast` and the Stop hook run only tests that import a changed file. No test imports `main.ts`, so they can be
  green while the entry tests fail [L]. Mitigation: run the test files by name after every step.
- Tests of the entry file with the real library start several processes and are slow. Mitigation: they have a limit of
  120 s each; they passed 12 times with every core busy in the tests phase [L]. Do not shorten or retry them.
- A pending top-level `await` with nothing left to do ends Node.js with code 13, not 0, 1 or 2 [L]. During a run the
  library's process and the step timer keep the process going. Mitigation: `stopped` itself is never awaited in
  `main.ts`; PE5 and PE7 check the exit codes.
- If stderr is closed before the line of step 1 is written, there is no listener yet, because the SPEC puts the check
  first. The process then ends by the error, also with exit code 1 [L]. No budget copy exists at that point, so this is
  accepted.
- A copy of `src/planner-web/main.ts` would bring its `process.off` and lose the clean-up at a second signal. Mitigation:
  step 2 names it, and the tests of PE5 with many signals fail on it.
- The planner page still runs without `--disable-sigusr1` and holds the store key. It is outside this task: the
  follow-up task comes before first use (`src/push-command/SPEC.md` §Out of scope) [U: decision, owner].
- The plan was not tried out as code in this session, because this role may write only plan files. The tests phase
  proved the tests with a throwaway implementation [L].

## Open questions
- SPEC-QUESTION from the tests phase, with no answer recorded yet: PE5 and E7 want exit code 2 when signals keep coming
  "until the command ends", and step 6 of §Entry file says that the process is not ended by force. In about the last 2 ms
  Node.js has already removed the handlers, so a signal then ends the process and exit code 2 is lost [L]. The clean-up
  and the output are done by then. The choice:
  - **Recommended, and what this plan builds:** accept the window and keep step 6. Only many signals in quick
    succession can meet it, no budget copy is left, and all output is written. PE5 and E7 then get the words "until the
    budget copy is gone", which is what the approved tests check. That is a SPEC edit, which the plan and implement
    phases may not make. H9 can show the window, and its expected result needs the same exception.
  - The other way: end with `process.exit` once the output is written. This closed the window in the trial (0 of 90 runs
    [L]) but needs step 6 changed, and care that output to a slow or closed pipe is neither lost nor waited for without
    end. The approved tests accept both ways.

## Check commands
- After steps 1 to 3: `pnpm check:fast`, and `pnpm test -- src/push-command/push-command.entry-start.test.ts`; after step
  3 also `pnpm test -- src/push-command`.
- After step 4: `pnpm check:fast` and `git diff main -- package.json pnpm-lock.yaml`.
- Step 5: `pnpm test -- src/actual-sync/library.channel-pieces.test.ts src/actual-sync/library.channel.test.ts`, then
  `pnpm check` before `/end-session`.
