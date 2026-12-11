---
id: T011
title: Config schema for Enable Banking adapter options
module: config
type: feature
risk: normal
spec: src/config/SPEC.md#config-options
allow_deps: false
paths: []
created: 2026-12-11
---
## Goal

Add the instance-config fields that `src/adapters/enable-banking/SPEC.md` (§Config options, T005)
needs, to the `src/config` SPEC, schema, types and `config/example.json` (synthetic values):

- `banks[].aspsp` (`name`, `country`), required when `adapter` is `enable-banking` and forbidden otherwise;
- `profiles.<id>.balance_type` (optional non-empty string; the adapter requires it on its route);
- top-level `adapters.enable_banking`: `redirect_url`, `max_retries`, `retry_backoff_ms`, `max_pages`,
  `request_timeout_ms`.

Depends on the T005 spec gate.

## Acceptance criteria (copied from the approved SPEC section)

From `src/config/SPEC.md` §Acceptance criteria → "Enable Banking options (T011)"
(`#enable-banking-options`; draft, awaiting spec gate):

The tests phase updates the shared fixture `fixtures/config/valid.json`. Its `enable-banking` bank
gets `aspsp`, that bank's profile gets `balance_type`, and the fixture gets `adapters.enable_banking`,
all with synthetic values. The existing T002 and T010 tests then pass unchanged. "EB bank" below means
a bank with `adapter: "enable-banking"`.

- [ ] E1 `config/example.json` and `fixtures/config/valid.json` load with `ok: true`. Each carries
      `adapters.enable_banking` with all five fields, an EB bank with `aspsp`, and `balance_type` on
      that bank's profile. The returned config holds these values unchanged.
- [ ] E2 With an EB bank present: a config without `adapters`, and a config with `adapters: {}`, each
      return `invalid-schema` at `adapters.enable_banking`. With no EB bank (the EB bank removed along
      with its accounts), the config loads in three forms: without `adapters` (the returned config
      has `adapters` equal to `{}`), with `adapters: {}`, and with a full `adapters.enable_banking`
      (returned unchanged).
- [ ] E3 Removing any one of `redirect_url`, `max_retries`, `retry_backoff_ms`, `max_pages` or
      `request_timeout_ms` returns `invalid-schema` at `adapters.enable_banking.<field>`. An unknown
      key inside `adapters`, inside `adapters.enable_banking` or inside `banks[i].aspsp` returns
      `invalid-schema` at that key's path.
- [ ] E4 `max_retries` and `retry_backoff_ms` accept `0`. `max_pages` and `request_timeout_ms` accept
      `1` and reject `0`. All four reject `-1`, `2.5`, `"5"`, `null` and `2**53`, each at its own path,
      and accept `1000000`.
- [ ] E5 `redirect_url` accepts `"https://app.example/consent/callback"`,
      `"https://app.example/cb?x=1"` and `"http://localhost:8080/cb"`. It rejects
      `"http://app.example/cb"`, `"/consent/callback"`, `""`, `"ftp://app.example/cb"`,
      `"https://app.example/cb#top"`, `"https://user:pw@app.example/cb"`, `"https://user@app.example/cb"`,
      `42` and `null`, each at `adapters.enable_banking.redirect_url`.
- [ ] E6 An EB bank without `aspsp`, and an `sb1` bank with `aspsp`, each return `invalid-schema` at
      `banks[i].aspsp`. `aspsp.name` as `""`, `null` or a number is rejected at `banks[i].aspsp.name`.
      `aspsp.country` as `"no"`, `"NOR"`, `"N"`, `""` or `47` is rejected at `banks[i].aspsp.country`.
      `"NO"`, `"SE"` and `"ZZ"` are accepted (format only).
- [ ] E7 An EB bank with `profile: null` returns `invalid-schema` at `banks[i].profile`. An `sb1` bank
      with `profile: null` still loads. An EB bank naming a missing profile still returns
      `invalid-reference` at `banks[i].profile`.
- [ ] E8 A profile named by an EB bank without `balance_type` returns `invalid-schema` at
      `profiles.<id>.balance_type`, exactly once when two EB banks name it. A profile named only by
      `sb1` banks, or by no bank, loads with or without `balance_type`. Without it the returned
      profile has no `balance_type` key. `"ITAV"` is accepted and returned unchanged. `""`, `null`, a
      number and a list are rejected at `profiles.<id>.balance_type`.
- [ ] E9 The new problems are reported together. A config whose EB bank has no `aspsp`, with
      `adapters.enable_banking.max_pages: 0` and with `balance_type: ""` in a profile, returns at least
      those three issues, each at its path.
- [ ] E10 No issue `message` contains a value from the new fields. This is checked with distinctive
      synthetic values that fail validation, for example `redirect_url:
      "http://zz-distinct-host-zz.example/cb"`, `aspsp.country: "zzq"`, an `sb1` bank with
      `aspsp.name: "ZZ-DISTINCT-BANK-ZZ"`, and `max_retries: 987654.5`.
- [ ] E11 The returned `adapters` object, `adapters.enable_banking` and each `aspsp` object are frozen.
- [ ] E12 `AspspConfig`, `AdaptersConfig` and `EnableBankingConfig` are exported from
      `src/config/index.ts`. `InstanceConfig.adapters`, `BankConfig.aspsp` and `BankProfile.balance_type`
      have the types in §Public API (type-level test).

## Progress / hand-off (written by /end-session)

- **Phase and state:** tests written (tests phase); they await the tests gate. Implementation has not
  started (`git diff main...HEAD -- src` lists only `.md`, `index.ts`, `types.ts` and tests).
- **Done:** wrote the T011 tests, interface types and fixture update below. Commit "T011: hand-off tests".
- **Test files** (all fail at run time because `src/config` does not implement T011 yet):
  - `src/config/config.enable-banking.test.ts`: E1–E11, plus the SPEC § Synthetic examples rows for
    T011 and the Enable Banking example. Fails because the schema rejects `adapters`, `aspsp` and
    `balance_type` as unknown keys, so valid configs are refused ("expected the config to be accepted"),
    and `config/example.json` has no `adapters.enable_banking` yet. Each rejection test first checks that
    the unedited fixture loads, so none passes by refusing the new fields wholesale.
  - `src/config/config.enable-banking.properties.test.ts`: the four T011 property invariants (aspsp iff
    EB bank, EB profile non-null with `balance_type`, `adapters` always present with integers in
    range, removal of `adapters.enable_banking` valid iff no EB bank, sb1→EB switch fails at `aspsp`),
    plus "returned unchanged". Fixed seed via `tests/helpers/money.ts`. Fails because no generated
    valid config is accepted.
  - `src/config/config.enable-banking-types.test.ts`: E12 type-level checks with the compiler API.
    "InstanceConfig.adapters is a required AdaptersConfig" fails (not in the type yet); the checks on
    the stub types `AspspConfig`, `AdaptersConfig`, `EnableBankingConfig`, `BankConfig.aspsp` and
    `BankProfile.balance_type` pass, as type-level tests on stubs do (same as T010's M12).
- **Fixture:** `fixtures/config/valid.json` now has `banks[1].aspsp`, `profiles.profile-b.balance_type:
  "ITAV"` and `adapters.enable_banking` (synthetic), as the SPEC asks. Until the implementation lands,
  the T002, T009/T003 and T010 config tests and `src/tax/withholding.card.test.ts` fail too, because
  the current schema refuses the fixture's new keys; they should pass after implementation, except
  the test named in the SPEC-QUESTION below.
- **Stubs:** `src/config/types.ts` and `index.ts` export `AspspConfig`, `AdaptersConfig`,
  `EnableBankingConfig`; `BankConfig.aspsp?` and `BankProfile.balance_type?` added. No function stubs
  (T011 adds no functions).
- **For the implementer:** add `readonly adapters: AdaptersConfig` to `InstanceConfig` (left out of the
  stub because `load.ts` builds an `InstanceConfig` literal and the type check would break; the tests
  read it through a cast, as T010 did with `ingest`), and update `config/example.json` (E1; this role
  may not write it).
- SPEC-QUESTION: the approved T002 test `src/config/config.schema.test.ts` "AC12 … profile: null needs
  no entry in profiles" sets `banks[1].profile: null` and `profiles: {}` and expects `ok: true`. In the
  shared fixture `banks[1]` is the EB bank (E1 requires one), and E7 rejects an EB bank with
  `profile: null`; with `profiles: {}` the bank cannot name a profile either. No fixture change makes
  both hold, so the SPEC's "existing T002 and T010 tests then pass unchanged" is not true for this one
  test. Which should change: that T002 test (for example to null the sb1 bank `banks[0]`), with the
  owner's approval, or the SPEC? The T011 tests follow the SPEC (E7).
  - Owner decision (2026-12-11): the T002 AC12 test setup changes (banks[1] becomes sb1); SPEC line
    updated.
- SPEC-QUESTION: E6 does not say where a missing `aspsp.name` or `aspsp.country`, or a non-object
  `aspsp`, is reported. The tests accept any `invalid-schema` issue at or below `banks[i].aspsp`.
  - Owner decision (2026-12-11): missing aspsp fields are reported at their own path (E6 updated).
- **Re-run of the tests phase (2026-12-11, restart 1):** the files above were already committed and
  nothing was changed. Checked again: `pnpm typecheck` and `pnpm fixtures:check` pass. 121 of the 129
  T011 tests fail for the expected reasons: "expected the config to be accepted", "no generated config
  was accepted", `example.json` has no `adapters.enable_banking`, and E12's `InstanceConfig.adapters`
  check. The 8 that pass are the E12 type-level checks on the stub types, as noted above.
- **Re-run of the tests phase (2026-12-11, restart 2):** nothing changed. Checked again with the same
  result: `pnpm typecheck` and `pnpm fixtures:check` pass, and 121 of 129 T011 tests fail for the
  reasons above. No failure comes from a syntax, import or fixture error.
- **Re-run of the tests phase (2026-12-11, restart 3):** nothing changed in the tests. Same result:
  `pnpm typecheck` and `pnpm fixtures:check` pass; 121 of 129 T011 tests fail for the reasons above.
  Likely cause of the repeated restarts [L]: an untracked `.vitest/json/output.json` (a vitest JSON
  report written during the first tests session) leaves the working tree dirty, and the runner's
  postcondition rejects a dirty tree. The test-writer guard does not allow deleting it. **Owner:**
  remove `.vitest/` (or add it to `.gitignore`), then `pnpm task unblock T011 tests` or approve.
- **Re-run of the tests phase (2026-12-11, restart 4):** nothing changed in the tests. `.vitest/` is
  gone now and the tree was clean at session start. Same result: `pnpm typecheck` and
  `pnpm fixtures:check` pass, and 121 of 129 T011 tests fail for the reasons above.
- **Next step:** the owner reviews (the untracked `.vitest/` is already removed) and runs
  `pnpm task approve T011 tests` (and decides the
  SPEC-QUESTION on the T002 test); then the plan phase.
- **Failing checks:** the new tests and the fixture-based config tests listed above (expected before
  implementation). `pnpm typecheck`, lint, format and `pnpm fixtures:check` pass.
- **Files changed:** `fixtures/config/valid.json`, `src/config/types.ts`, `src/config/index.ts`,
  `src/config/config.enable-banking.test.ts`, `src/config/config.enable-banking.properties.test.ts`,
  `src/config/config.enable-banking-types.test.ts`, this file, `docs/STATUS.md`.

## Decisions and assumptions (with labels)

- Field names, types and synthetic examples as in `src/adapters/enable-banking/SPEC.md` §Config options.
- The spec was written while T005 still awaited its spec gate. If T005's field names change at that
  gate, this SPEC section follows them [L].
- Decisions from the spec interview on 2026-12-11. All are the app's requirements, not facts:
  - `adapters.enable_banking` is required when at least one bank uses `enable-banking`, and optional
    otherwise. The top-level `adapters` object is optional. The returned config always has
    `adapters`, `{}` when the input has none.
  - The four integers have lower bounds only, with no upper bound, the same choice as T010.
  - `redirect_url` follows the `actual.server_url` rule (https, or http only for `localhost`), with
    no fragment and no user info. A query string is allowed.
  - Config rejects `profile: null` on an `enable-banking` bank at load. `checkBank` keeps its own
    check.
  - `profiles.<id>.balance_type` is required at load on a profile that an `enable-banking` bank names,
    and optional otherwise. This replaces the goal's "optional; the adapter requires it". The adapter
    SPEC's Default column ("absent; required by `checkBank`") is still accurate for the adapter itself.
  - `aspsp.country` is checked for format only (`^[A-Z]{2}$`). `balance_type` is any non-empty
    string.
  - `BankConfig.aspsp` is an optional field, present exactly when `adapter` is `enable-banking`, the
    same pattern as T010's `stable_id_field`. It is not a discriminated union.
- Finding: the shared test fixture `fixtures/config/valid.json` has an `enable-banking` bank, so the
  new rules make it invalid. The tests phase updates the fixture, which is test data and not an
  approved test, so the existing T002 and T010 tests keep passing unchanged [L].
- No new public facts are needed. The open questions point to the existing [?] facts
  `enable_banking.api.auth_flow` and `enable_banking.api.balances`.
- Tests phase (2026-12-11): the T011 property generators live in the new T011 properties file, not in
  the approved T002 generator file, so no approved test file is edited. The shared fixture now covers
  the new fields for the T002 generators [L].
- Tests phase: removing the EB bank "along with its accounts" also moves `loans[1].detection.from_account`
  from acc-002 to acc-001 in the tests, because the fixture's second loan points at that account [L].
