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
Not started.

## Decisions and assumptions (with labels)
- Module is `config`, as for earlier option tasks (T011, T014, T033, T038); the field list comes from
  `src/actual-sync/SPEC.md` § Config options [V] (repository source, 2026-12-21).
- Risk is security: the fields hold a local path for an unencrypted budget copy and a secret reference [L].
- The spec anchor `#actual-sync-options` is new; the spec phase may rename it and update this field [U].
- `actual.server_url`, `actual.budget_ref` and `actual.api_key_ref` exist and stay unchanged [V] (same SPEC
  section).
- No new dependency is needed [L].
