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

- **Phase and state:** plan phase done. `docs/tasks/T011-plan.md` is written and awaits the plan gate.
  Tests were approved earlier (files: `src/config/config.enable-banking.test.ts`,
  `config.enable-banking.properties.test.ts`, `config.enable-banking-types.test.ts`; fixture
  `fixtures/config/valid.json` updated). Implementation has not started.
- **Done:** wrote the plan (6 steps: zod shapes for `aspsp`, `balance_type`, `adapters.enable_banking`
  and the redirect-URL check; cross-field rules in `rules.ts`; loader default `adapters: {}`;
  `InstanceConfig.adapters` in `types.ts`; synthetic fields in `config/example.json`; full check).
  Commit "T011: hand-off plan".
- **Next step:** the owner reviews the plan and runs `pnpm task approve T011 plan`; then the implement
  phase follows `docs/tasks/T011-plan.md`.
- **Failing checks:** the T011 tests, the fixture-based T002/T009/T010 config tests and
  `src/tax/withholding.card.test.ts` fail until implementation (the current schema refuses the
  fixture's new keys). Expected. `pnpm typecheck`, lint and `pnpm fixtures:check` passed at the tests phase.
- **Files changed (this session):** `docs/tasks/T011-plan.md`, this file, `docs/STATUS.md`.
- Closed SPEC-QUESTIONs (owner decisions 2026-12-11): the T002 AC12 test setup makes `banks[1]` an
  `sb1` bank (SPEC updated); missing `aspsp.name`/`aspsp.country` are reported at their own path (E6
  updated). No open TEST-DISPUTE, SPEC-QUESTION or SCOPE lines.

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
- Plan phase (2026-12-11): `redirect_url` rejects any `#` in the raw string, because
  `new URL("https://app.example/cb#").hash` is `""` [V] (checked in the local Node runtime,
  2026-12-11). The loader builds `adapters` as `d.adapters ?? {}` rather than a zod default, so no
  default object is shared between parses [L].
- Tests phase: removing the EB bank "along with its accounts" also moves `loans[1].detection.from_account`
  from acc-002 to acc-001 in the tests, because the fixture's second loan points at that account [L].
