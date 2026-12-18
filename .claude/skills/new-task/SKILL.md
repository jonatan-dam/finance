---
name: new-task
description: Create a new task file docs/tasks/T###-slug.md in the project's task format and ask for anything missing.
disable-model-invocation: true
argument-hint: "\"<title>\""
---

# New task: $ARGUMENTS

Create one task file in `docs/tasks/` for the title above. Generic wording only: the title, slug
and goal describe what the app should do, never anything about the owner.

## Existing tasks

!`ls docs/tasks`

## 1. Fill in the fields

The next id is the highest `T###` above plus one, three digits. The slug is 2 to 5 lower-case
words from the title, joined by hyphens. Ask the user, in one round of at most 5 questions, for
whatever you cannot infer:

- `module`: a directory under `src/` (list them if unsure)
- `type`: feature, bug, chore, spec-only, or tests-only (new tests for behaviour that exists and
  that the SPEC already describes; a chore may not add test files)
- `risk`: money (touches amounts, rates or tax), security (tokens, network, storage, CI) or normal
- `spec`: `src/<module>/SPEC.md#<anchor>` (not needed for chores; for tests-only, the section under test)
- `effort`: only if the default for the role is not enough
- `allow_deps`: true only if a new dependency is clearly needed
- `paths`: chores only, the files the mechanic may touch
- the goal, in 2 to 4 sentences

In a headless run nobody answers: use the safest defaults (risk money if amounts are involved,
`allow_deps: false`) and list the assumptions in the Decisions section with label `[U]`.

## 2. Write `docs/tasks/T###-<slug>.md`

```markdown
---
id: T###
title: <title>
module: <module>
type: <type>
risk: <risk>
spec: <spec anchor>
allow_deps: false
paths: []
created: <today, YYYY-MM-DD>
---
## Goal
<goal>

## Acceptance criteria (copied from the approved SPEC section)
(filled at the spec gate)

## Progress / hand-off (written by /end-session)
Not started.

## Decisions and assumptions (with labels)
- <assumption> [label]
```

Add `effort:` only when set. For chores and tests-only tasks, write the acceptance
criteria directly in the task.

## 3. Finish

Add the task to the "Next 3 tasks" list in `docs/STATUS.md` if it belongs there. Do not commit,
switch branches or push. Then use the `ship-task` skill with the new id, and end your reply with
the command blocks it gives.
