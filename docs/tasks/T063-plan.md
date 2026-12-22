# Plan: T063 Planner page: start Node.js with --disable-sigusr1

Spec: `src/planner-web/SPEC.md` § Startup, "Check of the start" (W36, W45, W104 to W106, Y11 to Y13). The approved tests
are frozen. The scripts in `package.json` already have the flag, so only the two entry files change. No dependency,
config option or fact is added.

## Steps (at most 7)
1. Check of the start in the page's entry file: `src/planner-web/main.ts`. Done when the W104 and W106 tests in
   `src/planner-web/planner-web.startup-flag.test.ts` and the W36 tests in
   `src/planner-web/planner-web.startup-command.test.ts` pass.
   - A module has no top-level `return`, and W1 forbids `process.exit` in the entry files. So the steps go in one function
     `async function main(): Promise<0 | 1>`, and the last line of the file is `process.exitCode = await main();`, as in
     `src/push-command/main.ts`.
   - The first thing `main` does: when `process.execArgv` does not include `--disable-sigusr1`, write
     `finance: start Node.js with --disable-sigusr1` and a line feed to stderr, and give 1.
   - Then, in today's order and otherwise unchanged: the resolve hook, the signal handlers with `stopped`,
     `await import("./run.js")`, and `runPlannerWeb` with the same arguments. Its result is what `main` gives.
   - Move the hook and the handlers into `main`; at the top level they would run before the check. Only constants and
     the static imports of Node's own modules stay outside.
   - Keep the `process.off` in the stop handler. The push command has none, on purpose; here a second signal ends the
     process.
   - Correct the comment at the top: the command has the flag, and the check comes before the hook. Name ADR 0017 at the
     check and say that `NODE_OPTIONS` does not count.
2. The same in the demo's entry file: `src/planner-web/demo-main.ts`. Done when all of
   `src/planner-web/planner-web.startup-flag.test.ts`, `src/planner-web/planner-web.startup-command.test.ts`,
   `src/planner-web/planner-web.demo.test.ts` and `src/planner-web/planner-web.exports.test.ts` pass.
   - The same form and the same line on stderr. `runDemo` keeps its arguments, and no environment is passed on.
   - The check is repeated, not shared: a shared file could not be loaded before the hook, and the SPEC puts it out of
     scope.
3. All checks: no new files, only fixes in the two files above. Done when the commands under Check commands pass, apart
   from B11 and B14 inside the AI sandbox.

## Files to touch
- `src/planner-web/main.ts`: the check of the start, the rest moved into `main`, the comment.
- `src/planner-web/demo-main.ts`: the same.
- `docs/tasks/T063-planner-disable-sigusr1.md` (Progress) and `docs/STATUS.md` at `/end-session`.

## Acceptance criteria
- [ ] W36 (amended) the command with the flag starts, stops on SIGTERM and SIGINT with 0, and gives 1 without
      `FINANCE_CONFIG`: met by step 1, checked by `src/planner-web/planner-web.startup-command.test.ts`
- [ ] W45 (amended) the two scripts exactly as in the SPEC, no new dependency, and the demo's entry file works as before:
      the scripts are done already, the entry file is met by step 2; checked by `src/planner-web/planner-web.demo.test.ts`,
      `src/planner-web/planner-web.startup-command.test.ts` and `git diff main -- package.json pnpm-lock.yaml`
- [ ] W104 `main.ts` without the flag, or with it only in `NODE_OPTIONS`, is refused before anything else: met by step 1,
      checked by `src/planner-web/planner-web.startup-flag.test.ts`
- [ ] W105 the same for `demo-main.ts`, and its temporary root stays empty: met by step 2, checked by
      `src/planner-web/planner-web.startup-flag.test.ts`
- [ ] W106 SIGUSR1 opens no inspector in the running page: met by step 1 (it passes already and must keep passing),
      checked by `src/planner-web/planner-web.startup-flag.test.ts`

## Risks
- `pnpm check:fast` and the Stop hook run only tests that import a changed file. No test imports the entry files, so
  they can be green while the W104 and W105 tests fail [L]. Mitigation: run the test files by name after every step.
- `pnpm test -- <files>` ran all 249 test files in this session instead of the named ones. `pnpm test <files>`, without
  the `--`, ran only those, in a few seconds [L, tried on 2026-12-22]. Mitigation: the commands below use the second
  form.
- Code left at the top level above the check, or a static import of an app file, breaks "before everything else".
  Mitigation: the tests that run a copy of one entry file alone fail on an app file that is loaded too early. No test
  sees handlers or a hook that are installed too early, so the review reads the order.
- The check sees only that the flag is there. `--inspect`, or a later option that turns the flag off, is out of scope in
  the SPEC. Mitigation: § Startup states the requirement for whoever starts `node` directly.
- A page started before the upgrade keeps running without the flag, and a service without the flag stops starting.
  Mitigation: both are stated in the SPECs as intended; the hand-off repeats that a running page must be restarted
  before first use of the push command.
- The plan was not tried out as code, because this role writes only plan files. The tests phase proved the tests with a
  throwaway implementation [L].

## Open questions
None

## Check commands
- After steps 1 and 2: `pnpm check:fast`, and at the same time
  `pnpm test src/planner-web/planner-web.startup-flag.test.ts src/planner-web/planner-web.startup-command.test.ts src/planner-web/planner-web.demo.test.ts src/planner-web/planner-web.exports.test.ts`.
  After step 1 the three W105 tests still fail.
- Step 3: `git diff main -- package.json pnpm-lock.yaml` shows only the two scripts; then `pnpm check` before
  `/end-session`. Inside the AI sandbox it stops at `pnpm test` because of B11 and B14, so run its later steps each on
  their own there.
