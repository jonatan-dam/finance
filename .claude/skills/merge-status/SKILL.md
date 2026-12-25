---
name: merge-status
description: Write docs/STATUS.md as it will read after the task branch merges - the runner's status phase at the merge gate. Use only as that phase, never by hand.
disable-model-invocation: true
argument-hint: "<task-id>"
---

# Status at the merge gate: $ARGUMENTS

The runner calls this on the task branch just before it asks the owner to merge. Write the state
**as it will be once this branch is merged**: the owner's "y" is the only step left, and nothing
updates STATUS.md after the merge. Start from `main`, not from this branch: other tasks may have
merged since the branch was cut, and their status must not be lost.

The last line of your final reply must be exactly:

HANDOFF-COMPLETE ${CLAUDE_SESSION_ID}

## Current state

!`git status --short --branch`

!`git log --oneline -12 main`

## Steps

1. Read `git show main:docs/STATUS.md`. That is the base text, not this branch's copy.
2. Read the task file `docs/tasks/$ARGUMENTS-*.md` (not the `-plan.md`): its goal, follow-ups and the
   Progress section.
3. Write `docs/STATUS.md` as the base text with these changes. Use the Write or Edit tool: shell
   writes to this file (`>`, `sed -i`, a script) are refused and cost turns.
   - "Current task": this task is **merged**. Remove its "awaiting review", "awaiting the merge
     gate" and similar lines. Keep other tasks' lines from the base unless the `main` log above
     shows them merged (subject `T###: ... (#NN)`); then mark them merged too.
   - "Next 3 tasks": drop the items this task finished; add its follow-ups from the task file.
   - "Waiting on the owner": drop the gate approvals for this task; keep its open fact checks.
   - "Last updated": today's date.
   - At most 60 lines (`wc -l docs/STATUS.md`); cut resolved or repeated items to fit.
   - Checks that need a person (a browser, a login, real data): one line in "Waiting on the owner"
     that starts with "Before first use:".
   - If the session context gives reasons why the merge gate said no, repair those too: missing
     follow-ups as `Follow-up task: <generic title>` lines in the task file, wrong or missing lines here.
4. In the task file, set the Progress "Phase and state" line to "merge gate: status written as
   merged". Leave the rest of the file as it is, except for the repairs above.
5. `git add` the files you changed, by name, and `git commit -m "$ARGUMENTS: status at merge"`.
   Normal hooks run; never `--no-verify`. If a hook rejects the text, rephrase generically.

## Rules

- Generic wording only; everything here is public. Nothing about the owner, no real data.
- Do not run the runner, push, merge or switch branches.
- If the owner rejects the merge, the next status phase rewrites these lines; do not hedge them.

## Done when

- `git status --short` shows no changes, and the commit is the branch head.
- The marker line ends your reply.
