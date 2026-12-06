---
name: implement-task
description: Implement phase for one task - follow the approved plan until pnpm check passes. Started by the task runner.
disable-model-invocation: true
arguments: [id]
argument-hint: "<task-id>"
---

# Implement task $id

Follow the approved plan `docs/tasks/$id-plan.md` until `pnpm check` passes. **Never touch
approved tests, fixtures or golden files.**

## 1. Read

- The task file `docs/tasks/$id-*.md` (not the `-plan.md`). Its Progress section tells you where
  a previous session stopped; continue from there instead of starting over.
- The plan, the module's `src/<module>/CLAUDE.md` and the SPEC section at the task's `spec:` anchor.
- The approved tests for this task.

## 2. Work, one plan step at a time

1. Implement the step. Keep to the files the plan names; record any deviation in the task's
   "Decisions and assumptions" section with a label.
2. Run `pnpm check:fast`. Fix until it passes.
3. Commit: `git add <files>` then `git commit -m "$id: <what this step did>"`. Normal hooks run;
   never `--no-verify`. If a hook rejects the text, rephrase generically.

Rules while working:
- Money is integer øre; no floating point for money; rounding is explicit and named.
- No rate, limit or tax value as a literal in code: read it from data/ by fact id.
- No new dependency unless the task says `allow_deps: true` (versions at least 7 days old).
- Never log financial data, tokens or identifiers.

## 3. If a test looks wrong

Do not edit it. Write in the task's Progress section:
`TEST-DISPUTE: <test file> > <test name>: <why it contradicts the SPEC, in generic terms>`
Then run `/end-session $id` and stop. The runner sends the task back to the tests gate.

## 4. Finish

1. Run `pnpm check`. Fix until it passes (approved tests stay as they are).
2. Run `/end-session $id`.

If the context limit approaches first, finish the current step, commit, and run `/end-session $id`;
a fresh session continues from your hand-off.
