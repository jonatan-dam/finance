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
that a reader (human or agent) can trust it, then remove the matching items from `docs/STATUS.md`.
No behaviour, interface, test or acceptance-criterion changes.

## Acceptance criteria

- [ ] Before changing the line, confirm in `git log` that T012 (PR #36) and T017 (PR #45) merged; if
      one did not, leave the line and record it under Decisions with `[U]`.
- [ ] The `Status:` line of `src/loans/SPEC.md` says: Amortisation approved at the T012 spec gate
      (PR #36) and implemented in T017 (PR #45); the T017 amendment (early row bound, thrown errors:
      A17, A18, X16–X18) approved and merged. Payment detection and Year-end check stay
      "not specified".
- [ ] Only lines 1 to 6 of `src/loans/SPEC.md` change (`git diff --stat` and a review of the diff).
- [ ] `docs/STATUS.md`: the "Waiting on the owner" item about the loans SPEC status line is removed;
      in "Next 3 tasks", item 3 loses only the loans status-line chore part (the planner and
      planner-web part stays); at most 60 lines.
- [ ] `pnpm check` passes.
- [ ] Nothing under `scripts/`, `.github/` or `.claude/` changes (owner-only).

## Progress / hand-off (written by /end-session)
Not started.

## Decisions and assumptions (with labels)

- Type, module, risk, paths and the wanted status wording were given by the owner when the task was
  created (2026-12-13) [V].
- T017 passed its spec gate for the amendment and merged in PR #45 [L] (from `git log` and
  `docs/STATUS.md`); the mechanic re-confirms in `git log` before editing.
- `docs/tasks/T017-loan-amortisation.md` line 23 still says the amendment is "draft, awaiting the
  spec gate"; it is outside `paths:` and stays as a historical record [U]. Ask the owner if it
  should be updated too.
