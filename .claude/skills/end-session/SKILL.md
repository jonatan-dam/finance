---
name: end-session
description: Hand off at the end of a session or near the context limit - update the task's Progress and docs/STATUS.md, commit, and print the HANDOFF-COMPLETE marker. Use when the Stop hook asks for it or the phase is done.
argument-hint: "[task-id]"
---

# End session

Write a hand-off that lets a fresh session continue without this conversation, commit it, and
print the marker. Do every step, in order, even if the work is unfinished.

The last two lines of your final reply say how the session ended, then the marker, exactly:

SESSION-END: <done | partial - what is left | blocked - what is needed>
HANDOFF-COMPLETE ${CLAUDE_SESSION_ID}

- `done`: everything the phase asks for is finished and committed. Only `done` can reach a gate.
- `partial`: work is left that a fresh session of the same phase can do. The runner starts one and
  tells it your reason. Use this whenever anything is unfinished, also when the checks pass.
- `blocked`: another session would not help; the owner or another phase must act. The runner stops.
  An open `TEST-DISPUTE:` is `blocked`.

The reason is one line of generic wording.

## Current state

!`git status --short --branch`

## 1. Find the task

Argument (may be empty): "$ARGUMENTS". If it is empty, use the task injected at session start
(FINANCE_TASK), or the `<id>` in the branch name `task/<id>-<slug>` shown above. If there is no
task (an ad-hoc session), skip step 2 and update only STATUS.md if something changed.

## 2. Update the task file `docs/tasks/<id>-*.md` (not the `-plan.md`)

Replace the body of the "Progress / hand-off" section (keep the heading) with:
- **Phase and state:** done, in progress, or blocked, and by what.
- **Done:** what this session finished, with commit subjects.
- **Next step:** the exact next action for a fresh session.
- **Failing checks:** command and a one-line summary, or "none".
- **Files changed:** paths only.
- Lines that are still open, each starting with its tag: `TEST-DISPUTE:`, `SPEC-QUESTION:`, `SCOPE:`.
  With none open, leave the tags out completely: do not write "no open" lines. A `TEST-DISPUTE:`
  at the start of a line sends the task back to the tests gate.

Use the Edit tool for this file and for `docs/STATUS.md`. Shell writes to them (`>`, `sed -i`, a
script) are refused and cost turns.

New decisions or assumptions go in "Decisions and assumptions", each with a label:
[V] primary source, [L] likely, [U] unverified, [?] unknown.

## 3. Update `docs/STATUS.md`

At most 60 lines. Generic wording only: current task and phase, next 3 tasks, what waits on the
owner, assumptions to watch. Change only what this session changed.
Count the lines before you commit (`wc -l docs/STATUS.md`). Above 60, cut resolved or repeated
items until it fits. Do not leave the trim for another session.


## 4. Commit

1. `git add` the files you changed (name them; never add `.claude/state/` or anything ignored).
2. `git commit -m "<id>: hand-off <phase>"` (or `"status: <what>"` without a task).
   Normal hooks run; never `--no-verify`. If a hook rejects the text, rephrase generically
   and commit again. If there is nothing to commit, skip this step.

## 5. Marker

End your reply with the two lines above, exactly as shown, and stop working.
Everything in the hand-off is public: nothing about the owner, no real data.
