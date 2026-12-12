# Plan: T016 Sync SPEC and ADR status lines

Chore. Text-only edits inside the task's `paths:`. No code, test, interface or acceptance-criterion
change.

## Pre-check done by the planner (2026-12-12)

`git log --oneline` on `main` shows every named task merged [V]:

| Task | Merge commit | PR | SPEC touched |
|---|---|---|---|
| T006 (spec-only) | bc765b2 | #30 | src/planner/SPEC.md |
| T007 (spec-only) | 7c0a1dc | #31 | src/planner-web/SPEC.md |
| T012 (spec-only) | 08be145 | #36 | src/loans/SPEC.md (and planner) |
| T013 (feature) | a85cbc9 | #37 | src/core/SPEC.md |
| T014 (feature) | 3589c75 | #38 | src/config/SPEC.md |
| T015 (feature) | eb88b40 | #39 | src/store/SPEC.md |

Task files confirm `type: spec-only` for T006, T007 and T012 [V], so "approved, not yet
implemented" is right for those three. No script under `scripts/`, `.claude/hooks/` or `.github/`
parses SPEC or ADR status lines (grep, 2026-12-12) [V], so wording is free within the criteria.

## Steps (at most 7)

1. Re-confirm merges: run `git log --oneline main | grep -E 'T0(06|07|12|13|14|15)'`. Done when
   all six appear as above. If one is missing, skip its SPEC line in step 2 and record it under
   Decisions with `[U]`.
2. Update the `Status:` lines of the six SPECs (only lines 3 to 5; keep line wrapping under about
   100 characters). Target wording:
   - `src/core/SPEC.md`: "Status: Money section approved at the T001 spec gate (2026-12-07).
     Money › Rate helpers approved at the T013 spec gate and merged (PR #37). Dates and Result: not
     yet specified."
   - `src/config/SPEC.md`: keep line 3 to 4 as is; line 5 becomes "Planner options (T014:
     `planner`, `planner_web`): approved at the T014 spec gate and merged (PR #38)."
   - `src/loans/SPEC.md`: "Status: Amortisation approved at the T012 spec gate (PR #36); not yet
     implemented. Payment detection and Year-end check: not specified."
   - `src/planner/SPEC.md`: "Status: Scenarios approved at the T006 spec gate (PR #30); not yet
     implemented."
   - `src/planner-web/SPEC.md`: "Status: Local server approved at the T007 spec gate (PR #31); not
     yet implemented."
   - `src/store/SPEC.md`: "Status: Withholding tables approved and merged (T009). Schema,
     Encryption and Scenarios approved at the T015 spec gate and merged (PR #39)."
   Done when each SPEC's diff is confined to lines 1 to 6.
3. Set `- Status: accepted (2026-12-12, owner)` on line 3 of ADRs 0007, 0008, 0010 and 0011.
   Leave ADR 0009 at `proposed`. Done when `grep -n '^- Status' docs/adr/00{07,08,09,10,11}*.md`
   shows four accepted and 0009 proposed, and each ADR diff is one line.
4. `docs/STATUS.md` "Waiting on the owner": reduce the T014 item to "T014: one test helper line
   changed despite PL preamble (D14)." and delete the item "SPEC.md status line for core, loans,
   planner, planner-web, store still says draft; ADRs 0007, 0010, 0011 still proposed." Leave the
   store follow-up about the planner-web SPEC body (it is outside lines 1 to 6, so still open).
   Done when `wc -l docs/STATUS.md` is at most 60.
5. Review: `git diff --stat` lists only files in `paths:` plus the T016 task file; `git diff`
   shows only status lines changed; `git status` shows nothing under `scripts/`, `.github/`,
   `.claude/`. Run `pnpm check`. Done when it passes.

## Files to touch

- `src/core/SPEC.md`: status line (lines 3 to 4).
- `src/config/SPEC.md`: status line (line 5).
- `src/loans/SPEC.md`: status line (line 3).
- `src/planner/SPEC.md`: status line (line 3).
- `src/planner-web/SPEC.md`: status line (line 3).
- `src/store/SPEC.md`: status line (line 3).
- `docs/adr/0007-planner-local-page.md`, `docs/adr/0008-withholding-table-lookup.md`,
  `docs/adr/0010-planner-page-access.md`, `docs/adr/0011-store-field-encryption.md`: line 3.
- `docs/STATUS.md`: two items under "Waiting on the owner" (plus the normal /end-session update).

## Acceptance criteria

- [ ] SPEC `Status:` lines say approved at the spec gate with task id; merged vs not yet
      implemented as listed; unspecified sections keep their wording: met by step 2, checked by
      `git diff src/*/SPEC.md` review.
- [ ] ADRs 0007, 0008, 0010, 0011 read `- Status: accepted (2026-12-12, owner)`, nothing else
      changes; 0009 stays proposed: met by step 3, checked by the grep in step 3 and
      `git diff docs/adr`.
- [ ] Merges confirmed in `git log` before editing; any missing one recorded `[U]`: met by step 1
      (planner pre-check above), checked by the `git log` command in step 1.
- [ ] `docs/STATUS.md` waiting items removed or reduced, D14 note kept, at most 60 lines: met by
      step 4, checked by `wc -l docs/STATUS.md` and diff review.
- [ ] Only lines 1 to 6 of each SPEC and the ADR status lines change: met by steps 2 and 3,
      checked by `git diff --stat` and `git diff -U0` in step 5.
- [ ] `pnpm check` passes: step 5.
- [ ] Nothing under `scripts/`, `.github/`, `.claude/` changes: step 5, `git status`.

## Risks

- Spec-gate approval is inferred from the merge: the runner merges a SPEC change only after its
  spec gate [L]; the merges themselves are [V] (git log). Mitigation: wording cites the PR.
- Exact spec-gate dates are not recorded in the task files [?]; the new lines give the PR number
  instead of a date rather than guess one.
- Task files T012 to T015 still quote "draft, awaiting spec gate" in their copied criteria; they
  are outside `paths:` and historical, so left alone.
- `docs/STATUS.md` is at 60 lines now; step 4 only removes lines, and /end-session must not grow
  it past 60.
- The "Current task" and "Next 3 tasks" sections still name T016 as next; /end-session updates
  them as usual.

## Check commands

- `pnpm check:fast` after each step; `pnpm check` before /end-session.
