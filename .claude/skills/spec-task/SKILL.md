---
name: spec-task
description: Spec phase for one task - interview the owner about requirements and write the module SPEC section. Started by the task runner.
disable-model-invocation: true
effort: high
arguments: [id]
argument-hint: "<task-id>"
---

# Spec task $id

Write the SPEC section for task $id by interviewing the owner about **requirements, never about
their personal details**. Nothing the owner says about their own situation goes into any file.

**Unattended run** (the session context says so): there is no interview. Skip section 2 except its
last rule and "Task size", answer each question yourself with the option you would recommend, and
record it in "Decisions and assumptions" with the label [U]. With more than 12 acceptance criteria,
split the task yourself. Skip step 3 of "Finish".

## 1. Read (before asking anything)

- The task file `docs/tasks/$id-*.md` (not the `-plan.md`): goal, module, `spec:` anchor.
- The module's `src/<module>/SPEC.md` and `src/<module>/CLAUDE.md`.
- The ADRs in `docs/adr/` that the task or SPEC mention.
- `docs/research/INDEX.md`, then only the research section relevant to this task.

## 2. Interview

- At most 5 questions per round. Number them. Offer a default or options for each.
- Ask about behaviour, inputs, outputs, edge cases, failure handling, what is out of scope.
- Never ask for amounts, account numbers, bank names, credentials or documents.
- If an answer depends on the owner's situation (for example annuity versus serial loans), turn it
  into a config option with a generic name and a synthetic example value.
- Stop interviewing when every acceptance criterion is testable, or after 3 rounds; leave the
  rest as open questions.

### Task size

With more than about 12 acceptance criteria, consider splitting the task: larger ones have often
needed several test sessions. Before writing the SPEC section, propose a split to the owner in which
each part can be tested and merged on its own. The owner decides.

- Split: this task keeps the first part. List each other part under "Out of scope" as
  `Follow-up task: <generic title>`, and tell the owner to run `pnpm task new "<title>"` for it.
- Not split: record the number of criteria and the reason in "Decisions and assumptions".

## 3. Write the SPEC section (at the task's `spec:` anchor)

1. **Public API** as TypeScript signatures, with a one-line doc comment each.
2. **Acceptance criteria** as a checklist (`- [ ] ...`), each one checkable by a test.
3. **Invariants** (properties that always hold; these become property tests).
4. **Synthetic examples**: inputs and expected outputs with invented round numbers.
5. **Config options**: name, type, default, generic description, synthetic example.
6. **Out of scope.**
7. **Open questions**, each with a label: [V] primary source, [L] likely, [U] unverified, [?] unknown.

Also:
- Copy the acceptance criteria into the task file's "Acceptance criteria" section.
- New public facts the spec needs: add a placeholder to `data/facts.json` with label `?`, value
  "unknown", status "unknown" and `next_check` set to today, so `pnpm task facts` picks it up.
  Role sessions have no web access: do not run `/reverify-facts` here. List the fact as an open
  question and tell the owner to run `pnpm task facts <fact-id>`. Never type a rate or limit from memory.
- Decisions go in the task's "Decisions and assumptions" section, with labels; a lasting
  architectural decision gets `/new-adr`.
- Write no approval status in the SPEC: the runner records the gates (`pnpm task status`).

## 4. Finish

1. Re-read everything you wrote and remove anything that describes the owner rather than the app.
2. Run `/end-session $id`.
3. Then tell the owner, briefly: which sections changed, the open questions, and that they approve
   with `pnpm task approve $id spec` (or `pnpm task reject $id spec "<reason>"`), and to type `/exit`.
