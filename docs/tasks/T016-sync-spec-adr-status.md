---
id: T016
title: Sync SPEC and ADR status lines
module: core
type: chore
risk: normal
allow_deps: false
paths:
  - src/core/SPEC.md
  - src/config/SPEC.md
  - src/loans/SPEC.md
  - src/planner/SPEC.md
  - src/planner-web/SPEC.md
  - src/store/SPEC.md
  - docs/adr/0007-planner-local-page.md
  - docs/adr/0008-withholding-table-lookup.md
  - docs/adr/0010-planner-page-access.md
  - docs/adr/0011-store-field-encryption.md
  - docs/STATUS.md
created: 2026-12-12
---
## Goal

Several SPEC.md files still say "draft, awaiting spec gate" for sections that passed the spec gate
and were merged, and several ADRs still say "proposed" after the owner accepted them. Update only
the status lines so that a reader (human or agent) can trust them, then remove the matching
"waiting on the owner" items from `docs/STATUS.md`. No behaviour, interface or acceptance
criterion changes.

## Acceptance criteria

- [ ] The `Status:` line (lines 3 to 5) of each SPEC below says the named section is approved at its
      spec gate, with the task id; merged sections say merged, spec-only sections say not yet
      implemented. Sections that never had a spec gate keep their current wording.
  - `src/core/SPEC.md`: Money › Rate helpers (T013), approved and merged.
  - `src/config/SPEC.md`: Planner options (T014), approved and merged.
  - `src/loans/SPEC.md`: Amortisation (T012), approved, not yet implemented; Payment detection and
    Year-end check stay "not specified".
  - `src/planner/SPEC.md`: Scenarios (T006), approved, not yet implemented.
  - `src/planner-web/SPEC.md`: Local server (T007), approved, not yet implemented.
  - `src/store/SPEC.md`: Schema, Encryption and Scenarios (T015), approved and merged.
- [ ] ADRs 0007, 0008, 0010 and 0011 have `- Status: accepted (2026-12-12, owner)`; nothing else in
      them changes. ADR 0009 stays proposed (decided in T004).
- [ ] Before changing a line, confirm in `git log` that the named task's PR merged; if one did not,
      leave that line and record it under Decisions with `[U]`.
- [ ] `docs/STATUS.md`: the two status-line items under "Waiting on the owner" are removed or
      reduced to what is still open (the T014 test-helper note D14 stays); at most 60 lines.
- [ ] Only lines 1 to 6 of each SPEC.md and the status line of each ADR change (`git diff --stat`
      and a review of the diff).
- [ ] `pnpm check` passes.
- [ ] Nothing under `scripts/`, `.github/` or `.claude/` changes (owner-only).

## Progress / hand-off (written by /end-session)
- **Phase and state:** implement done; `pnpm check` passed (exit shown by its final PASS lines).
- **Done:** all status lines synced, ADRs 0007, 0008, 0010, 0011 accepted, two STATUS items cleared.
  Merges re-confirmed in `git log` [V]. Commit: "T016: sync SPEC and ADR status lines".
- **Next step:** review and merge gate (owner/runner).
- **Failing checks:** none.
- **Files changed:** docs/STATUS.md, docs/adr/0007, 0008, 0010, 0011, the SPEC.md of core, config,
  loans, planner, planner-web and store, and this task file.

## Decisions and assumptions (with labels)

- The owner chose to accept ADRs 0007, 0008, 0010 and 0011 on 2026-12-12 [V]; 0009 stays proposed.
- `module: core` is nominal; `paths:` lists every file the mechanic may touch [V] (owner choice).
- T006, T007 and T012 were spec-only tasks, so their sections are approved but not implemented [L]
  (from `docs/STATUS.md`); confirm against the task files. Confirmed: all three have
  `type: spec-only` and merged (git log, 2026-12-12) [V].
- Spec-gate dates are not recorded [?]; the new status lines cite the PR number, not a date.
  Approval is inferred from the merge [L].
- Status lines in loans and store were re-wrapped to two lines; still within lines 1 to 6 [V].
