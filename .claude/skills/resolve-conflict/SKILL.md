---
name: resolve-conflict
description: Resolve the conflicts of a merge of main into a task branch, in the conflicting files only. Started by the unattended task runner.
disable-model-invocation: true
arguments: [id]
argument-hint: "<task-id>"
---

# Resolve the merge conflict of task $id

The runner is merging `main` into the task's branch. These files have conflict markers:

!`git diff --name-only --diff-filter=U`

1. Read the task file `docs/tasks/$id-*.md`, the module's `SPEC.md` and each conflicting file.
2. `git log --oneline -5 MERGE_HEAD -- <file>` and `git show MERGE_HEAD:<file>` show main's side;
   `git show HEAD:<file>` shows the branch's side.
3. Edit each file so that both changes hold, and remove every conflict marker.
4. Run `pnpm check:fast` and repair what the merge broke, in these files only.
5. Do not commit and do not run /end-session: the runner finishes the merge.

End your reply with one line: `SESSION-END: done`, or `SESSION-END: blocked - <reason>` if both sides
cannot be kept.
