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

- **Phase and state:** the tests phase (tests gate reopened for the T002 round-trip dispute) is done
  and waits for tests-gate approval. Implementation already exists (section 1a), so no stubs and no
  change to `index.ts` or `types.ts`.
- **Done:** the earlier implement session made the commits "T014: planner and planner_web schema
  with host grammar", "T014: planner required with planner_web; repeated allowed_hosts at their
  index", "T014: loader returns planner sections only when present" and "T014: synthetic planner
  options in the example config". This session fixed the disputed test (D14), commit "T014: hand-off
  tests":
  - `src/config/config.properties.test.ts`: the T002 round-trip property's `reserialise` helper
    also writes back `planner.savings.percent` as its original string, so the SPEC round-trip
    invariant covers the new Rate field. It now passes.
  - The T014 test files `config.planner.test.ts` (PL1–PL13), `config.planner.properties.test.ts`
    (T014 property invariants) and `config.planner-types.test.ts` (PL14) are unchanged. They pass
    against the existing implementation, as section 1a allows.
- **Next step:** tests-gate approval. Then the implementer runs `pnpm check` (no code change
  expected) and ends the session.
- **Failing checks:** none known. `pnpm test -- src/config`: 2390 of 2390 pass; `pnpm typecheck`
  and `pnpm fixtures:check` pass. The full `pnpm check` was not run this session.
- **Files changed:** `src/config/config.properties.test.ts`,
  `docs/tasks/T014-config-planner-options.md`, `docs/STATUS.md`.
- The earlier TEST-DISPUTE (the T002 round-trip `reserialise` did not know
  `planner.savings.percent`) is resolved by D14.

SPEC-QUESTION: the PL preamble says the existing T002, T010 and T011 tests "pass unchanged" once the
fixture carries `planner`, but the round-trip invariant needs the T002 helper to know every Rate
path, and `planner.savings.percent` is a new one. Should the preamble allow updating the Rate path
list in that helper (as done here), or should the shared fixture use `savings.kind: "amount"`?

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
- D12 Plan: a `planner_web` key that is present but not an object (for example `null`), with no
  `planner`, also gets the issue at `planner`, because the SPEC defines "page config" by presence
  [U: decision, plan phase 2026-12-12].
- D13 Implement: the `savings` union keeps one fixed message ("savings.kind must be amount or
  percent") for a bad kind and a non-object alike, as the plan's risk note allows; tests check
  path and absence of values only [U: decision, implement phase 2026-12-12].
- D14 Tests (dispute): the T002 round-trip helper lists `planner.savings.percent` among its Rate
  paths, rather than the fixture being switched to `kind: "amount"`. That way the SPEC round-trip
  invariant ("rates via the original strings") also covers the new Rate field. This goes against
  the PL preamble's "pass unchanged" for that one helper line; see the SPEC-QUESTION
  [U: decision, tests phase 2026-12-12].
