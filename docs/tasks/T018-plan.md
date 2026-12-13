# Plan: T018 Sync loans SPEC status line after T017

Type chore, module loans, risk normal, `allow_deps: false`. Paths: `src/loans/SPEC.md`,
`docs/STATUS.md`. No code, test, interface or acceptance-criterion change.

## Steps (at most 7)

1. Confirm merges: run `git log --oneline main | grep -E '\(#36\)|\(#45\)'`. Done when both
   `08be145 T012: Loan amortisation (spec) (#36)` and `4abc6a8 T017: Loan amortisation (tests and
   implementation) (#45)` show (both seen by the planner on 2026-12-13 [V]). If one is missing, stop
   step 2, record it under Decisions with [U], and go on with steps 3–5.
2. Rewrite the `Status:` line (currently lines 3–5) of `src/loans/SPEC.md`. Suggested wording,
   wrapped to at most 3 lines so the line numbers below stay put:
   `Status: Amortisation approved at the T012 spec gate (PR #36) and implemented in T017 (PR #45);`
   `T017 amendment (early row bound, thrown errors: A17, A18, X16–X18) approved and merged. Payment`
   `detection and Year-end check: not specified.`
   Done when `git diff --stat src/loans/SPEC.md` shows only this file with a few lines, and
   `git diff -U0 src/loans/SPEC.md` shows hunks only inside lines 1–6.
3. Re-read the labels in `data/facts.json` for every fact id named in `docs/STATUS.md`
   "Waiting on the owner" (e.g. `node -e` over the file, or grep each id). Done when the mechanic has
   the current label of: `node.sqlite.stability`, `tax.withholding.amount_above_pay_rule`,
   `enable_banking.pending_date_range`, `sb1.personal_client.pending_transactions`,
   `enable_banking.api.*` (7 ids), `enable_banking.access_limit_unit`, `lending.*` (7 ids).
   Planner reading on 2026-12-13: `node.sqlite.stability` V; `tax.withholding.amount_above_pay_rule`
   L; `enable_banking.pending_date_range` ?, `sb1.personal_client.pending_transactions` ?;
   all 7 `enable_banking.api.*` V; `enable_banking.access_limit_unit` ?; all 7 `lending.*` V.
   If a label differs at run time, use the run-time label.
4. Edit `docs/STATUS.md` "Waiting on the owner" (with the planner's reading):
   - remove the item "SPEC.md status line for loans still says draft …";
   - remove the T015 item (`node.sqlite.stability` is V);
   - T003 item: append the current label, e.g. `` - T003: `pnpm task facts tax.withholding.amount_above_pay_rule` [L]. ``;
   - T004 item: unchanged (both facts ?, label already [?]);
   - T005 item becomes `` - T005: fact `enable_banking.access_limit_unit` [?]; before its tests task. ``;
   - remove the T006 item: all `lending.*` facts are V and the item holds no other open point
     (its second clause, "lending checks stay `unknown` until then", depends only on those facts) [L];
   - leave the non-fact items (T014, turn-budget hook, Dependabot) untouched.
   Done when every remaining fact item in that section carries the label `data/facts.json` has.
5. Edit `docs/STATUS.md` "Next 3 tasks" item 3: drop only
   "T018: SPEC status-line sync chore for loans (after T017). Then"; keep the planner and planner-web
   text (capitalise "Planner"). Leave items 1 and 2 as they are. Update `Last updated:` if it is not
   already 2026-12-13. Done when `wc -l docs/STATUS.md` is at most 60 (it is 60 now; the edits remove
   about 3 lines) and `git diff --stat` lists only `src/loans/SPEC.md` and `docs/STATUS.md`
   (plus the task file and plan, written by the session itself).
6. Run `pnpm check`. Done when it passes; also `git status --porcelain scripts .github .claude`
   prints nothing.

## Files to touch
- `src/loans/SPEC.md`: the `Status:` line only (lines 3–5).
- `docs/STATUS.md`: "Waiting on the owner" items, "Next 3 tasks" item 3, `Last updated`.
- (Session bookkeeping, written by /end-session: `docs/tasks/T018-sync-loans-spec-status.md` Progress.)

## Acceptance criteria
- [ ] Confirm in `git log` that T012 (PR #36) and T017 (PR #45) merged, else record [U]: step 1,
      checked by the `git log` command in step 1.
- [ ] SPEC `Status:` line has the required wording; Payment detection and Year-end check stay
      "not specified": step 2, checked by reading `git diff src/loans/SPEC.md`.
- [ ] Only lines 1–6 of `src/loans/SPEC.md` change: step 2, checked by `git diff --stat` and
      `git diff -U0 src/loans/SPEC.md`.
- [ ] STATUS "Waiting on the owner": loans status-line item removed, T015 item removed, T005 item
      loses `enable_banking.api.*`, remaining fact items show current labels, all-[V] items removed:
      steps 3–4, checked by comparing each id in the diff against `data/facts.json`.
- [ ] STATUS "Next 3 tasks" item 3 loses only the chore part; file at most 60 lines: step 5,
      checked by `git diff docs/STATUS.md` and `wc -l docs/STATUS.md`.
- [ ] `pnpm check` passes: step 6.
- [ ] Nothing under `scripts/`, `.github/`, `.claude/` changes: step 6, checked by
      `git status --porcelain scripts .github .claude` and `git diff --stat main...HEAD`.

## Risks
- Fact labels may change between planning and running (re-verify PRs land often): step 3 re-reads
  `data/facts.json`; the run-time label wins [V for the 2026-12-13 reading].
- T006 item removal: the item mentions "lending checks stay `unknown`". That is the SPEC's behaviour
  for `?` facts, not a separate open point, so with all `lending.*` V the item is resolved [L].
- "Next 3 tasks" item 2 still says T005 waits until "its API facts are checked", although those facts
  are now V. The task scopes only item 3, so item 2 stays; listed as an open question for the
  owner [L].
- `docs/tasks/T017-loan-amortisation.md` line 23 still says "draft, awaiting the spec gate"; outside
  `paths:`, left as a historical record [U] (open question in the task file).
- Rewrapping the status line could shift line 6 (blank) or line 7 (Labels): keep the new line at
  3 lines so lines 7+ are untouched; the `-U0` diff check catches a shift.
- Public repository: wording stays generic; no owner detail is involved in this chore [V].

## Check commands
- `pnpm check:fast` after each edit step; `pnpm check` before /end-session.
- `git diff --stat`, `git diff -U0 src/loans/SPEC.md`, `wc -l docs/STATUS.md`.
