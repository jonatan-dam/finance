---
name: ship-task
description: Print one paste-ready command block that puts a newly created task file on its own branch, commits, pushes, opens a PR and turns on auto squash merge. Use right after a task file is created, or when the user asks how to land a new task.
argument-hint: "[T###]"
---

# Ship a new task: $ARGUMENTS

Print the commands that land a new task file on `main` through a pull request. **Only print them;
the user runs them.** Switching branches, pushing and `gh` are denied to Claude in this repository
on purpose: do not try them, and do not look for another way to do them.

## Current state

!`git status --short --branch -- docs`

!`git log --oneline -5`

!`git branch --list 't*-add-task'`

## Steps

1. Find the task: the id in the arguments, otherwise the new `docs/tasks/T###-<slug>.md` in the
   state above, otherwise the latest `T###: add task` commit. If several fit, ask which one.
2. List the files to commit: the task file, and `docs/STATUS.md` if it changed. If other files under
   `docs/` changed, name them and leave them out.
3. Print one `bash` block with every value filled in, no placeholders:

   ```bash
   git switch -c t###-add-task &&
   git add docs/tasks/T###-<slug>.md docs/STATUS.md &&
   git commit -m "T###: add task" &&
   git push -u origin t###-add-task &&
   gh pr create --base main --head t###-add-task --title "T###: add task" --body "Adds the T### task file." &&
   gh pr merge t###-add-task --auto --squash --delete-branch
   ```

   Adapt it to the state, so that the block runs as printed:
   - already on `t###-add-task`: leave out `git switch`;
   - the branch exists but is not checked out: `git switch t###-add-task`, without `-c`;
   - already committed on that branch: leave out `git add` and `git commit`;
   - `docs/STATUS.md` unchanged: leave it out of `git add`;
   - on another task's branch: start with `git switch main && git pull --ff-only &&`, and say that
     git refuses the switch if it would overwrite local changes;
   - already committed on local `main`: say so and stop; do not print a command that resets `main`.
4. Print a second block for after the merge:

   ```bash
   git switch main && git pull --ff-only
   ```

5. Add one line: the PR merges when its checks pass, and then the loop
   (`pnpm task auto`) picks the task up from `main`. Without the loop: `pnpm task next --auto --id T###` runs it without
   questions; plain `pnpm task` asks at every gate.

## Rules

- Never print `--no-verify`, `--admin`, a force push or a hard reset.
- Branch name, commit message, PR title and body are public: ids and generic wording only.

## Done when

- The reply holds both blocks, with the real task id and file names, and nothing was run.
