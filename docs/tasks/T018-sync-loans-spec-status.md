---
id: T018
title: Sync loans SPEC status line after T017
module: loans
type: chore
risk: normal
allow_deps: false
paths:
  - src/loans/SPEC.md
  - docs/STATUS.md
created: 2026-12-13
---
## Goal

The `Status:` line of `src/loans/SPEC.md` (lines 3 to 5) still says the T017 amendment (early row
bound, thrown errors: A17, A18, X16–X18) is "draft, awaiting spec gate" and that Amortisation is
"not yet implemented", although T017 passed its gates and merged. Update only that status line so
that a reader (human or agent) can trust it. Then bring `docs/STATUS.md` in line: remove the
matching items and make its fact items match the current labels in `data/facts.json`.
No behaviour, interface, test or acceptance-criterion changes.

## Acceptance criteria

- [ ] Before changing the line, confirm in `git log` that T012 (PR #36) and T017 (PR #45) merged; if
      one did not, leave the line and record it under Decisions with `[U]`.
- [ ] The `Status:` line of `src/loans/SPEC.md` says: Amortisation approved at the T012 spec gate
      (PR #36) and implemented in T017 (PR #45); the T017 amendment (early row bound, thrown errors:
      A17, A18, X16–X18) approved and merged. Payment detection and Year-end check stay
      "not specified".
- [ ] Only lines 1 to 6 of `src/loans/SPEC.md` change (`git diff --stat` and a review of the diff).
- [ ] `docs/STATUS.md`, "Waiting on the owner":
  - the item about the loans SPEC status line is removed;
  - the T015 item (`node.sqlite.stability`) is removed: the fact is [V] in `data/facts.json`;
  - the T005 item loses `enable_banking.api.*` (all [V]); `enable_banking.access_limit_unit` stays
    with its current label;
  - every remaining fact item shows the label that `data/facts.json` has now; an item whose facts
    are all [V] is removed. Check each id in `data/facts.json` before editing.
- [ ] `docs/STATUS.md`, "Next 3 tasks": item 3 loses only the loans status-line chore part (the
      planner and planner-web part stays); the file stays at most 60 lines.
- [ ] `pnpm check` passes.
- [ ] Nothing under `scripts/`, `.github/` or `.claude/` changes (owner-only).

## Progress / hand-off (written by /end-session)
- **Phase and state:** merge gate: status written as merged
- **Done:** "T018: sync loans SPEC status line and STATUS fact items"; `pnpm check` passed.
- **Next step:** none for the mechanic; the runner's next gate.
- **Failing checks:** none.
- **Files changed:** `src/loans/SPEC.md`, `docs/STATUS.md`, `docs/tasks/T018-sync-loans-spec-status.md`.
- Open questions for the owner:
  - "Next 3 tasks" item 2 in STATUS still says T005 waits for its API facts, although all
    `enable_banking.api.*` facts are [V]. Left unchanged (outside this task's scope).
  - `docs/tasks/T017-loan-amortisation.md` line 23 still calls the amendment a draft.

## Decisions and assumptions (with labels)

- Type, module, risk, paths and the wanted status wording were given by the owner when the task was
  created (2026-12-13) [V]. The owner widened the scope the same day to the `docs/STATUS.md` fact
  items [V]. The scope went into this task, not a new T019, because the runner picks the first
  unmerged task and T018 would otherwise run first and repeat the same SPEC edit.
- T017 passed its spec gate for the amendment and merged in PR #45 [L] (from `git log` and
  `docs/STATUS.md`); the mechanic re-confirms in `git log` before editing.
- Labels in `data/facts.json` on 2026-12-13: `node.sqlite.stability` [V], `enable_banking.api.*` [V],
  all `lending.*` [V], `tax.withholding.amount_above_pay_rule` [L],
  `enable_banking.pending_date_range`, `sb1.personal_client.pending_transactions` and
  `enable_banking.access_limit_unit` [?] [V]. These can change before the task runs; the mechanic
  reads them again.
- With all `lending.*` facts [V], the T006 item looks resolved. The mechanic removes it only if no
  other open point remains in it [L].
- `docs/tasks/T017-loan-amortisation.md` line 23 still says the amendment is "draft, awaiting the
  spec gate"; it is outside `paths:` and stays as a historical record [U]. Ask the owner if it
  should be updated too.
- Planner (2026-12-13): both merges are in `git log` (`08be145` #36, `4abc6a8` #45) [V]. Fact
  labels were re-read and match the list above [V]. The T006 item holds no open point apart from
  its `lending.*` facts, so the plan removes it [L]. The T003 item gets its current label [L] added.
- Mechanic (2026-12-13): both merges re-confirmed in `git log`; fact labels re-read, same as the
  planner list [V]. The plan was followed without deviation [V].
