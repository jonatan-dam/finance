---
name: next-steps
description: Answer "what are my next steps?" for this project - one recommended action with its exact command, then the queue, what waits on the owner, and which status documents are stale. Use when the user asks what to do next, what is pending or where the project stands.
argument-hint: "[focus: a module, or the time available]"
---

# Next steps

Tell the user what to do now, with the command to run. The status documents are often out of date:
treat every line in them as a claim, and check it against the live sources below before repeating it.
Where they disagree, the live source wins. Read-only until the user agrees to a fix (step 4).

Focus (may be empty): "$ARGUMENTS". If set, rank matching work first and say what was left out.

## Live sources

Tasks not merged yet, with any blocked reasons (only a header means every task is merged):

!`pnpm -s task status | grep -v ' merged '`

Facts due now:

!`pnpm -s facts:due`

Facts due within 7 days: before step 1, run this with the Bash tool, with the date 7 days from
today (UTC) written out, not computed in the command:

`FACTS_TODAY=<YYYY-MM-DD> pnpm -s facts:due`

Dependency update branches, as of the last fetch (a merged one may still be listed):

!`git branch -r --list 'origin/dependabot/*' --format='%(refname:short) %(committerdate:short) %(subject)'`

Branch, local changes and recent commits:

!`git status --short --branch --untracked-files=no`

!`git log --format='%h %cs %s' -12`

## Claims to check

!`cat docs/STATUS.md`

Specs not approved yet (the runner table above has the gates of every other spec):

!`grep -nEi '^status:.*draft' src/*/SPEC.md || true`

## Steps

1. Check the claims. Read only what a claim points to:
   - a task's phase or "awaiting" line: the runner table and the commit subjects (`T###: ... (#NN)`);
   - a fact or trigger date: that fact's `label`, `checked_on` and `next_check` in `data/facts.json`;
   - a "Next 3 tasks" or follow-up item: search the code, specs and commits for signs it is done;
   - a spec status line "draft, not approved": future work, stale only if a merged task covers it.
   What you cannot check from here (GitHub alerts, pull request state) is "unconfirmed", never "done".
2. Rank what is left, first match first:
   1. a blocked task: give the question and `pnpm task answer <id> ok`, or `pnpm task unblock <id> <phase>` to start from a phase;
   2. a task waiting at a gate or between phases: `pnpm task auto` (the loop), `pnpm task next --auto --id <id>` (this
      task, no questions) or `pnpm task` (asks at every gate);
   3. facts due now: `pnpm task facts`;
   4. a dependency update waiting for review;
   5. the first open "Next 3 tasks" item: `pnpm task new "<title>"`, with a generic title ready to paste.
   A fact due within 7 days goes under "Coming up", unless other work depends on it.
3. Answer in at most 25 lines, leaving out empty sections:
   - **Do this now:** one action, its command, and one sentence on why it comes first.
   - **Then:** up to 3 more, each with its command.
   - **Waiting on you:** only items that need the owner and can be acted on today.
   - **Coming up:** dated items, soonest first.
   - **Stale documents:** `file:line`, what it says, and what is true according to which source.
4. If anything is stale, offer to fix it. Only after a yes: edit `docs/STATUS.md` (at most 60 lines),
   changing only what step 1 proved. Do not commit: `main` takes
   changes by pull request, so list the changed files and let the user put them on a branch.

## Rules

- Never start the work, run `pnpm task` beyond `status`, or approve a gate. The user does that.
- Never upgrade a fact's label or change a fact here; that is `pnpm task facts`.
- Generic wording only, also in suggested titles. If a guard refuses a write, do not work around it.

## Done when

- The first line of the answer is an action the user can take now, and every item was checked or is
  marked "unconfirmed".
