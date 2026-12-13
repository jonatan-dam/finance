---
id: T022
title: Sync SPEC, ADR 0009 and task status lines after T017, T019-T021
module: core
type: chore
risk: normal
allow_deps: false
paths:
  - src/ingest/SPEC.md
  - src/config/SPEC.md
  - src/adapters/enable-banking/SPEC.md
  - docs/adr/0009-deterministic-dedup-keys.md
  - docs/tasks/T017-loan-amortisation.md
  - docs/tasks/T019-ingest-dedup-pending-booked.md
  - docs/tasks/T020-config-server-url-key-tests.md
  - docs/tasks/T021-enable-banking-adapter-implementation.md
  - docs/STATUS.md
created: 2026-12-13
---
## Goal

After T017, T019, T020 and T021 merged, several status lines still say "draft, awaiting spec gate"
or "not yet implemented", and ADR 0009 still says "proposed". Update only those status lines so
that a reader (human or agent) can trust them, then remove the matching items from
`docs/STATUS.md`. No behaviour, interface, test or acceptance-criterion changes.

## Acceptance criteria

- [ ] Before changing a line, confirm in `git log` that the named task's PR merged: T017 (#45),
      T019 (#51), T020 (#53), T021 (#57). If one did not, leave its lines and record it under
      Decisions with `[U]`.
- [ ] `src/ingest/SPEC.md` `Status:` line: Dedup and Pending to booked approved (T004 spec gate);
      the T019 amendment (D20–D23, E16–E20) approved and implemented in T019 (PR #51). Schedule
      stays TBD.
- [ ] `src/config/SPEC.md` `Status:` line: Server URL and keys (T020) approved at the T020 spec
      gate and merged (PR #53). The other sections keep their wording.
- [ ] `src/adapters/enable-banking/SPEC.md` `Status:` line: approved at the T005 spec gate and
      implemented in T021 (PR #57); the T021 amendment (A4–A7, A24, X26–X30) approved and merged.
      "not yet implemented" is removed.
- [ ] `docs/adr/0009-deterministic-dedup-keys.md`: `- Status: accepted (2026-12-13, owner)`;
      nothing else in it changes.
- [ ] Task files: the one sentence that calls the amendment a draft is updated to say it was
      approved at that task's spec gate, and nothing else changes:
  - `docs/tasks/T017-loan-amortisation.md` line 23 (A17–A18);
  - `docs/tasks/T019-ingest-dedup-pending-booked.md` line 23 (D20–D23);
  - `docs/tasks/T020-config-server-url-key-tests.md` line 20 (Server URL and keys);
  - `docs/tasks/T021-enable-banking-adapter-implementation.md` line 23 (A4–A7, A24).
- [ ] Only lines 1 to 8 of each SPEC.md, the status line of ADR 0009 and the named lines of the task
      files change (`git diff --stat` and a review of the diff).
- [ ] `docs/STATUS.md`: the "Waiting on the owner" items for the T020 config status line, T019
      ADR 0009 and ingest status line, the T017 task-file line and the T021 adapter status line are
      removed; "Current task" no longer says ADR 0009 is proposed; "Next 3 tasks" item 1 loses only
      the status-sync chore part. The file stays at most 60 lines.
- [ ] `pnpm check` passes.
- [ ] Nothing under `scripts/`, `.github/` or `.claude/` changes (owner-only).

## Progress / hand-off (written by /end-session)
- **Phase and state:** plan done; waiting on the plan gate.
- **Done:** wrote `docs/tasks/T022-plan.md` (6 steps); merges #45, #51, #53, #57 seen in `git log`
  on 2026-12-13 [V]. Commit: "T022: hand-off plan".
- **Next step:** owner reviews the plan at the plan gate; then the mechanic runs steps 1–6.
- **Failing checks:** none (no code changed; `pnpm check` not run in the plan phase).
- **Files changed:** `docs/tasks/T022-plan.md`, `docs/tasks/T022-sync-status-after-t021.md`,
  `docs/STATUS.md`.
- Open questions for the plan gate: (1) ADR 0009 acceptance is read from the task request [U] and
  applied as the task asks; (2) other historical "draft" mentions (T017 line 100, T020 line 94,
  T021 line 66) stay unchanged, as the criteria name only one line per file [L].

## Decisions and assumptions (with labels)

- The owner asked for this task on 2026-12-13, with ADR 0009 in its title; that is read as the
  owner accepting ADR 0009 on that date [U]. If not, the mechanic leaves ADR 0009 proposed and
  records it here.
- `module: core` is nominal, as in T016; `paths:` lists every file the mechanic may touch [L].
- Each amendment passed its spec gate before its tests were written, inferred from the merge [L];
  spec-gate dates are not recorded [?], so status lines cite the PR number, not a date.
- Changing the historical "draft" sentence in the task files was left open in T018 [U]; this task
  includes it because the title asks for task status lines.
- PR numbers are from `git log` on 2026-12-13: #45, #51, #53, #57 [V].
