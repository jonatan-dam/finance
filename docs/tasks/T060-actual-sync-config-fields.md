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
From `src/config/SPEC.md` § Acceptance criteria › Actual sync options (T060); the SPEC is the source.

Every case starts from `fixtures/config/valid.json` as the tests phase changes it (AS1): `actual` has
`max_deletes_per_account` 10, `work_dir` `"/run/example-app/actual"` and `step_timeout_ms` 60000, and no
`encryption_password_ref`; `accounts[0]` (`acc-001`) has `actual` `A` =
`{"account_id": "synthetic-actual-account-1", "start_date": "2026-03-01"}`, and `accounts[1]` (`acc-002`)
has no `actual`. "A third account" is `{"id": "acc-003", "bank": "bank-a", "nickname": "spare", "kind":
"savings", "on_budget": true}` appended to `accounts`.

- [ ] AS1 Fixture and example. The tests phase adds the three required fields and `A`, as stated above, to
      `fixtures/config/valid.json`. It adds `max_deletes_per_account`, `work_dir`,
      `encryption_password_ref` and `step_timeout_ms` to `ACTUAL_FIELDS` in
      `src/config/config.server-url-keys.properties.test.ts`, and changes no other approved test.
      `config/example.json` carries all four new `actual` fields and an `actual` mapping on at least one
      account but not on all, with synthetic values, and loads with `ok: true`. The approved config and
      actual-sync tests then pass unchanged. If any other approved test fails, the phase stops and reports it.
- [ ] AS2 Mapping accepted: the fixture loads, the returned `accounts[0].actual` deep-equals `A`, and the
      returned `accounts[1]` has no `actual` key (`"actual" in account` is false). Each of these as
      `accounts[0].actual.account_id` loads and is returned unchanged: `" "`, `"x"`, a string of 300 `a`,
      `"Konto ø"` and `"acc-001"` (the app's own account id).
- [ ] AS3 Mapping rejected, each a single change giving `invalid-schema` at the stated path:
      `accounts[0].actual` `null`, `[]`, `"x"` and `1` at `accounts[0].actual`; `{}` at both
      `accounts[0].actual.account_id` and `accounts[0].actual.start_date`; an extra key `note` at
      `accounts[0].actual.note`; `account_id` `""`, `null`, `1` and removed at
      `accounts[0].actual.account_id`; `start_date` `"2026-02-30"`, `"2026-3-1"`, `""`, `null`, `20260301`
      and removed at `accounts[0].actual.start_date`.
- [ ] AS4 Each Actual account once: `A` also on `accounts[1]` gives exactly one issue, at
      `accounts[1].actual.account_id`. `A` on all three accounts (with a third account) gives exactly two
      issues, at `accounts[1].actual.account_id` and `accounts[2].actual.account_id`, and none at
      `accounts[0]`. Ids `"a"` and `"A"`, and `"a"` and `"a "`, on `accounts[0]` and `accounts[1]` load.
      Two accounts with different ids and the same `start_date` load. `""` on `accounts[0]` and on
      `accounts[1]` gives one issue at each of their `account_id` paths, and none for the repeat.
- [ ] AS5 `actual.max_deletes_per_account` accepts `0`, `1` and `9007199254740991`, returned unchanged.
      It rejects `-1`, `1.5`, `"10"`, `null`, `true`, `9007199254740992` and removed, at
      `actual.max_deletes_per_account`.
- [ ] AS6 `actual.step_timeout_ms` accepts `1`, `60000` and `2147483647`, returned unchanged. It rejects
      `0`, `-1`, `1.5`, `"60000"`, `null`, `2147483648` and removed, at `actual.step_timeout_ms`.
- [ ] AS7 `actual.work_dir` accepts, each returned exactly: `"/run/example-app/actual"`, `"/"`,
      `"/a/./b"`, `"/a//b/"`, `"/a..b/c"`, `"/a/.../b"`, `"/a/b.."` and `"/data/ø"`.
- [ ] AS8 `actual.work_dir` rejects each of these with exactly one issue, at `actual.work_dir`: `""`,
      `"run/x"`, `"./x"`, `"/a/../b"`, `"/a/.."`, `"/.."`, `"/a/*"`, `"/a*b"`, `"/a b"`, `" /a"`,
      `"/a\t"`, `"/a\n"`, `"/a\u0000"`, `"/a\u007f"`, `"/a\u0085"`, `"/a\u00a0"`, `"/a\u2028"`,
      `"/a/../b c*"` (several rules broken), `null`, `1`, `["/a"]` and removed.
- [ ] AS9 `actual.encryption_password_ref`: without it the returned `actual` has no such key;
      `"secret:actual-encryption-password"` is returned unchanged; the same value as `api_key_ref` loads.
      `""`, `"plain-password"`, `"secret:Upper"`, `null` and `1` are rejected at
      `actual.encryption_password_ref`.
- [ ] AS10 Together and without values: one config with `accounts[0].actual.start_date` `"2026-02-30"`,
      `accounts[1].actual` `{"account_id": "synthetic-actual-account-1", "start_date": "2026-04-01"}`
      (a repeat), `max_deletes_per_account` `-1`, `step_timeout_ms` `0`, `work_dir` `"x"` and
      `encryption_password_ref` `"x"` gives at least those six issues, at their paths. No issue `message`
      and no `formatConfigIssues` line contains a value from the new fields, checked with `account_id`
      `"zz-distinct-actual-id-zz"` on two accounts, `start_date` `"zz-distinct-date-zz"`, `work_dir`
      `"/zz-distinct-dir-zz/*"`, `encryption_password_ref` `"zz-distinct-pass-zz"`,
      `max_deletes_per_account` `987654.5` and `step_timeout_ms` `987653.5`.
- [ ] AS11 Types and freezing (type-level test, plus `Object.isFrozen`): `AccountActualConfig` is exported
      from `src/config/index.ts` and is exactly `{ readonly account_id: string; readonly start_date:
      IsoDate }`. `AccountConfig` has `readonly actual?: AccountActualConfig`. `ActualConfig` has
      `max_deletes_per_account: number`, `work_dir: string` and `step_timeout_ms: number`, required and
      readonly, and `encryption_password_ref?: SecretRef`, readonly. In a loaded config,
      `accounts[0].actual` is frozen.
- [ ] AS12 Property tests (fast-check) check every T060 invariant (`src/config/SPEC.md` § Invariants, T060).
      The generators cover 1–4 accounts (on `bank-a` and `bank-b`), each mapped or not, with ids drawn from
      a small set so that repeats occur, valid and invalid `start_date` values, and `work_dir` strings built
      from `/`, `.`, `..`, `*`, letters, non-ASCII letters, whitespace and control characters.

## Progress / hand-off (written by /end-session)
- **Phase and state:** tests done; waiting at the tests gate for the owner's approval.
- **Done:** tests for AS1–AS12, interface stubs and fixture changes (two commits "T060: hand-off tests";
  the second reverts `config/example.json` to `main`).
  - `src/config/config.actual-sync.test.ts`: AS1 (example carries the four fields and a mapping on some
    but not all accounts, and loads), AS2–AS10.
  - `src/config/config.actual-sync-types.test.ts`: AS11 (type-level checks, export, `Object.isFrozen`).
  - `src/config/config.actual-sync.properties.test.ts`: AS12, the six T060 invariants (fast-check, fixed
    seed from `tests/helpers/money.ts`).
  - `src/config/config.server-url-keys.properties.test.ts`: AS1, the four new names added to
    `ACTUAL_FIELDS`; no other approved test changed.
  - `fixtures/config/valid.json` (AS1 values and `A`).
  - `config/example.json` is not changed in this phase: it is outside the test-writer's paths (the runner
    rejected the first attempt). The implementer adds the four `actual` fields and mappings on some but not
    all accounts, with synthetic values; the two AS1 example tests fail until then.
  - Stubs: `src/config/types.ts` adds `AccountActualConfig`, `AccountConfig.actual?` and the four
    `ActualConfig` fields; `src/config/index.ts` exports `AccountActualConfig`. As in T038, the three
    fields the SPEC makes required are optional in the stub so the existing loader still type-checks;
    the implementer makes them required (AS11 fails until then).
  - Proof: 116 tests in 4 files pass with the throwaway implementation. Shown to fail: 83 on the stubs, 27 on 24 deliberate faults, 2 by the type check only. Not checked (names that existed before): 4.
- **Next step:** after `pnpm task approve T060 tests`, the plan phase. Until then the approved config tests
  that load the fixture fail on the stubs, because the schema does not know the new keys yet; the
  implementation makes them pass (AS1).
- **Failing checks:** `pnpm test -- src/config`: the new tests and the fixture-based approved tests fail on
  the stubs (expected before implementation). `pnpm typecheck`, `pnpm fixtures:check` and lint pass.
  The real-library actual-sync tests (B10, B11, B14) failed only in a scratch copy of the tree; in the
  working tree B10 passes and they do not read config.
- **Files changed:** `src/config/config.actual-sync.test.ts`, `src/config/config.actual-sync-types.test.ts`,
  `src/config/config.actual-sync.properties.test.ts`, `src/config/config.server-url-keys.properties.test.ts`,
  `src/config/types.ts`, `src/config/index.ts`, `fixtures/config/valid.json`,
  `docs/tasks/T060-actual-sync-config-fields.md`, `docs/STATUS.md`.

## Decisions and assumptions (with labels)
- Module is `config`, as for earlier option tasks (T011, T014, T033, T038); the field list comes from
  `src/actual-sync/SPEC.md` § Config options [V] (repository source, 2026-12-21).
- Risk is security: the fields hold a local path for an unencrypted budget copy and a secret reference [L].
- The spec anchor `#actual-sync-options` is new; the spec phase may rename it and update this field [U].
- `actual.server_url`, `actual.budget_ref` and `actual.api_key_ref` exist and stay unchanged [V] (same SPEC
  section).
- No new dependency is needed [L].
- Interview round 1 (2026-12-21), all defaults taken [U: decision]:
  - `max_deletes_per_account`, `work_dir` and `step_timeout_ms` are required, with no defaults; no upper
    bound on `max_deletes_per_account`; no rule between `encryption_password_ref` and other `*_ref` fields;
    `start_date` is not compared with today.
  - `work_dir` at load: the `store.tables_dir` rule plus no `*` and no whitespace or control character
    (as defined for `actual.server_url`); one issue at `actual.work_dir`. File-system checks stay at run time.
  - `account_id`: any non-empty string.
  - A repeated `account_id` (exact compare of valid ids) is `invalid-schema` at each repeat's
    `accounts[i].actual.account_id`; the first use is not reported.
- The anchor stays `#actual-sync-options`; the section is `src/config/SPEC.md` § Actual sync options [V].
- 12 acceptance criteria (AS1–AS12), so the task is not split [U: decision].
- The tests phase may add the four new field names to `ACTUAL_FIELDS` in the approved T020 property test,
  because otherwise its generator could pick a now-known key as "unknown" (AS1) [L].
- The type check that `AccountConfig` is assignable to `PushAccountConfig` already exists in
  `src/actual-sync/push.types.test.ts`; AS1 requires it to keep passing [V] (repository source, 2026-12-21).
- `step_timeout_ms` upper bound 2147483647 repeats `src/actual-sync/SPEC.md` § Library process [L]; it is a
  runtime limit, not a fact, so no placeholder fact is added [U: decision].
- No new fact is needed; `data/facts.json` is unchanged [L].
- Tests phase (2026-12-21) [U: decision]: AS3, AS5, AS6 and AS9 rejections check for an issue at the
  stated path (other issues allowed); AS4 and AS8 check for exactly the stated issues. The AS10 leak check
  also rejects substrings of the distinct values (for example `987654`). The AS12 property tests state
  invariants 1 and 2 as "ok exactly when" the SPEC rules hold, because the SPEC allows every other value.
  For 1–4 generated accounts both loans detect payments from `acc-001`, so the rest of the config stays
  valid.
