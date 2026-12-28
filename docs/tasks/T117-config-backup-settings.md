---
id: T117
title: "Config: backup directory and backup key"
module: config
type: feature
risk: security
spec: src/config/SPEC.md#backup-options
allow_deps: false
depends_on: []
paths: []
created: 2026-12-27
source: roadmap G7
---
## Goal
The instance config can say where backups of the store go and which secret holds the backup key. This adds an optional section `backup` with two
required fields, `dir` (an absolute path) and `key_ref` (a `secret:<name>` reference), to the SPEC, schema and types of `src/config` and to
`config/example.json` with synthetic values. A config without the section stays valid and means that no backup is set up. The spec phase first writes
a new section, § Backup options, in `src/config/SPEC.md`, because that SPEC rejects unknown keys.

Not in this task:
- Reading the settings: the backup command does that, in a task of its own.
- Writing or restoring a backup (T115, T116), and resolving the reference (`src/secret-refs`).
- Checks on the file system: whether the directory exists, its mode, and whether it is outside this repository.
- A schedule, a number of backups to keep, a second directory or a remote address.
- A change to the fields of `store`.

## Acceptance criteria (copied from the approved SPEC section)
Every case starts from `fixtures/config/valid.json`, which stays unchanged: it has no `backup` key and no `store.tables_dir`, and
its `store.key_ref` is `secret:store-key`. `B` is `{"dir": "/var/lib/example-app/backups", "key_ref": "secret:backup-key"}`.
"Rejected at" a path means `ok: false` with exactly one issue, `invalid-schema`, at that path.

- [ ] BK1 Approved tests: no approved test, helper or fixture changes, because none lists all top-level keys of the config or uses
      `backup` as an unknown key. If an approved test fails, the phase stops and reports it.
- [ ] BK2 Example: `config/example.json` has `backup` equal to `B`. It loads with `ok: true`, and the returned `backup`
      deep-equals `B`.
- [ ] BK3 Without the section: the fixture loads, and the returned config has no `backup` key (`in` is false). With `backup` `B`
      added it also loads, the returned `backup` deep-equals `B`, and every other key of the returned config is the same as
      without it.
- [ ] BK4 `backup.dir` accepts `/var/lib/example-app/backups`, `/`, `/srv/backups/`, `/srv/..backups`, `/srv/backups..` and
      `/srv/a.b/backups`, each returned unchanged. It rejects `"backups"`, `"./backups"`, `"~/backups"`, `".."`, `"../backups"`,
      `"/.."`, `"/srv/../backups"`, `"/srv/backups/.."`, `""`, `1`, `null`, `true`, `["/srv/backups"]` and
      `{"path": "/srv/backups"}` at `backup.dir`.
- [ ] BK5 `backup.key_ref` accepts `secret:backup-key`, `secret:b` and `secret:2-backup`, each returned unchanged. It rejects
      `"backup-key"`, `"secret:"`, `"secret:Backup-Key"`, `"secret:backup_key"`, `"secret:-backup"`, `" secret:backup-key"`,
      `"/run/example-app/backup-key"`, a string of 64 zeros (the form of a key), `""`, `1`, `null`, `true`,
      `["secret:backup-key"]` and `{}` at `backup.key_ref`.
- [ ] BK6 `backup` as a whole: `null`, `[]`, `"x"`, `3` and `true` are rejected at `backup`. `B` without `dir` is rejected at
      `backup.dir`, and `B` without `key_ref` at `backup.key_ref`. `{}` gives exactly two `invalid-schema` issues, at these two
      paths. `B` with an extra key `note` is rejected at `backup.note`. `B` with `dir` renamed to `directory` gives exactly two
      `invalid-schema` issues, at `backup.directory` and `backup.dir`.
- [ ] BK7 Two keys: `B` with `key_ref` `secret:store-key` is rejected at `backup.key_ref`. It loads when `store.key_ref` is
      `secret:store-key-2` instead. With `key_ref` `secret:store-key` and `dir` `"backups"` there are exactly two `invalid-schema`
      issues, at `backup.dir` and `backup.key_ref`. With `store-key` (no `secret:`) in both references there are exactly two too,
      at `store.key_ref` and `backup.key_ref`.
- [ ] BK8 No other rule; each of these loads, with `backup` returned unchanged: `dir` `/run/example-app/actual`, which is
      `actual.work_dir`; `dir` `/var/lib/example-app/tables`, `/var/lib/example-app/tables/backups` and `/var/lib/example-app`,
      each with `store.tables_dir` `/var/lib/example-app/tables`; `key_ref` `secret:store-path`, `secret:actual-key` and
      `secret:bank-a`, which other fields of the fixture name.
- [ ] BK9 Together and without values: a config with `version` `2` and `backup`
      `{"dir": "zz-distinct-dir-zz", "key_ref": "zz-distinct-key-zz"}` gives exactly three issues, at `version`, `backup.dir` and
      `backup.key_ref`. With `secret:zz-distinct-same-zz` in both `store.key_ref` and `backup.key_ref`, the config is rejected at
      `backup.key_ref`. No issue `message` and no `formatConfigIssues` line contains `zz-distinct`.
- [ ] BK10 Types and freezing (type-level test, plus `Object.isFrozen`): `BackupConfig` is exported from `src/config/index.ts` and
      is exactly `{ readonly dir: string; readonly key_ref: SecretRef }`. `InstanceConfig` has `readonly backup?: BackupConfig`.
      In a loaded config with `B`, the returned `backup` is frozen.
- [ ] BK11 Property tests (fast-check) check every T117 invariant (`src/config/SPEC.md` § Invariants, T117). The generators cover
      `backup` absent, valid and invalid, paths with and without a `..` segment, and equal and different secret names.

## Progress / hand-off (written by /end-session)
- **Phase and state:** implement phase done; all 4 steps of the plan are finished and committed.
- **Done in the implement phase:** commits `T117: accept and return the backup section` (step 1), `T117: reject one secret for the backup key and
  the store key` (step 2) and `T117: add the backup section to the example config` (step 3). No deviation from the plan. No test, helper, fixture
  or SPEC changed in this phase (BK1, seen in the diff).
- **Done in the plan phase:** `docs/tasks/T117-plan.md`, 4 steps, no open questions (commit `T117: hand-off plan`).
- **Done in the tests phase:** the type `BackupConfig`, its export and `InstanceConfig.backup`, and three test files (commit `T117: hand-off tests`):
  - `src/config/config.backup.test.ts`: BK2 to BK9.
  - `src/config/config.backup-types.test.ts`: BK10.
  - `src/config/config.backup.properties.test.ts`: BK11, every invariant of T117.
  - BK1 has no test of its own: no approved test, helper or fixture changed, and the proof run of all tests found none that the new section
    breaks.
- Proof: 76 tests in 3 files pass with the throwaway implementation. Shown to fail: 68 on the stubs, 8 on 14 deliberate faults, 0 by the type
  check only. Not checked (names that existed before): 0. Slow (over 1 s): none.
- **Next step:** the review of the branch. Run `pnpm check` outside the sandbox, where B11 and B14 can pass.
- **Failing checks:** `pnpm test`: 9 failures, all B11 and B14 of `src/actual-sync`, known to fail inside the AI sandbox only; 12947 tests pass,
  all of `src/config` among them. The nine parts of `pnpm check` were run as separate scripts at the same time, not as one `pnpm check`; the
  other eight pass (types, lint, format, tools, golden, fixtures, secrets, public).
- **Files changed:** in the implement phase `src/config/schema.ts`, `src/config/load.ts`, `src/config/rules.ts`, `config/example.json`, this file
  and `docs/STATUS.md`; in the plan phase `docs/tasks/T117-plan.md`, `docs/tasks/T117-config-backup-settings.md` and `docs/STATUS.md`; in the
  tests phase `src/config/index.ts`, `src/config/types.ts` and the three test files above.

## Decisions and assumptions (with labels)
- The directory comes from the config, and the backup key is a secret file of its own, apart from the store key. [V] (read in `docs/ROADMAP.md`, G7)
- The secret is one more file in the secrets directory, as ADR 0012 has it, so nothing changes in how secrets are stored. [V] (read in ADR 0012)

Proposed for the spec phase:
- `dir` follows the rule of `store.tables_dir`: a string that starts with `/` and has no `..` segment. [U]
- `key_ref` has the form of every other `*_ref` field. When it names the same secret as `store.key_ref`, the config is rejected at `backup.key_ref`,
  because the goal wants two keys. Two names with the same content cannot be seen here; T115 deals with the bytes. [U]
- With the section present, a missing `dir` or `key_ref` is rejected; there is no default for either. [U]
- Synthetic values in the example: `/var/lib/example-app/backups` and `secret:backup-key`. [U]
- No issue message repeats a value from the config, as for the other fields. [V] (read in `src/config/SPEC.md`)
- The spec phase checks whether an approved test lists the top-level keys of the config or compares the whole example. If so, the new section
  names the file, so that the tests phase may change it. [U]
- The risk is security, although `config` allows normal: the section names a key, and a rule here keeps the two keys apart. [U]

Decided in the spec phase. The run was unattended, so there was no interview:
- All the proposals above are taken as they are. [U]
- Checked by searching the tests, not by running them with the new section: no approved test lists all top-level keys of the config, compares the
  whole example or uses `backup` as an unknown key. BK1 therefore names no file. [L]
- The rule about the two keys has the kind `invalid-schema`, like the rule that maps each Actual account once. It compares only valid
  references, so a reference that is not valid gives one issue and not two. [U]
- `key_ref` is compared with `store.key_ref` only, not with the other references. ADR 0022 asks for a backup key apart from the store key. [U]
- `dir` is not compared with `store.tables_dir` or `actual.work_dir`, and has no rule about whitespace, because `store.tables_dir` has none.
  Messages never show the path. [U]
- Whether a directory inside this repository should be refused is left to the backup command, as an open question in the SPEC. Recommended there:
  refuse it. [U]
- 11 acceptance criteria (BK1 to BK11), so the task is not split. [U]
- No new fact and no ADR is needed: ADR 0012 and ADR 0022 cover the secret file and the two keys. [L]

Decided in the tests phase:
- The types are already as in the SPEC, because `backup` is optional and `pnpm typecheck` passes without the schema. The two type tests of BK10
  therefore pass now; deliberate faults show that they can fail. [U]

Decided in the plan phase:
- The rule about the two keys goes in `src/config/rules.ts`, not in the zod object, because zod skips such a rule when another field has an
  issue. `SECRET_REF_PATTERN` is exported from `schema.ts` for it, inside the module only. [U]
