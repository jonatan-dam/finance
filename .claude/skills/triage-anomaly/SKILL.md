---
name: triage-anomaly
description: Turn a sync anomaly, described by its shape only, into a synthetic fixture, a failing test and a new task.
disable-model-invocation: true
---

# Triage an anomaly

The user saw something wrong in a real sync. You turn its **shape** into a synthetic fixture that
reproduces it, a failing test, and a new task. Nothing real ever enters the repository.

## Rules (read first)

- Ask for the shape only: which kind of record, which fields, what pattern (for example "a
  pending transaction reappears as booked with a new id and a different date", "two transfers
  with the same amount on the same day", "a description with a trailing newline").
- Never ask for, and never write down, amounts, dates, account numbers, transaction ids, names,
  merchants, bank names or anything copied from a real export. If the user gives such details,
  do not use them; replace each with an invented value of the same form, and remind the user
  once that the shape is enough.
- Every fixture carries `"_synthetic": true` and uses round, obviously invented values
  (for example 100.00 NOK, dates in a fixed synthetic year, ids like `synthetic-001`).

## 1. Interview

At most 5 questions per round, at most 2 rounds:
- What did the user expect, and what did the app show instead?
- Which stage: fetching, normalising, deduplicating, categorising, syncing to the budget?
- What is the minimal pattern of records that triggers it (count, order, which fields differ)?
- Is it reproducible every time, or only sometimes?

Restate the anomaly in one generic sentence and confirm it with the user.

## 2. Reproduce

1. Find the code path with Grep or the Explore agent, and the module's SPEC.
2. Write the fixture under `fixtures/<module>/` with `"_synthetic": true` and a `"_shape"` field
   holding the generic one-sentence description.
3. Write a test in the module's test files (or `tests/`) that loads the fixture and asserts the
   behaviour the SPEC requires. Run `pnpm test -- <file>`: it must fail, for the anomaly's reason.
   If it passes, the shape is not yet right: refine it with the user, or record that it did not
   reproduce.
4. Run `pnpm fixtures:check`.

## 3. Task

Run `/new-task "<generic title>"` with type `bug`, the module, and risk money if amounts or
deduplication are involved. In its Goal, name the fixture and the failing test; in Decisions,
note that the test is a proposal for the tests gate.

## 4. Finish

Commit the fixture, the test and the task: `git commit -m "<task id>: reproduce anomaly"`
(never `--no-verify`). If the commit hook flags anything, the wording or data is too specific:
make it generic. Then run `/end-session <task id>`.
