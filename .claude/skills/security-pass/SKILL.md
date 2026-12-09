---
name: security-pass
description: Fresh-context security review of a task branch by the read-only security-reviewer agent. Output starts with a VERDICT line.
context: fork
agent: security-reviewer
background: false
arguments: [id]
argument-hint: "<task-id>"
---

Do a security review of task $id. The first line of your reply must be exactly `VERDICT: PASS`
or `VERDICT: BLOCK`, nothing before it. Then the findings, one per line, in the format from your
instructions: `[blocking:<fixer>|should|nit] path:line: problem. Attack or failure. Fix.`

The branch's changes, the task file and the plan are below. Read any other file you need, for
example the code around a changed line, config schemas or `.github/workflows/`. If an injected
block below is a file path instead of text, Read that file.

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

Cover every item in your instructions that the diff touches: secrets and token storage,
encryption, logging, injection, SSRF, deserialisation and input validation, file permissions,
network exposure, dependency risk, CI workflow hardening, and anything describing the owner.
Look beyond the diff where a change weakens existing code (for example a new caller of an
unsafe function). Skip style. Never quote a secret or personal detail back; cite file and line.
