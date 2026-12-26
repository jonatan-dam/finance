# AI-assisted development workflow

How this repository is built: AI agents (Claude Code) write the code, deterministic checks decide
whether it is done, and one human approves at fixed gates. This page describes the design. The
decision is in [ADR 0004](adr/0004-ai-workflow-automation.md); tool claims, versions, check dates and
deviations are in [tooling.md](tooling.md).

Labels: [V] primary source, [L] likely, [U] unverified, [?] unknown. Claude Code details were checked
against its documentation on 2026-12-06 and 2026-12-07 [V unless marked]; they change often.

## Goals

1. **A fresh context for every task phase.** Long sessions lose track of specs and rules.
2. **The right model and effort per role**, chosen by configuration, not by the person typing.
3. **A deterministic "done".** Type check, lint, tests, golden tests, fixture flags, gitleaks and
   public-check pass or fail; an agent's opinion never does.
4. **Nothing personal reaches GitHub.** The repository is public, and history is permanent.
5. **The human approves only at gates**, and agents cannot approve for them.

## The pieces

| Piece | Where | What it does |
|---|---|---|
| Task runner | `scripts/task.mjs`, `pnpm task` | Starts one fresh `claude` process per phase, waits at gates, pushes and merges only after the human says yes |
| The loop | `scripts/loop.mjs`, `pnpm task auto` | Task after task without questions, in a clone of its own; questions go to an inbox |
| Unattended run | `scripts/auto.mjs`, `scripts/gates.mjs`, `.claude/skills/gate-check/checklists.json` | One task without questions: fixed checklists in place of the human at the gates |
| Box for checks | `scripts/box.mjs` | In an unattended run, checks run in `bwrap` without network, logins or private files |
| Time limits | `scripts/limits.mjs` | Stops a session or command that hangs, with everything it started |
| Role agents | `.claude/agents/`, `.claude/roles.json`, `.claude/roles/*.md` | Model, effort, permission mode, turn limit and write paths per role |
| Skills | `.claude/skills/<name>/SKILL.md` | One procedure per phase or chore, invoked by the runner as a slash command |
| Hooks | `.claude/hooks/*.mjs`, wired in `.claude/settings.json` | Context at session start, write guard, formatting, done checks, hand-off pressure |
| Scanner | `scripts/public-check.mjs`, `tools/patterns.mjs` | Credential patterns, hashed private terms, author emails, forbidden paths, workflow lint |
| Git hooks | `.githooks/` | `pre-commit`, `commit-msg` and `pre-push` run the checks and the scanner |
| CI | `.github/workflows/ci.yml` | `pnpm check` and a full-history scan on every push to `main` and every pull request |

## Task phases

A task is a file `docs/tasks/T###-slug.md` with a type (`feature`, `bug`, `chore`, `spec-only`, `tests-only`) and a
risk (`money`, `security`, `normal`). The pair selects the phases from `roles.json`:

```
money / security:  spec [gate] → tests [gate] → plan [gate] → implement → review → security → [merge]
normal:            spec [gate] → tests [gate] → plan [gate] → implement → review → [merge]
chore:             plan [gate] → implement → review → [merge]
spec-only:         spec [gate] → [merge]
tests-only:        tests [gate] → review → (security, unless risk is normal) → [merge]
```

The plan gate of a feature or bug passes by itself when the plan's "Open questions" section says none;
the approvals log then says "automatic". A chore always asks, because no other gate comes before its code.

**Task size.** Above about 12 acceptance criteria, the spec-writer proposes splitting the task before the
spec gate, and the human decides. This is a guideline; the runner does not enforce it.

| Phase | Role | Model, effort | Mode | Writes |
|---|---|---|---|---|
| spec | spec-writer | opus, high | interactive (interviews the human) | `SPEC.md`, module `CLAUDE.md`, ADRs, task files |
| tests | test-writer | opus, high | headless | tests, fixtures, interface stubs |
| plan | planner | opus, high | headless | `T###-plan.md` only |
| implement | implementer (mechanic for chores) | opus, medium (sonnet, low) | headless | `src/**` except tests, specs and module rules |
| review | reviewer subagent | — | headless, read-only | verdict only |
| security | security-reviewer subagent | — | headless, read-only | verdict only |

Rules the runner enforces, not the agents:
- **Approved tests are frozen.** If the implement phase changes a file under the frozen test globs,
  the runner aborts the phase. Tests that came in by merging `main` do not count: the branch is compared
  with a clean merge of the approved commit and `main`, as GitHub has it.
- **A task cannot widen its own access.** When a task starts, the runner stores its `type`, `risk`, `paths:`
  and `allow_deps` from `main`. The runner and the write guard use the stored values. If a session changes
  one in the task file, the task is blocked. `pnpm task unblock <id>` accepts the new values and prints them.
- **A rejection reaches the next session.** The reason typed at a gate, or after `pnpm task reject`, is shown
  to the session that runs the phase again.
- **Time limits** (`time_limits` in `roles.json`): a headless session, a check, a `git` or `gh` command and the
  wait for CI. A session at its limit is stopped with everything it started, its uncommitted changes are
  saved as a patch in `.claude/runs/`, and the phase is restarted once.
- **A session says how it ended:** done, partial or blocked. Only done can reach a gate; blocked stops
  the run; partial, or a failed check, restarts the phase and tells the new session why. The same reason
  twice in a row stops the run. Every restart and stop is a line in `.claude/state/stops.log`.
- **New tests are proven before their gate** (`pnpm test:prove`). In a temporary copy, they must pass with
  a throwaway implementation (or the existing code), and each must fail on the stubs or on a deliberate
  fault. For a type-only change, the failing type check counts. Lint and all other tests must hold with the
  throwaway implementation too; tests that already fail without the change do not count. The throwaway code is in the gitignored
  `.scratch/`, which the runner deletes before the next phase.
- **package.json:** without `allow_deps` a feature or bug may only add scripts.
- **Review loop limit.** A `BLOCK` verdict sends the task back to implement; after the configured
  number of loops the task is marked blocked for the human.
- **Restart limit.** A phase that hands off at its context limit restarts fresh, a bounded number of
  times.
- **Plan usage.** Before each session the runner waits for the reset when the 5-hour or 7-day usage is above
  the configured percentage. It reads the usage from the status line and from the output of its own
  headless sessions, and takes the newer number.
- **One runner at a time** (a lock file in `.claude/state/`).
- **Merge** is squash-only, after CI passes and the human answers "y". Modules on a configured list
  get a reminder to run a deeper review first. A pull request that was already merged on GitHub is
  recorded; the runner does not open a second one.
- **Gate commits are kept** as local refs (`refs/gates/`), because a squash merge leaves them on no branch
  and git would delete them after a while. They are never pushed.

Commands: `pnpm task status`, `pnpm task next [--dry-run]`, `pnpm task approve <id> <gate>`,
`pnpm task reject <id> <gate> "<reason>"`, `pnpm task unblock <id>`, `pnpm task new "<title>"`,
`pnpm task auto [--check] [--max <n>]`, `pnpm task inbox [--all]`, `pnpm task answer <id> <ok|text>`, `pnpm task stop`,
`pnpm task facts [--auto]`, `pnpm task plan [--auto]`, `pnpm task smoke`, `pnpm task box`, `pnpm task role <role>`, `pnpm task keep-gates`.

### One task without questions

`pnpm task next --auto --id T###` runs one task from its phase to the merge without asking anything. The
phases, frozen tests, checks and privacy scan are the same. Different is:

- **Gates.** A read-only reviewer session answers a fixed yes/no checklist per gate (spec, tests, plan,
  merge), with evidence for each answer. It gives no opinion and no score. The runner decides from the
  answers: one no on a blocking item, or a yes without evidence, sends the task back with the reasons, at
  most twice per gate. A no on a minor item is only listed. No session can change a checklist.
- **Test disputes** go to a reviewer with a short list of their own: either the tests are corrected, or coding
  goes on with the reason.
- **Reserved for the human:** dependencies, the runner and its settings, check configuration, new hosts or
  ports, how secrets are stored, deleting stored data, accepted ADRs, and anything that needs real data or
  a person's eyes. One exception: a task may add a few lines to an accepted ADR
  (`runner.auto.adr_added_lines_max`) when its status, its decision and every existing line stay the same; the
  inbox lists them. The runner finds changed files by itself; sessions write an `OWNER:` line with a question
  and a recommended answer. The task is then set aside. `pnpm task answer <id> ok` takes the recommended answer;
  any other text goes to the next session.
- **Merge.** The newest `main` is merged into the branch, without a rebase. In a conflict `main`'s STATUS.md wins,
  the facts log keeps both entries, one session may resolve other code and documents, and a conflict in
  tests, SPECs, `data/` or locked files undoes the merge and sets the task aside. Reviews that no longer cover
  the branch run again. GitHub merges only the exact commit that was tested.
- **CI fails:** back to coding if `pnpm check` fails here too. A CodeQL alert goes back once, to the tests phase
  or to coding, by the file it is in; if it is still there after that, the task is set aside. Otherwise the
  failed job runs again once, and then the tests phase gets the names of the failing test files. Text from
  GitHub is never given to Claude, only names of files that exist here and an alert's line and rule id.
- **Facts.** Before a task starts, overdue facts that it relies on are checked on `main`. After the spec
  phase, unknown facts that the spec adds or cites are checked on the task's branch, before the spec gate.
  A spec session may only add a fact as unknown (see "Facts and tax values").
- **Other tasks.** A task branch may not add or change another task's file.
- **The box.** `pnpm check` and `pnpm test:prove` run in `bwrap`: no network, an empty home folder, and only the
  repository to write in. Only the secrets scan and the privacy scan run outside it.
- **The record.** Decisions are in `.claude/state/approvals.log` as "automatic". Questions, choices made without
  the human, follow-ups and checks by hand are in `.claude/state/inbox.log`.

`pnpm task box` runs `pnpm check` in the box, to see that it works on a machine. Before the first use, and
after a change of a checklist: `node scripts/gate-trial.mjs` runs the reviewer on past
gates, on test sets that were approved but faulty and on good work. After a change take work that was not used
before: `--sample 2`. Use the unattended run only when at most two of the good ones are stopped without a real
gap; the trial prints every reason, so that a person can judge it.

### The loop

`pnpm task auto` repeats: stop request? login? `main` green? facts that are due (once a day), then the task in
progress or the next one whose `depends_on` tasks are merged, else new tasks for the next goal, else wait.
Settings: `runner.loop` in `.claude/roles.json`. Decision: `docs/adr/0021-unattended-loop.md`.

| Event | What the loop does |
|---|---|
| A task needs the human, or fails in a way the rules do not cover | It is set aside with one question; the next task starts. Three in a row stop the loop |
| Claude, GitHub or the network is down | Waits 5, 15, then 60 minutes and repeats; this is no failure. A network error inside a task is tried three times |
| Plan usage at the limit | Waits for the reset |
| CI on `main` is red | Runs it again once; still red stops the loop |
| The Claude login ends | An inbox line three days before; at the end the loop stops with exit 4 |
| Restart or crash | The same command goes on. Uncommitted changes are saved as a patch in `.claude/runs/` |
| Twelve tasks started today (the day changes at midnight UTC) | Waits until the next day |
| `--max <n>`: that many tasks were merged or set aside in this run | Stops with exit 0; it plans no new tasks after them |

It runs in a clone that nobody works in, because an open session leaves files that make the tree unclean. The
first start asks whether the folder is the queue, and writes its path to
`~/.local/state/finance-runner/queue`. In every other folder `status`, `inbox`, `answer`, `stop`, `approve`,
`reject` and `unblock` then use that folder's state, and commands that run tasks are refused. Delete the file to
give the queue up. `pnpm task auto --check` names what is missing: the project's git hooks (git's hooks path must be
`.githooks`), author, private terms, folder trust, logins, the box, and the state of merged tasks. Claude Code does not
update itself while the loop runs; update by hand, then run `pnpm task smoke`.

## How each goal is met

**Fresh context.** Claude Code cannot run `/clear` or `/compact` on itself [V], so the runner starts a
new process per phase. A role agent used as the main session has an **empty body**, because a
non-empty agent body replaces the default system prompt [V]; the role text is appended with
`--append-system-prompt-file` instead [V]. A SessionStart hook (`startup`, `resume`, `clear`, `compact`)
injects the role, write scope, task file, the top of `docs/STATUS.md` and recent commits.

**Hand-off before the context degrades.** The status line saves token counts and plan usage to
`.claude/state/`. The Stop hook nudges the session to run `/end-session` at a soft limit and blocks
stopping at a hard limit until the hand-off marker is printed; the runner then restarts the phase.
`/end-session` writes the task's Progress section and `docs/STATUS.md`. If compaction happens anyway,
a PreCompact hook lists what the summary must keep.

**Deterministic done.** The Stop hook runs `pnpm check:fast` for implementing roles and the type
check for the test writer. A failure returns exit code 2 with trimmed output, which sends Claude back
to work [V]; it does not loop forever. Reviews run as skills with `context: fork` and a read-only
agent, so the reviewer never sees the conversation that produced the code [V].

**Write scope.** The PreToolUse guard reads `roles.json` and denies writes outside the role's paths,
writes to protected paths, credential-like content, private terms, and Bash commands that skip git
hooks (`--no-verify`, `-n`, `core.hooksPath`). The guard is best effort; the real boundary is below.

**Self-protection ("the lock").** The settings, hooks, agents, roles, skills, runner state, scripts,
git hooks, workflows, scanner patterns and gitleaks config are protected twice:
- permission deny rules on `Edit(...)`, which also cover Write and NotebookEdit [V];
- the sandbox's `filesystem.denyWrite`, which stops shell commands too [V].

Approvals and runner state live in `.claude/state/`, which is gitignored and written only by the
runner, so an agent cannot approve its own gate.

**Sandbox.** Bash runs in the OS sandbox with `allowUnsandboxedCommands: false`, network limited to
the npm registry, reads denied for secrets, credentials, exports and backups, and bypass and auto
permission modes disabled. Web documentation is read through WebFetch, limited to an allowlist of
primary-source domains. A WebFetch allow rule also opens its host to shell commands [V], so every host
on that allowlist is in the sandbox's `deniedDomains` too, which WebFetch ignores [V]. A test checks this.

## Nothing personal in the public repository

The app is configured per instance; anything about the person using it lives in instance config
outside the repository. The repository itself is checked by one scanner, run from six places:

| Where | When | Checks |
|---|---|---|
| guard hook | every Edit and Write by Claude | patterns, private terms |
| `pre-commit` | staged files | patterns, private terms, plus format, lint, types, fixtures |
| `commit-msg` | the message | patterns, private terms |
| `pre-push` | the pushed range and branch name | everything, including author emails |
| runner | PR title and body, before `gh` is called | patterns, private terms |
| CI | full history | everything except private terms |

**Private terms** are words that would identify the person: names of institutions they use, places,
and the like. They are stored outside the repository as salted hashes, added by the human in their own
terminal; agents never see the plain terms. The scanner hashes candidate words and compares, and on a
hit reports only the file, line and term number. If the hash file is missing, the hooks and the guard
fail closed.

Other layers: gitleaks with `--redact`, a UserPromptSubmit tripwire that blocks prompts containing
account numbers, national ID numbers, IBANs, card numbers or tokens (by check digit, so synthetic test
values pass), a fixture check that requires `"_synthetic": true` in every fixture, and GitHub secret
scanning with push protection once the repository is public.

## Facts and tax values

No rate, limit or tax value is a literal in code. They live in `data/facts.json` and
`data/tax/<year>.json` with a source, a check date and a label. `pnpm facts:due` lists facts whose
check date has passed; `pnpm task facts` runs a fact-checker subagent that may write only `data/` and
`docs/facts-log.md`, and the runner commits its changes. A label is never upgraded without a dated
primary source.

`pnpm task facts --auto` does this without questions. The runner sorts the changes itself: dates, notes and a
lower label pass. A changed value, unit, period or status, or a higher label, passes only when a second session,
which does not see the first answer, reads exactly the same from a primary source. Otherwise the old entry
stays and there is one question in the inbox. A fact is not tried again before its next check date. When both
readings are texts from a primary source with the same numbers and all other fields equal, but in other words, a
reviewer answers a fixed checklist on whether they mean the same; the inbox then lists both texts.

## New tasks

`docs/ROADMAP.md` holds the goals in order; only the human changes it. `pnpm task plan` works when no task is
open; the loop also plans while tasks wait for the human, for goals that have no open task. A planning session writes 1 to 3 task files for a changed fact that code uses, or else for the first
unfinished goal. The runner checks every file (`scripts/new-tasks.mjs`): number, type, source, no new
dependency, no lower risk than the module allows, and no locked files or tests in a chore's `paths:`. A
refused file goes back with the reason, at most twice. The files reach `main` in one pull request, and the runner
stores their settings, so a later change of them stops the task. Without `--auto` the human approves the
merge. When every goal is done, nothing is planned.

## CI and GitHub

- Triggers are only `push` to `main` and `pull_request`; never `pull_request_target` or
  `workflow_run`.
- Top-level `permissions: {}`, `contents: read` per job; actions pinned to full commit hashes; no
  secrets; GitHub-hosted runners only; event data never interpolated into `run:`.
- The scanner lints the workflows for all of the above.
- Dependabot opens grouped weekly updates with a cooldown; pnpm refuses packages younger than 7 days.
- `main` is protected by a ruleset: changes by pull request only, CI must pass, no force pushes or
  deletion.

## What stays manual

- The gates: spec, tests and merge, and plan when the plan has open questions or the task is a chore; except
  in an unattended run, where only the reserved decisions wait for the human.
- The spec interview, which runs interactively (an unattended run has none).
- Checks listed as "Before first use".
- Adding private terms.
- GitHub repository settings and visibility.
- Anything in `docs/runbooks/`: steps only the person running the app can do.

## Trade-offs and limits

- More ceremony per task, in exchange for small, reviewable steps and a context that stays fresh.
- The guard's Bash analysis is not a shell parser; the sandbox and the git hooks are the backstop.
- Hashed private terms catch exact words and simple variants only; manual review before publishing
  is still needed.
- Claude Code changes monthly. Every tool claim here carries a check date in `tooling.md`;
  re-check before relying on it.
