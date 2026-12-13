# Plan: T022 Sync SPEC, ADR 0009 and task status lines after T017, T019-T021

Type chore, module core (nominal), risk normal, `allow_deps: false`. Only files in `paths:` change.
No code, test, interface, behaviour or acceptance-criterion change.

## Steps (at most 7)

1. Confirm merges: `git log --oneline main | grep -E '\((#45|#51|#53|#57)\)'`. Done when all four
   show; the planner saw them on 2026-12-13 [V]: `4abc6a8 T017 … (#45)`, `73a98df T019 … (#51)`,
   `cad35ba T020 … (#53)`, `ac268df T021 … (#57)`. If one is missing, skip that task's lines in
   steps 2–4, record it under Decisions with [U], and go on.
2. Rewrite the three SPEC `Status:` lines, keeping the same number of physical lines so later line
   numbers do not move. Suggested wording:
   - `src/ingest/SPEC.md` lines 3–4 (2 lines):
     `Status: Dedup and Pending to booked approved (T004 spec gate); T019 amendment (D20–D23, E16–E20,`
     `marked "T019") approved and implemented in T019 (PR #51). Schedule is still TBD.`
   - `src/config/SPEC.md` lines 6–7 only (lines 3–5 keep their wording); line 7 becomes
     `issue paths): approved at the T020 spec gate and merged (PR #53).`
   - `src/adapters/enable-banking/SPEC.md` lines 3–4 (2 lines):
     `Status: approved (T005 spec gate: adapter interface, signing, consent, errors, profiles); implemented in T021 (PR #57).`
     `T021 amendment (aligned with the checked \`enable_banking.api.*\` facts; criteria A4–A7, A24 and examples X26–X30): approved and merged (PR #57).`
   Done when `git diff -U0` on each SPEC shows hunks only within lines 1–8 and "draft" and
   "not yet implemented" no longer occur in those lines.
3. `docs/adr/0009-deterministic-dedup-keys.md` line 3: `- Status: proposed` →
   `- Status: accepted (2026-12-13, owner)`. Done when `git diff -U0` on the ADR shows this one line.
4. Task files: replace only the draft clause on the named line, without rewrapping neighbours:
   - `docs/tasks/T017-loan-amortisation.md` line 23:
     `A17–A18 amended in T017, approved at the T017 spec gate.`
   - `docs/tasks/T019-ingest-dedup-pending-booked.md` line 23:
     `D20–D23 are the T019 amendment (approved at the T019 spec gate).`
   - `docs/tasks/T020-config-server-url-key-tests.md` line 20: `(draft, awaiting spec gate)` →
     `(approved at the T020 spec gate)`, rest of the line unchanged.
   - `docs/tasks/T021-enable-banking-adapter-implementation.md` line 23: `(draft, awaiting spec gate)`
     → `(approved at the T021 spec gate)`, rest of the line unchanged.
   Done when `git diff -U0 docs/tasks/T017-* docs/tasks/T019-* docs/tasks/T020-* docs/tasks/T021-*`
   shows exactly one changed line per file, at those line numbers.
5. `docs/STATUS.md`:
   - "Current task": replace `ADR 0009 proposed.` with `ADR 0009 accepted (T022).`; add T022 as
     the current chore in the first line if the session's `/end-session` does not already.
   - "Next 3 tasks" item 1: drop only `T022 status-sync chore (SPEC lines for ingest, config,
     enable-banking; ADR 0009 \`accepted\`; task lines of T017, T019–T021).`; keep the T019 and T020
     follow-ups (rewrap them).
   - "Waiting on the owner": remove the T020 config status-line item, the T019 ADR 0009 / ingest
     status-line item, the T017 task-file line item and the T021 adapter status-line item. Leave the
     T014, turn-budget, T003, T004, T005/T021 fact and Dependabot items untouched.
   - `Last updated:` stays 2026-12-13.
   Done when `wc -l docs/STATUS.md` is at most 60 (61 now; the edits remove about 5 lines).
6. Verify: `git diff --stat main...HEAD` plus working tree lists only files in `paths:` (and the
   T022 task file and plan); `git status --porcelain scripts .github .claude` prints nothing;
   `pnpm check` passes. Done when all three hold.

## Files to touch
- `src/ingest/SPEC.md`: `Status:` lines 3–4.
- `src/config/SPEC.md`: `Status:` lines 6–7 (the T020 part only).
- `src/adapters/enable-banking/SPEC.md`: `Status:` lines 3–4.
- `docs/adr/0009-deterministic-dedup-keys.md`: line 3 only.
- `docs/tasks/T017-loan-amortisation.md` line 23, `docs/tasks/T019-ingest-dedup-pending-booked.md`
  line 23, `docs/tasks/T020-config-server-url-key-tests.md` line 20,
  `docs/tasks/T021-enable-banking-adapter-implementation.md` line 23.
- `docs/STATUS.md`: "Current task", "Next 3 tasks" item 1, "Waiting on the owner".
- (Bookkeeping by /end-session: `docs/tasks/T022-sync-status-after-t021.md` Progress.)

## Acceptance criteria
- [ ] Merges of #45, #51, #53, #57 confirmed in `git log`, else [U] under Decisions: step 1,
      checked by the `git log` command in step 1.
- [ ] Ingest `Status:` wording (T004 approved; T019 amendment approved and implemented, PR #51;
      Schedule TBD): step 2, checked by `git diff src/ingest/SPEC.md`.
- [ ] Config `Status:` T020 part approved and merged (PR #53), other sections unchanged: step 2,
      checked by `git diff -U0 src/config/SPEC.md` (hunk at lines 6–7 only).
- [ ] Enable Banking `Status:` approved at T005, implemented in T021 (PR #57), amendment approved and
      merged, "not yet implemented" removed: step 2, checked by `git diff src/adapters/enable-banking/SPEC.md`.
- [ ] ADR 0009 `- Status: accepted (2026-12-13, owner)`, nothing else: step 3, checked by
      `git diff -U0 docs/adr/0009-deterministic-dedup-keys.md`.
- [ ] Task-file draft sentences updated, nothing else: step 4, checked by `git diff -U0` on the four files.
- [ ] Only SPEC lines 1–8, the ADR status line and the named task lines change: steps 2–4, checked
      by `git diff --stat` and the `-U0` diffs in step 6.
- [ ] STATUS items removed, "Current task" no longer says proposed, item 1 loses only the chore
      part, at most 60 lines: step 5, checked by `git diff docs/STATUS.md` and `wc -l docs/STATUS.md`.
- [ ] `pnpm check` passes: step 6.
- [ ] Nothing under `scripts/`, `.github/`, `.claude/` changes: step 6, checked by
      `git status --porcelain scripts .github .claude`.

## Risks
- ADR 0009 acceptance rests on reading the owner's task request as acceptance [U] (task Decisions).
  The task explicitly asks for `accepted (2026-12-13, owner)`, so the mechanic applies it; the plan
  gate is where the owner can object.
- Other lines still mention "draft" as history or follow-ups: T017 line 100, T020 line 94, T021
  line 66. They are outside the named lines; the criterion says nothing else changes, so they stay [L].
- Spec-gate dates are not recorded [?]: wording cites PR numbers, not dates (task Decisions).
- Rewrapping could shift line numbers: suggested wording keeps the same physical line count; the
  `-U0` diffs catch a shift. The enable-banking lines are already long; keep the existing style.
- `/end-session` also writes STATUS.md: keep the 60-line limit in mind when it adds its own lines.
- Public repository: wording is generic; no owner detail is involved [V].

## Check commands
- `pnpm check:fast` after each edit step; `pnpm check` before /end-session.
- `git diff --stat`, `git diff -U0 <file>` per touched file, `wc -l docs/STATUS.md`,
  `git status --porcelain scripts .github .claude`.
