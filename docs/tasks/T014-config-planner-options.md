---
id: T014
title: Config schema for planner options
module: config
type: feature
risk: normal
spec: src/config/SPEC.md#config-options
allow_deps: false
paths: []
created: 2026-12-11
---
## Goal

Add the instance-config fields that `src/planner/SPEC.md` (§Config options, T006) needs to the
`src/config` SPEC, schema, types and `config/example.json` (synthetic values):

- top-level `planner`: `savings` (`kind` `"amount"` or `"percent"`, with `monthly_ore` exactly when
  the kind is `amount` and `percent` exactly when it is `percent`) and `past_spending_months`
  (integer ≥ 1, default 6).
- top-level optional `planner_web` (widened by T007; `src/planner-web/SPEC.md` § Config options):
  `port` (integer 1024–65535, default 8790), `allowed_hosts` (list of lower-case `host` or
  `host:port` strings, no scheme or path, default `[]`), `session_idle_minutes` (integer 1–1440,
  default 30), `cookie_secure` (boolean, default false) and `baseline_path_ref` (`secret:<name>`,
  required).

The planner itself takes `PlannerOptions` as an argument; mapping the config to it belongs to the
caller (`planner-web`, T007). Starts after the T006 spec gate.

## Acceptance criteria (copied from the approved SPEC section)

Draft, awaiting spec gate. Source: `src/config/SPEC.md` § Acceptance criteria › Planner options
(T014).

The tests phase adds a `planner` section and a `planner_web` section, with synthetic values, to the
shared fixture `fixtures/config/valid.json`. The existing T002, T010 and T011 tests then pass
unchanged. "Page config" below means a config with `planner_web` present. IPv4 values use the
documentation range `192.0.2.0/24` only.

- [ ] PL1 `config/example.json` and `fixtures/config/valid.json` load with `ok: true`. Each carries
      `planner` with `savings` and `past_spending_months`, and `planner_web` with all five fields.
      The returned config holds these values unchanged; `planner.savings.percent` (when the kind is
      `percent`) equals `parsePercent` of the file's string by `rateEquals`.
- [ ] PL2 A config with neither `planner` nor `planner_web` loads, and the returned config has no
      `planner` key and no `planner_web` key. A config with `planner` and no `planner_web` loads. A
      page config without `planner` returns `invalid-schema` at `planner`.
- [ ] PL3 `savings: {"kind": "amount", "monthly_ore": 400000}` loads and is returned unchanged.
      `savings: {"kind": "percent", "percent": "10"}` loads. `amount` without `monthly_ore`, and
      `percent` with `monthly_ore`, each return `invalid-schema` at `planner.savings.monthly_ore`.
      `percent` without `percent`, and `amount` with `percent`, each return `invalid-schema` at
      `planner.savings.percent`. A missing `kind`, `"fixed"`, `null` and `1` are rejected at
      `planner.savings.kind`. `planner` without `savings` is rejected at `planner.savings`; `savings`
      that is not an object at `planner.savings`.
- [ ] PL4 `planner.savings.monthly_ore` accepts `0` and `1000000000`. It rejects `-1`, `2.5`, `"5"`,
      `null` and `2**53`, each at `planner.savings.monthly_ore`.
- [ ] PL5 `planner.savings.percent` accepts `"0"`, `"10"`, `"12.5"` and `"100"`. It rejects
      `"100.01"`, `"150"`, `"-1"`, `""`, `"abc"`, `10` (a number) and `null`, each at
      `planner.savings.percent`.
- [ ] PL6 Without `past_spending_months` the returned `planner.past_spending_months` is `6`. It
      accepts `1` and `100000`, and rejects `0`, `-1`, `2.5`, `"6"`, `null` and `2**53`, each at
      `planner.past_spending_months`.
- [ ] PL7 A `planner_web` with only `baseline_path_ref` loads, and the returned `planner_web` has
      `port` 8790, `allowed_hosts` `[]`, `session_idle_minutes` 30 and `cookie_secure` false. Without
      `baseline_path_ref` it returns `invalid-schema` at `planner_web.baseline_path_ref`;
      `"abc123token"`, `"secret:"`, `"secret:Upper"`, `42` and `null` are rejected at the same path.
- [ ] PL8 `port` accepts `1024`, `8790` and `65535`, and rejects `1023`, `0`, `65536`, `-1`, `8790.5`,
      `"8790"` and `null` at `planner_web.port`. `session_idle_minutes` accepts `1` and `1440`, and
      rejects `0`, `1441`, `2.5`, `"30"` and `null` at `planner_web.session_idle_minutes`.
      `cookie_secure` accepts `true` and `false`, and rejects `"true"`, `1` and `null` at
      `planner_web.cookie_secure`.
- [ ] PL9 `allowed_hosts` accepts `[]`, `["planner.example"]`, `["planner.example:8443"]`,
      `["localhost"]`, `["192.0.2.10"]`, `["192.0.2.10:8790"]`, `["a-b.example", "c.example"]` and
      `["planner.example", "planner.example:8790"]`, each returned unchanged. Each of these entries,
      put at index 1 after a valid entry, is rejected at `planner_web.allowed_hosts[1]`: `""`,
      `"Planner.example"`, `"https://planner.example"`, `"planner.example/"`,
      `"planner.example/path"`, `"planner.example?x=1"`, `"planner.example#x"`,
      `"user@planner.example"`, `" planner.example"`, `"planner.example:"`, `"planner.example:0"`,
      `"planner.example:65536"`, `"planner.example:080"`, `"[::1]"`, `"[fd00::1]:8790"`,
      `"-bad.example"`, `"bad-.example"`, `"a..example"`, `"planner.example."`, a label of 64
      characters, a name of 254 characters, `"192.0.2.256"` (a part above 255), `192.0.2.10` with a
      leading zero added to its last part, `"192.0.2"` (three all-digit parts), `42` and `null`.
      `["planner.example", "planner.example"]` is rejected at `planner_web.allowed_hosts[1]`.
      `allowed_hosts: "planner.example"` (not a list) is rejected at `planner_web.allowed_hosts`.
- [ ] PL10 An unknown key inside `planner`, `planner.savings` or `planner_web` returns
      `invalid-schema` at that key's path.
- [ ] PL11 The new problems are reported together. A page config with
      `planner.past_spending_months: 0`, `planner_web.port: 80` and
      `planner_web.allowed_hosts: ["Bad.Example"]` returns at least those three issues, each at its
      path.
- [ ] PL12 No issue `message` contains a value from the new fields. This is checked with distinctive
      synthetic values that fail validation, for example `baseline_path_ref: "zz-distinct-token-zz"`,
      `allowed_hosts: ["ZZ-DISTINCT-HOST-ZZ"]`, `percent: "987.5"` and
      `past_spending_months: 987654.5`.
- [ ] PL13 The returned `planner`, `planner.savings`, `planner_web` and `planner_web.allowed_hosts`
      are frozen.
- [ ] PL14 `PlannerConfig`, `SavingsTargetConfig` and `PlannerWebConfig` are exported from
      `src/config/index.ts`. `InstanceConfig.planner` and `InstanceConfig.planner_web` have the types
      in §Public API (type-level test).

## Progress / hand-off (written by /end-session)

- **Phase and state:** tests written (tests phase); they await the tests gate. Implementation has not
  started (`git diff main...HEAD -- src` lists only `.md`, `index.ts`, `types.ts` and tests).
- **Tests gate rerun (2026-12-12):** the first tests gate is logged as rejected, and its only reason
  is the text `pnpm test approve`. That looks like a mistyped approve command, not feedback on the
  tests [L]. This session re-checked the tests against PL1–PL14 and changed nothing:
  `pnpm typecheck` and `pnpm fixtures:check` pass, and the T014 tests fail for the reasons listed
  below. If the rejection was meant, the owner should give a content reason with
  `pnpm task reject T014 tests "<reason>"`. Otherwise approve with `pnpm task approve T014 tests`.
  A third tests session started right after that one, with no new gate entry. It re-ran
  `pnpm typecheck`, `pnpm fixtures:check` and the tests, found the same results, and changed no
  tests. A fourth tests session (2026-12-12) found no new gate entry, got the same results
  (typecheck and fixtures:check pass; failures are "expected the config to be accepted") and
  changed no tests.
- **Done (spec phase):** `src/config/SPEC.md` § Planner options (T014), criteria PL1–PL14 copied above.
- **Done (tests phase):** the T014 tests, interface types and fixture update below. Commit
  "T014: hand-off tests".
- **Test files:**
  - `src/config/config.planner.test.ts`: PL1–PL13, plus the T014 rows of SPEC § Synthetic examples
    and the Planner example (percent and amount forms). It fails because the current schema rejects
    `planner` and `planner_web` as unknown keys, so valid configs are refused ("expected the config to
    be accepted"), and `config/example.json` has no `planner` yet (PL1). Each rejection test first
    checks that the unedited fixture loads, so none passes by refusing the new sections wholesale.
    The PL2 "neither section" test checks this too, because the current loader already accepts it.
  - `src/config/config.planner.properties.test.ts`: the six T014 property invariants (planner
    present when `planner_web` is; the savings field matches its kind, percent is 0–100 and months
    ≥ 1; `planner_web` fields in range and the host grammar; removing `planner_web`/`planner`;
    removing a defaulted field gives its default; upper-casing a host letter fails at that entry),
    plus "valid configs are accepted and returned as given plus defaults". Fixed seed via
    `tests/helpers/money.ts`. It fails because no generated config with the new sections is accepted.
    Three self-tests of the test's host-grammar oracle and generators pass. They are pure test code.
  - `src/config/config.planner-types.test.ts`: PL14 type-level checks with the compiler API. They
    pass against the stub types, as type-level tests on stubs do (same as T010's M12 and T011's E12).
- **Fixture:** `fixtures/config/valid.json` now has the SPEC's planner example: `planner` (percent
  `"10"`, `past_spending_months: 6`) and a `planner_web` with all five fields (synthetic). Until the
  implementation lands, the fixture-based config tests (T002, T009, T003, T010, T011 files in
  `src/config`) and `src/tax/withholding.card.test.ts` fail too, because the current schema refuses
  the new keys. They should pass unchanged after implementation, as the SPEC says.
- **Stubs:** `src/config/types.ts` adds `PlannerConfig`, `SavingsTargetConfig` and `PlannerWebConfig`,
  plus `InstanceConfig.planner?` and `planner_web?`. They are optional, so the existing loader still
  type-checks. `index.ts` exports them. No function stubs (T014 adds no functions).
- **For the implementer:** update `config/example.json` with `planner` and `planner_web` (PL1). This
  role may not write it.
- Tests-phase decisions: D8–D11 below.
- **Next step:** the owner reviews and runs `pnpm task approve T014 tests`; then the plan phase.
- **Failing checks:** the new tests and the fixture-based tests listed above (expected before
  implementation). `pnpm typecheck`, eslint and biome on the changed files, and `pnpm fixtures:check`
  pass.
- **Files changed:** `fixtures/config/valid.json`, `src/config/types.ts`, `src/config/index.ts`,
  `src/config/config.planner.test.ts`, `src/config/config.planner.properties.test.ts`,
  `src/config/config.planner-types.test.ts`, this file, `docs/STATUS.md`.
- No open `TEST-DISPUTE:`, `SPEC-QUESTION:` or `SCOPE:` lines.

## Decisions and assumptions (with labels)

- D1 `planner` is optional; it is required when `planner_web` is present, reported at `planner`
  (`invalid-schema`). An instance without the page needs neither section [U: decision at the T014
  interview].
- D2 Config fills in the defaults (`past_spending_months` 6, `port` 8790, `allowed_hosts` `[]`,
  `session_idle_minutes` 30, `cookie_secure` false), as for `tax.holiday_pay_month`. The returned
  sections always carry every field, and `settingsFromConfig` copies them [U: decision].
- D3 `planner.savings.percent` is bounded to 0–100 inclusive; a larger share is treated as a typo
  [U: decision]. The bound is a range check on a share, not a financial value, so it is not a fact.
- D4 `allowed_hosts` is checked strictly: lower-case DNS name or IPv4 address, optional port
  1–65535 without leading zeros, no IPv6, no repeats. Entries are not lower-cased for the user
  [U: decision].
- D5 No upper bound on `past_spending_months` or `savings.monthly_ore`, as decided for the T010 and
  T011 integers [U: decision].
- D6 Money in øre, rates as decimal strings in percent, as for the rest of the config [V: config
  SPEC § Validation rules].
- D7 No new public facts are needed; `data/facts.json` is unchanged [U].
- D8 Tests: "a missing kind" (PL3) is tested with a savings holding only `percent` and with one
  holding only `monthly_ore`. "Not an object" is tested with a string, a number, `null` and a list,
  each at exactly `planner.savings` [U: decision, tests phase 2026-12-12].
- D9 Tests: PL9 also checks boundaries that § Validation rules states but PL9 does not list. These are
  accepted: a 63-character label, a 253-character name, ports `1` and `65535`, and `192.0.2.0` and
  `192.0.2.255` [U: decision, tests phase].
- D10 Tests: PL12 sets nine distinctive invalid values at once: the four the SPEC names, plus
  `monthly_ore` under `percent`, `port`, `session_idle_minutes`, `cookie_secure` and an unknown key.
  It expects at least nine issues, as T011's E10 test does [U: decision, tests phase].
- D11 Tests: the property file checks `allowed_hosts` entries against a test-side oracle of the host
  grammar. Self-tests check that oracle against the PL9 lists [U: decision, tests phase].
