---
id: T060
title: "Actual sync: config fields for work folder, account mapping and run settings"
module: config
type: feature
risk: security
spec: src/config/SPEC.md#actual-sync-options
allow_deps: false
paths: []
created: 2026-12-21
---
## Goal
Add the instance-config fields that `src/actual-sync/SPEC.md` § Config options defines to the `src/config` SPEC,
schema, types and `config/example.json` (synthetic values): `accounts[].actual` with `account_id` and
`start_date`, `actual.max_deletes_per_account`, `actual.work_dir`, `actual.encryption_password_ref` and
`actual.step_timeout_ms`. The loader also rejects a config in which two accounts map to the same Actual
`account_id`, which `resolvePushTargets` does not check. The spec phase writes a new section in
`src/config/SPEC.md` and stops at the spec gate.

Not in this task:
- Storing the `pushed` list, wiring fetch, store and push, the stop-signal handler, the push command with
  `--disable-sigusr1` and the check by hand (the next actual-sync task).
- Checks that need the file system at load time (that `work_dir` exists, its mode, that it is outside the
  repository): `openWorkFolder` already does them at run time (T052). Whether config repeats any of them is for
  the spec phase.

## Acceptance criteria (copied from the approved SPEC section)
(filled at the spec gate)

## Progress / hand-off (written by /end-session)
- **Phase and state:** spec, in progress. The session reached the context limit while waiting for the
  owner's answers to interview round 1. Nothing is written in `src/config/SPEC.md` yet.
- **Done:** read the task, `src/config/SPEC.md`, `src/config/CLAUDE.md`, `src/actual-sync/SPEC.md`
  (§ Push types, § Work folder, § Library process options, § Config options, § Out of scope), the
  actual `actual` sections of `config/example.json` and `fixtures/config/valid.json`. Asked round 1.
- **Next step:** ask the owner the round 1 questions below again (or read the answers if given), then
  write the new section at `#actual-sync-options` in `src/config/SPEC.md`: types in § Public API
  (`AccountConfig.actual?`, the new `ActualConfig` fields, a type-level check that `AccountConfig` is
  assignable to actual-sync's `PushAccountConfig`), validation rules, acceptance criteria (start from
  `fixtures/config/valid.json`; the tests phase adds the three required fields to it and to
  `config/example.json`, and maps at least one account), invariants, examples, Config options rows,
  Out of scope, Open questions. Copy the criteria into this file.
- **Round 1 questions (defaults in brackets):**
  1. Are `max_deletes_per_account`, `work_dir` and `step_timeout_ms` required, as in the actual-sync
     SPEC, or do some get defaults? [all three required]
  2. Load-time checks on the `work_dir` string: the `store.tables_dir` rule (starts with `/`, no `..`
     segment) plus no `*` and no whitespace or control character; or the `tables_dir` rule only; or
     non-empty only. [`tables_dir` rule + no `*` + no whitespace or control character]
  3. Format of `accounts[].actual.account_id`: non-empty string only; printable ASCII with a length
     cap; or UUID only. [non-empty string only]
  4. A repeated `account_id` (exact string compare): `invalid-schema` at each repeat's
     `accounts[i].actual.account_id`; `invalid-reference` there; or one issue at `accounts`.
     [`invalid-schema` at each repeat, first use not reported]
  5. No upper bound on `max_deletes_per_account` beyond the safe-integer limit, no rule between
     `encryption_password_ref` and other `*_ref` fields, no check of `start_date` against today.
     [as stated]
- **Failing checks:** none run (spec phase).
- **Files changed:** `docs/tasks/T060-actual-sync-config-fields.md`, `docs/STATUS.md`.
- SPEC-QUESTION: round 1 of the interview is unanswered (questions above).

## Decisions and assumptions (with labels)
- Module is `config`, as for earlier option tasks (T011, T014, T033, T038); the field list comes from
  `src/actual-sync/SPEC.md` § Config options [V] (repository source, 2026-12-21).
- Risk is security: the fields hold a local path for an unencrypted budget copy and a secret reference [L].
- The spec anchor `#actual-sync-options` is new; the spec phase may rename it and update this field [U].
- `actual.server_url`, `actual.budget_ref` and `actual.api_key_ref` exist and stay unchanged [V] (same SPEC
  section).
- No new dependency is needed [L].
