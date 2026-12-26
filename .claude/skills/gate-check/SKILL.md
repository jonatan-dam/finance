---
name: gate-check
description: Answers the fixed checklist of one gate of a task, by the read-only gate-reviewer agent. Started by the unattended task runner. Output starts with a VERDICT line.
context: fork
agent: gate-reviewer
background: false
arguments: [id, gate]
argument-hint: "<task-id> <spec|tests|plan|merge|dispute>"
---

Answer the $gate checklist for task $id. The first line of your reply must be exactly
`VERDICT: PASS` or `VERDICT: BLOCK`, nothing before it. Then one line per item:
`<id> | yes | <evidence>` or `<id> | no[:<target>] | <what is missing, with file and line>`.

## Checklist

!`node -e "process.stdout.write(process.env.FINANCE_CHECKLIST || 'None: this check was not started by the runner. Answer VERDICT: BLOCK.')"`

## Checks the runner ran

!`node -e "process.stdout.write(process.env.FINANCE_EVIDENCE || 'None.')"`

Rely on these results. The runner has checked types, lint, tests, fixture marks, secrets and private
terms by itself; they are on no list.

## Decisions reserved for the owner

- a new or updated dependency;
- the runner, hooks, settings, CI, scanners or the check configuration, and existing `package.json`
  scripts;
- a new outside host, a new listening port, or a change in how secrets or keys are stored;
- deleting or rewriting stored data;
- changing what an accepted ADR decides, or weakening a hard rule of `CLAUDE.md` (a few added lines that leave the
  decision as it is are allowed; the runner lists them above when there are any);
- anything that needs real credentials, real data or a person's own eyes. (A check by hand that is
  listed under "Before first use" is not a decision and does not stop the task.)

When in doubt, treat it as reserved and write the `OWNER:` line.

## Where to read

- The task file and its plan: `docs/tasks/$id-*.md`. The SPEC section named in the task's `spec:`
  field, the rest of that SPEC, and the module's `CLAUDE.md`.
- `data/facts.json` and `data/tax/`, `.claude/roles.json`, `docs/adr/`, `docs/reviews/$id.md`, and the
  code and tests. If an injected block below is a file path instead of text, Read that file.

## Commits on this branch

!`git log --oneline main..HEAD`

## Changed files

!`git diff --stat main...HEAD`

## Task file and plan

!`cat docs/tasks/$id-*.md`

## Diff against main

!`git diff main...HEAD`
