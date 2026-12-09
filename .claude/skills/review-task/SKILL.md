---
name: review-task
description: Fresh-context code review of a task branch against its SPEC and plan, by the read-only reviewer agent. Output starts with a VERDICT line.
context: fork
agent: reviewer
background: false
arguments: [id]
argument-hint: "<task-id>"
---

Review task $id. The first line of your reply must be exactly `VERDICT: PASS` or
`VERDICT: BLOCK`, nothing before it. Then the findings, one per line, in the format from your
instructions: `[blocking:<fixer>|should|nit] path:line: problem. Why. Fix.`

The branch's changes, the task file and the plan are below. Read the SPEC section named in the
task's `spec:` field, the module's CLAUDE.md, and any other file you need. If an injected block
below is a file path instead of text, Read that file.

## Commits on this branch

!`git log --oneline main..HEAD`

## Changed files

!`git diff --stat main...HEAD`

## Checks the runner ran

!`node -e "process.stdout.write(process.env.FINANCE_EVIDENCE || 'None: this review was not started by the runner.')"`

When results are listed here, rely on them instead of reporting that you could not run them.


## Task file and plan (docs/tasks/$id-*.md)

!`cat docs/tasks/$id-*.md`

## Diff against main

!`git diff main...HEAD`

## Your review

Check, in this order:
1. Anything that describes the owner rather than the product (always blocking).
2. Each acceptance criterion in the task is met; the plan was followed or the deviation recorded.
3. Money invariants: integer øre, no floats, explicit rounding, no lost øre.
4. No rate, limit or tax literal in code; no label upgraded without a dated primary source.
5. Tests would catch plausible bugs; approved tests unchanged; fixtures synthetic.
6. No financial data or identifiers in logs; dependency changes allowed by the task.

Skip style. Write in generic terms: your reply may be published in docs/reviews/.
