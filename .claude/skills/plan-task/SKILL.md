---
name: plan-task
description: Plan phase for one task - write docs/tasks/<id>-plan.md. Changes no code. Started by the task runner.
disable-model-invocation: true
arguments: [id]
argument-hint: "<task-id>"
---

# Plan task $id

Write `docs/tasks/$id-plan.md`. Change no code, tests or SPEC.

## 1. Read

- The task file `docs/tasks/$id-*.md` (not the `-plan.md`), including `type`, `risk`,
  `allow_deps` and, for chores, `paths:`.
- The module's `src/<module>/CLAUDE.md` and the SPEC section at the task's `spec:` anchor.
- The approved tests for this task, if any (listed in Progress by the test-writer).
- Relevant ADRs. Use the Explore agent for broad code searches.

## 2. Write the plan, in this structure

```markdown
# Plan: $id <title>

## Steps (at most 7)
1. <step>: <files>. Done when <observable result>.

## Files to touch
- <path>: <what changes>

## Acceptance criteria
- [ ] <criterion as in the task>: met by step <n>, checked by <test file or command>

## Risks
- <risk>: <mitigation>. Label [V]/[L]/[U]/[?] where it rests on a fact.

## Open questions
None

## Check commands
- pnpm check:fast after each step; pnpm check before /end-session
```

Rules:
- At most 7 steps; the runner rejects more. If the task needs more, say so in Risks and propose
  how to split it into separate tasks.
- Number only the steps themselves from the margin; write details under a step as `-` bullets.
- "Open questions" holds what the owner should decide or know before code is written: an unclear
  SPEC, a proposed split, tests that look wrong or incomplete, a file no role may write. For a feature
  or bug, a section that says only "None" passes the plan gate without the owner, so write "None"
  only when that is true.
- Every acceptance criterion maps to a step and a check.
- For chores, list only files inside the task's `paths:`.
- Respect the project rules: integer øre; no rate, limit or tax literal in code; no dependency
  unless `allow_deps: true`; approved tests are frozen.
- Generic wording only: nothing about the owner.

## 3. Finish

Note in the task's Progress section that the plan is ready for the plan gate. Then run `/end-session $id`.
