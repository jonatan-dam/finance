---
id: T154
title: "Config: settings of the SB1 route"
module: config
type: feature
risk: security
spec: src/config/SPEC.md#sb1-route-options
allow_deps: false
depends_on: [T133, T135]
paths: []
created: 2026-12-29
source: roadmap G10
---
## Goal
The instance config can hold the settings of the SB1 route: the optional section `adapters.sb1` with its five fields, and the optional field `banks[].bank_key`. `src/adapters/sb1/SPEC.md` § Config options
(T133) names each field, its type, limits and default, and lists the places in `src/config` that change with them. The spec phase brings them into `src/config/SPEC.md` as a new section § SB1 route options,
because that SPEC rejects unknown keys today. Then the schema and the types follow. The stored access of the consent command (T155) needs the type `Sb1Config`, and later the login and the import do too.

In scope:
- `adapters.sb1`: `redirect_url` by the rule of `adapters.enable_banking.redirect_url`, and `max_retries`, `retry_backoff_ms`, `max_pages` and `request_timeout_ms` with the limits of that table. All five are
  required when the section is there.
- `banks[].bank_key`: its form, and the refusal for a bank with another adapter than `sb1`.
- The type of the section, exported from `src/config/index.ts` as `Sb1Config`, the name that `src/consent-command/SPEC.md` § Functions for a run uses; `AdaptersConfig` and `BankConfig` with the new optional fields.
- The one approved test that becomes wrong (E12, on the only field of `AdaptersConfig`), and the case of E3 that moves, as the table "What that config task changes" there says. The section names both, and any other
  approved test that the spec phase finds.
- No message and no line of `formatConfigIssues` holds a value from the file.

Not in this task:
- Code that reads the new fields, and any change outside `src/config`, its tests and helpers, and `config/example.json`.
- A refusal of a config whose `sb1` bank has no `adapters.sb1` or no `bank_key`. The config stays valid, and the command that needs them refuses the bank (`src/adapters/sb1/SPEC.md` § Config options).
- The parameters that a redirect address may not have for a login (`state`, `code`, `error`): `give` checks them (`src/consent-command/SPEC.md` § The commands for an SB1 bank).
- The rules for Enable Banking banks, the default profile of this route, and a balance check on it.

## Acceptance criteria (copied from the approved SPEC section)
Every case starts from `fixtures/config/valid.json`, which stays unchanged: `banks[0]` has the adapter `sb1`, `banks[1]` has the adapter
`enable-banking`, no bank has `bank_key`, and `adapters` has only `enable_banking`. `S` is `{"redirect_url":
"https://app.example/consent/callback", "max_retries": 2, "retry_backoff_ms": 1000, "max_pages": 50, "request_timeout_ms": 10000}`. A case
about a field of `adapters.sb1` adds `S` with that field changed. "Rejected at" a path means `ok: false` with exactly one issue,
`invalid-schema`, at that path.

- [ ] SO1 Approved tests: two files change, and nothing else in them. In `config.enable-banking-types.test.ts`, the test "AdaptersConfig has
      exactly one optional readonly field, enable_banking: EnableBankingConfig" (E12) asks instead for exactly two optional readonly
      fields, `enable_banking: EnableBankingConfig` and `sb1: Sb1Config`; its name says so, and the import in its prelude gets `Sb1Config`.
      In `config.enable-banking.test.ts`, the entry `["adapters", "sb1"]` leaves the list of unknown keys of E3, and SO5 has the case
      instead. No other approved test, helper or fixture changes. If another approved test fails, the phase stops and reports it.
- [ ] SO2 Example: `config/example.json` has `adapters.sb1` equal to `S`, and `bank_key` `"bank-x"` on its bank with the adapter `sb1`.
      It loads with `ok: true`, and the returned values are the same.
- [ ] SO3 Absent: the fixture loads, the returned `adapters` has no `sb1` key, and no returned bank has a `bank_key` key (`in` is false).
      It also loads with only `S`, with only `bank_key` `"bank-x"` on `banks[0]`, and with both. Each is returned as given, and the rest
      of the returned config is the same as without them.
- [ ] SO4 Routes: with `S` where `max_retries`, `retry_backoff_ms`, `max_pages` and `request_timeout_ms` are `3`, `1500`, `40` and `20000`
      and `redirect_url` is `"https://app.example/other"`, the returned `adapters` has both sections, each with its own values. `S` loads
      when `banks[0]` is changed to a valid `enable-banking` bank, so that no bank has the adapter `sb1`; with `max_pages` `0` in `S`,
      that config is rejected at `adapters.sb1.max_pages`. When `banks[1]` is changed to an `sb1` bank without `aspsp`, `adapters`
      `{"sb1": S}` loads and is returned without an `enable_banking` key. With the fixture's own banks, `{"sb1": S}` is rejected at
      `adapters.enable_banking`.
- [ ] SO5 Keys: `S` without any one of its five fields is rejected at `adapters.sb1.<field>`, and `{}` gives exactly five issues, one at each
      field. An extra key `extra` or `_comment` in `S` is rejected at that key's path. `S` with `max_retry` in place of `max_retries` gives
      exactly two issues, at `adapters.sb1.max_retry` and `adapters.sb1.max_retries`. `adapters.sb1` as `1`, `"x"`, `true`, `null` or `[]`
      is rejected at `adapters.sb1`. `S` under the key `adapters.sb2` is rejected there, and `bank_keys` `"bank-x"` on `banks[0]` at
      `banks[0].bank_keys`.
- [ ] SO6 Integers: `max_retries` accepts `0`, `1` and `10` and rejects `11`; `retry_backoff_ms` accepts `0`, `1` and `60000` and rejects
      `60001`; `max_pages` accepts `1`, `2` and `1000` and rejects `0` and `1001`; `request_timeout_ms` accepts `1`, `2` and `600000` and
      rejects `0` and `600001`. Accepted values are returned unchanged. All four reject `-1`, `2.5`, `9007199254740992`, `"5"`, `""`,
      `null`, `true`, `[5]` and `{}`. Each is rejected at its own path.
- [ ] SO7 Redirect URL accepted, and returned exactly as written: `"https://app.example"`, `"https://app.example:8443/cb"`,
      `"https://App.Example/cb"`, `"https://app.example/cb?x=1"`, `"https://app.example/cb?"`, `"https://app.example/cb?u=a%40b"`,
      `"http://localhost"`, `"http://localhost:8080/cb"` and `"https://app.example/cb?state=1"`.
- [ ] SO8 Redirect URL rejected at `adapters.sb1.redirect_url`: `"http://app.example/cb"`, `"http://127.0.0.1:8080/cb"`,
      `"/consent/callback"`, `""`, `"ftp://app.example/cb"`, `"HTTPS://app.example/cb"`, `"https:app.example/cb"`,
      `" https://app.example/cb"`, `"https://app.example/cb\n"` (a line break), `"https://app.example/cb#top"`,
      `"https://user:pw@app.example/cb"`, `"https://app.example/cb?u=a@b"`, `"https://app.example\\cb"` (one backslash),
      `"https://app.example:0/cb"`, `"https://app.example:0443/cb"`, `"https://app.example:65536/cb"`, `"https://%61pp.example/cb"`,
      `"https://nøkkel.example/cb"`, `42`, `null`, `true`, `[]` and `{}`. The message of each is the same text as for that value in
      `adapters.enable_banking.redirect_url`.
- [ ] SO9 `bank_key` on `banks[0]` accepts `"bank-x"`, `"A"`, `"0"`, `"."`, `"a.b_C-9"` and 64 times `"a"`, each returned unchanged. It
      rejects `""`, 65 times `"a"`, `"bank x"`, `" bank-x"`, `"bank-x\n"` (a line break), `"bank/x"`, `"bank&x=1"`, `"bank%2Dx"`,
      `"bånk"`, `1`, `null`, `true`, `[]` and `{}` at `banks[0].bank_key`. With `banks[1]` changed to an `sb1` bank without `aspsp`,
      `"bank-x"` on both banks loads.
- [ ] SO10 Another adapter: `bank_key` `"bank-x"` on `banks[1]` is rejected at `banks[1].bank_key`, with and without `S`. `"bank x"` there
      gives exactly two issues, both `invalid-schema` at `banks[1].bank_key`. With `bank_key` `"bank-x"` and `adapter` `"other"` on
      `banks[0]`, the config is rejected at `banks[0].adapter`.
- [ ] SO11 Together and without values: a config with `version` `2`, with `redirect_url` `"https://zz-distinct-user-zz@app.example/cb"` and
      `max_pages` `987654.5` in `S`, with `bank_key` `"zz distinct key zz"` on `banks[0]` and `"zz-distinct-other-zz"` on `banks[1]`,
      gives exactly five issues: at `version`, `adapters.sb1.redirect_url`, `adapters.sb1.max_pages`, `banks[0].bank_key` and
      `banks[1].bank_key`. No issue `message` and no `formatConfigIssues` line contains `zz-distinct-user-zz`, `987654.5`,
      `zz distinct key zz` or `zz-distinct-other-zz`.
- [ ] SO12 Types, freezing and properties. Type-level test: `Sb1Config` is exported from `src/config/index.ts` and has exactly the five
      required readonly fields, `redirect_url: string` and four of type `number`; `Pick<BankConfig, "bank_key">` is exactly
      `{ readonly bank_key?: string }`. In a loaded config with `S`, the returned `adapters.sb1` is frozen. Property tests (fast-check)
      check every T154 invariant (`src/config/SPEC.md` § Invariants, T154); the generators cover `adapters.sb1` and `bank_key` absent,
      valid and invalid, both adapters, and integers inside, at and outside all limits.

## Progress / hand-off (written by /end-session)
- **Phase and state:** implement phase done; all 4 steps of the plan are built, without a deviation.
- **Done:** commits `T154: validate adapters.sb1 and the form of bank_key`, `T154: refuse bank_key on a bank with another adapter` and
  `T154: show the SB1 route settings in the example config`. Before them, the plan (commit `T154: hand-off plan`), and the tests and the types
  (commit `T154: hand-off tests`):
  - `src/config/config.sb1-route.test.ts`: SO2 to SO11.
  - `src/config/config.sb1-route-types.test.ts`: SO12, types and freezing.
  - `src/config/config.sb1-route.properties.test.ts`: SO12, at least one property test for each of the seven T154 invariants.
  - `src/config/config.enable-banking-types.test.ts`: SO1, the E12 test on `AdaptersConfig` asks for two fields, and its prelude imports `Sb1Config`.
  - `src/config/config.enable-banking.test.ts`: SO1, the entry `["adapters", "sb1"]` left the list of E3. SO1 has no test of its own; `git diff` shows it.
  - `src/config/types.ts` and `src/config/index.ts`: `Sb1Config`, `AdaptersConfig.sb1` and `BankConfig.bank_key`, as in the SPEC.
- Proof: 273 tests in 5 files pass with the throwaway implementation. Shown to fail: 148 on the stubs, 11 on 19 deliberate faults, 0 by the type check only.
  Not checked (names that existed before): 114. Slow (over 1 s): none.
- **Next step:** the reviews and the merge gate.
- **Failing checks:** `pnpm check` stops at `pnpm test` in the AI sandbox: 9 of 15961 tests fail, all of them B11 and B14 of `src/actual-sync`, which fail in the
  sandbox only (`docs/STATUS.md`) and which this task does not touch. Types, lint and format passed in that run. The later parts were run one by one and pass: tools
  tests, golden, fixtures, secrets and public check. All tests of `src/config` pass. `git diff` shows that this phase changed no test, helper, fixture or SPEC (SO1).
  A later run of `pnpm format:check` alone failed on an empty `.mcp.json` that the sandbox puts in the directory and that is not in the repository;
  Biome passes on the source, config, tests, scripts, data and fixtures directories.
- **Files changed:** in the implement phase `src/config/schema.ts`, `src/config/rules.ts`, `config/example.json`, this file and `docs/STATUS.md`; in the plan phase
  `docs/tasks/T154-plan.md`; in the tests phase the seven files in `src/config` above.

## Decisions and assumptions (with labels)
- Names, types, limits and defaults come from T133 and are not chosen again here. [V] (read in `src/adapters/sb1/SPEC.md` § Config options)
- The limits are technical and belong to the app, not to the bank, so no fact is needed. [V] (stated there)
- Both new parts are optional, so an existing config, `fixtures/config/valid.json` and `config/example.json` stay valid as they are. [V] (stated there)
- Recommended: `config/example.json` shows `adapters.sb1` and a `bank_key` on its `sb1` bank with the synthetic values of that table, and `fixtures/config/valid.json` stays unchanged, so that it shows an existing
  config. If an approved test does not allow the change of the example, it stays as it is. [U]
- The risk is security: the section holds the address to which the bank sends the user back with the code of a login. No secret is in the config; `credentials_ref` stays a reference. [U]
- No checked fact about the API is needed: whether `bank_key` is used at a login is decided by a fact that the consent command reads. [V] (read in `src/consent-command/SPEC.md` § Options of the login)
- Approved tests, checked by searching them and not by running them with the new fields: only the two that T133 names change, and none stands in the way of the
  new values in `config/example.json`. E1 compares the whole `adapters` of the example with what is returned, so it also holds with `sb1`. [L]
- `redirect_url` follows the whole rule of the other route, with the same messages, so one rule in the code can serve both. SO8 and a property test compare the two. [U]
- `Sb1Config` is a type of its own, although its fields have the same names and types as those of `EnableBankingConfig`: the limits differ, and the routes can change apart. [U]
- A `bank_key` with a wrong form on an `enable-banking` bank gives two issues at the same path, because it breaks two rules and config reports all problems together. [U]
- Two `sb1` banks may have the same `bank_key`, for example two logins at one bank, as two banks may have the same `aspsp`. [U]
- `adapters.sb1` is checked also when no bank uses the route, as `adapters.enable_banking` is (R9, N10). [U]
- `-0` for an integer is not specified: it equals 0, and the property test leaves it out. [U]
- In the tests phase the new fields may exist in the types only, so that `pnpm typecheck` passes; `config/example.json` changes in the implement phase, because the schema refuses the new
  keys until then. T142 did the same. [U]
- The rejection tests first check that valid new fields load, because today's schema rejects the unknown keys at the same paths. [U]
- The proof ran the type check and all other tests with the new fields and the new example: no other approved test fails because of them, so the two files that SO1 names are enough. [L]
- The property test on adding a `bank_key` to an `enable-banking` bank also checks the number of issues of § Validation rules (T154): one for a well-formed key, two for any other
  value, also one that is not a string. [U]
- 12 criteria, so the task is not split. No new fact or ADR is needed. [U]
- Plan: both routes use one shared `redirect_url` schema in `schema.ts`; the refusal of `bank_key` on an `enable-banking` bank is in `rules.ts`, with a message of its own, because
  issues with the same path and message are merged. [U]
- Left as they are, because this task changes nothing outside `src/config`: the lines in `src/adapters/sb1/SPEC.md` and `src/consent-command/SPEC.md` that say a config task still has to add
  the fields. A later task in those modules can bring them up to date. [U]
