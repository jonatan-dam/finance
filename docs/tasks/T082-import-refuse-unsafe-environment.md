---
id: T082
title: "Import command: refuse to start with an unsafe Node.js environment"
module: import-command
type: feature
risk: security
spec: src/import-command/SPEC.md#entry-file
allow_deps: false
depends_on: [T081]
paths: []
created: 2026-12-26
source: security review of T081
---
## Goal
`src/import-command/main.ts` refuses to start when `NODE_TLS_REJECT_UNAUTHORIZED` or `NODE_DEBUG` is set. The first can turn
off the check of certificates, so that the signed token and the bank data could go to another server; the second can print the
path of each request, and so the `uid` of an account, to stderr. The refusal is one fixed message with exit code 1, and comes
before any other file of the app is loaded. Today § Starting the command only asks this of whoever starts the command. This is
the "should" finding of the security review of T081, and it is needed **before first use** of the import command.

The spec phase amends `src/import-command/SPEC.md`:
- § Entry file: the check, its place in the order of steps, and the message.
- § Starting the command: the app now checks these two variables too. The list of settings that the environment must not hold
  also names `NODE_EXTRA_CA_CERTS`, which makes Node.js trust more certificates. That one stays a requirement and is not checked.
- § Out of scope: its first line no longer lists the two variables as not checked.
- § Acceptance criteria and § Synthetic examples: new ones for this check. IE1 to IE12 keep their meaning.
- `src/import-command/CLAUDE.md`, "Entry file": the same rule in one line.

The entry file of the consent command needs the same check. It is not built yet (T078, no task file yet), so the spec phase adds
the rule to `src/consent-command/SPEC.md` § Entry file ("What differs") and to CC19, and the task that builds that `main.ts`
implements it. If `src/consent-command/main.ts` is already merged when this task starts, its check and tests are part of this task.

Not in this task:
- Building the entry file of the consent command.
- Checking `NODE_EXTRA_CA_CERTS`, `--tls-keylog`, `--inspect` or the content of `NODE_OPTIONS`.
- The push command and the planner page.
- One shared file for the start checks of the entry files.
- A change to `runImportCommand`, the config, the facts or an ADR.

## Acceptance criteria (copied from the approved SPEC section)
IE13 and IE14 are from `src/import-command/SPEC.md` § Acceptance criteria, "Entry file (T081)"; IE1 to IE12 still hold. CC19 is from
`src/consent-command/SPEC.md` § Acceptance criteria, "Entry file (T078)"; only its part "Amended by T082" is new. The example numbers
are those of each SPEC. The tests start the repository's own `main.ts`, or a directory that holds only that file, and compare the
whole of stderr.

- [ ] IE13 Started with `--disable-sigusr1` and with `NODE_TLS_REJECT_UNAUTHORIZED` set to `0`, `1` or an empty text, with
      `NODE_DEBUG` set to `http`, `tls`, `undici` or an empty text, or with both variables set, the command gives 1, an empty
      stdout and on stderr only `finance import: unset NODE_TLS_REJECT_UNAUTHORIZED and NODE_DEBUG`. This covers E8 and E9.
- [ ] IE14 The result of IE13 is the same, for each of the two variables, with an argument, without `FINANCE_CONFIG`, and in a
      directory that holds no file of the app but `main.ts`. Without `--disable-sigusr1`, with either variable set, the
      command gives the result of IE2: the line about the flag, and no other (E10).
- [ ] CC19 Started without `--disable-sigusr1`, also with the flag only in `NODE_OPTIONS` or only after the program file, the
      command gives 1, an empty stdout and on stderr only `finance consent: start Node.js with --disable-sigusr1`. This also
      holds with a wrong argument, without `FINANCE_CONFIG`, and in a directory that holds no file of the app but `main.ts`.
      Amended by T082: with the flag, and with `NODE_TLS_REJECT_UNAUTHORIZED` set to `0`, `1` or an empty text, with `NODE_DEBUG`
      set to `http`, `tls`, `undici` or an empty text, or with both set, `status` gives 1, an empty stdout and on stderr only
      `finance consent: unset NODE_TLS_REJECT_UNAUTHORIZED and NODE_DEBUG`. For each of the two variables this also holds
      with a wrong argument, without `FINANCE_CONFIG`, and in a directory that holds no file of the app but `main.ts`. Without the
      flag, with either variable set, only the line about the flag is written. This covers E8 to E10.

## Progress / hand-off (written by /end-session)
- **Phase and state:** tests phase, blocked: the tests are written, but `pnpm test:prove` cannot finish on this machine until the
  temporary directory is cleaned up (see OWNER in the Decisions). There is no `Proof:` line yet.
- **Done** (commit `T082: hand-off tests`):
  - `src/import-command/entry.start.test.ts`: IE13 (E8, E9; each value of each variable, and three pairs) and IE14 (an argument, no
    `FINANCE_CONFIG`, only `main.ts`, and E10 without the flag, for each variable). 18 new tests.
  - `src/consent-command/entry.start.test.ts`: the part of CC19 that T082 adds, with the same cases for `status` (E8 to E10). 18 new
    tests.
  - `tests/helpers/import-entry.ts`: the values of the two variables, the message, and a copy with only `main.ts`, used by both.
  - The existing tests of both files are not changed. No interface stubs: the public API does not change.
- **What has been shown:** `pnpm typecheck` and `pnpm fixtures:check` pass. On the present code 32 of the 36 new tests fail. The other
  4 (E10) pass, because the flag is already checked; they need the deliberate faults of the proof. `pnpm test:prove` was run twice.
  Both times the type check, both changed test files and lint passed with the throwaway implementation; then it stopped at "all
  tests", before the deliberate faults: 5 tests of other files failed the first time and 214 the second time.
- **Next step:** after the clean-up, a fresh session of the tests phase runs `pnpm test:prove` again and adds its `Proof:` line here.
  What it needs is still in `.scratch/`.
- **Failing checks:** `pnpm test:prove`: `NOT PROVEN`, for the reason above. In a full run on the present code only the 32 new tests and
  the known B11 and B14 (sandbox) fail.
- **Files changed:** `src/import-command/entry.start.test.ts`, `src/consent-command/entry.start.test.ts`,
  `tests/helpers/import-entry.ts`, `docs/STATUS.md`, this file.

## Decisions and assumptions (with labels)
- This reverses a decision of T081, which left both variables as a requirement for whoever starts the command. The security
  review of T081 asked for the check. [V] (read from the task file of T081 and the merge gate's follow-up)
- Recommended: "set" means that the variable exists, whatever its value, so also `1` and an empty text. The rule then needs no
  knowledge of what Node.js does with a value. [U]
- Recommended: the check comes right after the one for `--disable-sigusr1`, and before the outputs, the signals, the resolve hook
  and the loading. IE2 then stays as it is: without the flag, the command still reads no variable. [U]
- Recommended: one message for both variables, which names both and never repeats a value, for example `finance import: unset
  NODE_TLS_REJECT_UNAUTHORIZED and NODE_DEBUG`. [U]
- With `NODE_DEBUG` set to `module`, `esm` or `*`, Node.js itself writes lines to stderr before `main.ts` runs. The app cannot
  prevent that, so a test that compares the whole of stderr uses a value such as `http`, `tls` or `undici`, which printed nothing
  before the check. [L] (tried with a small program on Node.js 26.13.1 on 2026-12-26)
- The tests of the refusal can start the repository's own `main.ts`: it ends before a file of the app is loaded, as in IE2. They
  never reach the aggregator. [L]
- No new dependency, config option, fact, outside host or listening port. [U]

Decided in the spec phase, without an interview:
- The entry file of the consent command is merged (T078), so its check and tests are part of this task, as § Goal says. [V] (read from
  the branch)
- The four recommendations above are taken over as they are: "set" means that the variable exists, the check comes right after the
  one for the flag, there is one message for both variables, and it never repeats a value. [U]
- In the SPEC of the consent command the rule is in step 1 of § Entry file and not under "What differs", because both commands do the
  same. [U]
- The CLAUDE.md of the consent command gets the same line as that of the import command, because its `main.ts` gets the check too. [U]
- Without the flag and with a variable set, only the line about the flag is written. The user of the app then sees the second problem
  at the next start. This keeps IE2 and CC19 as they were. [U]
- An empty `NODE_DEBUG` is expected to print nothing before the check. This was not tried: the session could not run its small test
  program. If a test shows otherwise, the tests phase records it as a question about the SPEC. [U]
- Node.js is expected to warn about `NODE_TLS_REJECT_UNAUTHORIZED=0` only when it makes a TLS connection, so not before the refusal.
  Not tried either; IE13 checks it. [U]
- Three criteria, so the task is not split. No ADR: this is a check at the start, and ADR 0017 is not changed. [U]

Decided in the tests phase:
- OWNER: may the old test directories (`finance-*`) in the temporary directory be deleted, so that the proof can run? Recommended: yes, delete them while no test runs, then start the tests phase again.
- Why this is needed: the file system has no inodes left (1982 of 1048576 free, with 24 % of the space free); about 74000 such directories hold
  about 918000 of them. The session did not delete them, because most are not its own.
- The lack of inodes is the likely cause of the failures in other files: the second time they were mostly tests that create files. The
  error messages were not seen, because the proof does not print them. The three files with the 5 failures of the first time
  passed when run alone, and in a full run on the present code. [L]
- The test helpers leave these directories behind, so this comes back. Repairing that is not part of this task. [U]
- IE13 and IE14 use a config without an account. If the check is missing, the command then still ends before the store is opened, so
  the repository's own `main.ts` can never come near a request. [U]
- An empty `NODE_DEBUG` and `NODE_TLS_REJECT_UNAUTHORIZED=0` print nothing before the check: the tests that compare the whole of stderr
  pass with the throwaway implementation. This settles the two "not tried" lines above. [L]

## Before first use
This task is merged before the check by hand of the import command (`src/import-command/SPEC.md` § Check by hand, table in the
task file of T081). It adds no step of its own.
