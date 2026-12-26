---
name: plan-goal
description: Write the next 1 to 3 task files for one roadmap goal or one changed fact. Started by the task runner (pnpm task plan).
disable-model-invocation: true
argument-hint: "roadmap G<n> | fact <id>"
---

# Next tasks for: $ARGUMENTS

If `FINANCE_RESTART_WHY` was shown at the start of this session, it is either the owner's answer to a question
(follow it) or the reason why the runner refused and removed the last files (write them again without that
problem).

## 1. Find what is left

- `roadmap G<n>`: read that goal in `docs/ROADMAP.md`. "Done when" decides what belongs to it. Read the
  SPEC of each module it touches, above all the `Follow-up task:` lines and "Out of scope", then
  compare with the code in `src/` and with the task files that exist (`ls docs/tasks`).
- `fact <id>`: read the fact in `data/`, then Grep `src/` and `tests/` for the id. A task is needed only
  if code, a test or a SPEC no longer fits the new value.

## 2. Decide

- Nothing left: write no file. End with `SOURCE-DONE: <where each "Done when" part is met, with paths>`.
  Checks that need a person do not keep a goal open.
- The next step needs a decision that is reserved for the owner (a new dependency, a new outside
  host or port, how secrets are stored, deleting stored data, a decision in an accepted ADR, real credentials or
  data): write no file. End with `OWNER: <the question>. Recommended: <answer>`.
- Otherwise: the next 1 to 3 tasks, in the order they must run. Each can be merged on its own and has
  at most 12 acceptance criteria. A module without an approved SPEC starts with a spec-only task.

## 3. Write each file

`docs/tasks/T###-<slug>.md`: the next free number, a slug of 2 to 5 lower-case words.

```markdown
---
id: T###
title: "<title>"
module: <directory under src/>
type: <feature | bug | chore | spec-only | tests-only>
risk: <money | security | normal>
spec: src/<module>/SPEC.md#<part>
allow_deps: false
depends_on: []
paths: []
created: <today, YYYY-MM-DD>
source: $ARGUMENTS
---
## Goal
<2 to 5 sentences: what the app does afterwards, which SPEC sections say so, what it builds on>

## Acceptance criteria (copied from the approved SPEC section)
(filled at the spec gate)

## Progress / hand-off (written by /end-session)
Not started.

## Decisions and assumptions (with labels)
- <assumption> [U]
```

- `risk`: money when amounts, rates or tax are touched; security for tokens, network, storage or files
  with secrets; normal only for the modules in `runner.new_tasks.normal_risk_modules` (roles.json).
- A chore and a tests-only task get their criteria now, as `- [ ]` lines.
- `depends_on:` ids of earlier tasks that must be merged first, for example `[T081]`; other tasks may run while one
  waits for the owner, so name every task that this one builds on.
- `paths:` only for a chore: files, `dir/*.ext` or `dir/**` that hold no tests. A task that changes tests
  is a tests-only task.
- A step for a person (a browser, a terminal, a login) goes under a last heading `## Before first use`.

## 4. End

Check each file once more against section 3. Then end your reply with one line:
`SESSION-END: done`, or the `SOURCE-DONE:` or `OWNER:` line of section 2.
