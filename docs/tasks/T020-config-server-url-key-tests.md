---
id: T020
title: Config server URL and key validation tests
module: config
type: feature
risk: security
spec: src/config/SPEC.md#server-url-and-keys
allow_deps: false
paths: []
created: 2026-12-13
---
## Goal
Add tests, and an implementation if missing, for validating `actual.server_url` and the API key
field `actual.api_key_ref` in config, as specified in `src/config/SPEC.md`. The SPEC does not yet
state the stricter `server_url` rule the loader already applies (no user info, query or fragment),
so this is a spec-first task: write the SPEC section and stop at the spec gate. Fixtures use only
synthetic URLs, hosts and keys, each fixture marked `"_synthetic": true`.

## Acceptance criteria (copied from the approved SPEC section)
Copied from `src/config/SPEC.md#server-url-and-keys` (draft, awaiting spec gate). Every case starts
from `fixtures/config/valid.json` with one field changed. "Rejected" means `ok: false` with an
`invalid-schema` issue at `actual.server_url`. No public API change; `safeKey` stays internal.

- [ ] U1 `actual.server_url` accepts each of these, and the returned value equals the input string
      exactly: `"https://actual.example"`, `"https://actual.example/"`,
      `"https://actual.example:5006"`, `"https://actual.example:5006/budget"`,
      `"https://actual.example/budget/"`, `"https://actual.example/a%20b"`,
      `"https://Actual.Example"`, `"https://localhost:5006"`, `"http://localhost"`,
      `"http://localhost/"`, `"http://localhost:5006"` and `"http://localhost:5006/budget"`.
- [ ] U2 A query, fragment or user info, even an empty one, is rejected:
      `"https://actual.example/?"`, `"https://actual.example?x=1"`, `"https://actual.example/#"`,
      `"https://actual.example/#top"`, `"https://u@actual.example"`, `"https://u:pw@actual.example"`,
      `"https://:pw@actual.example"`, `"https://@actual.example"`, `"https://actual.example/a@b"` and
      `"http://localhost:5006/?x=1"`.
- [ ] U3 Whitespace or a control character anywhere is rejected: a leading space, a trailing space,
      a space inside the path, a tab inside the path, a trailing `\n`, a trailing `\r\n`, U+0000
      inside the path, U+007F inside the path, U+00A0 (no-break space) at the end, and U+2028 at the
      end, each added to `"https://actual.example/budget"`.
- [ ] U4 A wrong prefix is rejected: `"HTTPS://actual.example"`, `"Https://actual.example"`,
      `"https:actual.example"`, `"https:/actual.example"`, `"https:///actual.example"`,
      `"https://actual.example\\budget"` (one backslash), `"https:\\\\actual.example"` (two
      backslashes), `"//actual.example"`, `"actual.example"`, `"/relative/path"`, `""`,
      `"ftp://actual.example"` and `"wss://actual.example"`.
- [ ] U5 Plain `http` to any host but `localhost`, written exactly so, is rejected:
      `"http://actual.example"`, `"http://actual.example:5006"`, `"http://127.0.0.1:5006"`,
      `"http://[::1]:5006"`, `"http://localhost.:5006"`, `"http://localhost.example"`,
      `"http://localhostx:5006"`, `"http://LOCALHOST:5006"` and `"http://Localhost"`.
- [ ] U6 A missing `actual.server_url`, and the values `42`, `null`, `true`,
      `["https://actual.example"]` and `{}`, are each rejected.
- [ ] U7 A value that breaks several rules at once, `" HTTP://u@actual.example/?#"`, gives exactly one
      issue in total for the otherwise valid config, at `actual.server_url`.
- [ ] U8 No issue `message`, and no line of `formatConfigIssues`, contains a value from a rejected
      `server_url`. Checked with distinctive synthetic values:
      `"https://zz-distinct-user-zz@actual.example"`, `"https://actual.example/?zz-distinct-query-zz"`
      and `"http://zz-distinct-host-zz.example"`.
- [ ] U9 `adapters.enable_banking.redirect_url` keeps its T011 rule: `"https://app.example/cb?x=1"`
      is still accepted. The T011 E5 tests pass unchanged.
- [ ] A1 A missing `actual.api_key_ref` returns `invalid-schema` at `actual.api_key_ref`, and a
      missing `actual.budget_ref` at `actual.budget_ref`. `"abc123token"`, `"secret:"`,
      `"secret:Upper"`, `"secret:under_score"`, `""`, `42` and `null` are each rejected at
      `actual.api_key_ref`. `"secret:actual-api-key"` is accepted and returned unchanged.
- [ ] A2 `actual.api_key_ref` and `actual.budget_ref` both set to `"secret:actual-shared"` load with
      `ok: true`, because there is no rule between them. With `api_key_ref: "zz-distinct-apikey-zz"`,
      no issue `message` or `formatConfigIssues` line contains `zz-distinct-apikey-zz`.
- [ ] K1 An unknown key inside `actual` whose name is plain is shown as it is: the key
      `"zz_extra-key.1"` gives an `invalid-schema` issue at `actual.zz_extra-key.1`. A key of exactly
      64 `a` characters gives an issue at `actual.` followed by those 64 characters.
- [ ] K2 Each of these unknown keys inside `actual` gives an `invalid-schema` issue at
      `actual.<unprintable key>`, and no issue `path` or `message` contains the key's text (except
      the literal key `"<unprintable key>"`, whose text is the placeholder): 65 `a` characters,
      `"bad key"`, `"x\nf.json: forged: line"`, `""`, `"nøkkel"`, `"a:b"`, `"a/b"`, `"a\"b"` and
      `"<unprintable key>"`. Two such keys in one object give at least one issue at that path.
- [ ] K3 The placeholder is used at every level. The unknown key `"bad key"` at the top level gives an
      issue at `<unprintable key>`, inside `banks[0]` at `banks[0].<unprintable key>`, and inside
      `adapters.enable_banking` at `adapters.enable_banking.<unprintable key>`. A `profiles` entry
      under the key `"Bad Key"` (a copy of a valid profile) gives at least one issue at
      `profiles.<unprintable key>`, and no issue `path` contains `Bad Key`.
- [ ] K4 A key cannot forge a line. For a config whose only problem is the unknown key
      `"x\nf.json: forged: line"` inside `actual`, `formatConfigIssues` returns as many lines as
      there are issues, and its output does not contain `forged`.

## Progress / hand-off (written by /end-session)
- **Phase and state:** tests phase done; waiting at the tests gate.
- **Earlier (spec phase):** SPEC section `src/config/SPEC.md#server-url-and-keys` written
  (U1–U9, A1–A2, K1–K4, T020 property invariants); decisions D1–D6 below.
- **Done (tests phase):** two new test files. No stubs: the public API does not change, and the
  loader (`parseConfig`, `formatConfigIssues`, internal `safeKey`) already exists, so the cases it
  already handles pass now. No existing test or fixture was edited (AC9, AC17 and E5 are unchanged).
  No new fixture: every case is `fixtures/config/valid.json` with one change made in the test.
  - `src/config/config.server-url-keys.test.ts`: examples for U1–U9, A1–A2 and K1–K4, plus the T020
    synthetic-example rows. **23 fail**, each with "expected the config to be rejected, but it was
    accepted". These are the D1 gaps: U2 (`/?`, `/#`, `https://@…`, `/a@b`), all ten U3 cases,
    U4 (`HTTPS://`, `Https://`, `https:`, `https:/`, `https:///`, one or two backslashes) and U5
    (`http://LOCALHOST:5006`, `http://Localhost`). **Pass already:** U1, the other U2/U4/U5 cases,
    U6, U7, U8, U9, A1, A2 and K1–K4 (`safeKey` and the `actual` field rules exist since T002).
  - `src/config/config.server-url-keys.properties.test.ts`: the five T020 property invariants.
    **3 fail** because the loader accepts values the SPEC rejects. The counterexamples are
    `"https:///actual"` (wrong prefix), `"\n"` inserted at position 0, and `"Https://…"`. The
    unknown-key property and the formatConfigIssues line-count property pass already.
  - The fast-check seed and run count are fixed through `tests/helpers/money.ts`.
- **Next step:** owner: `pnpm task approve T020 tests` or `reject`. The implement phase then adds
  the raw-string checks (D1) to `isAllowedServerUrl` in `src/config/schema.ts` until the 26
  failing tests pass.
- **Failing checks:** `pnpm test -- src/config/config.server-url-keys` has 26 failing tests, as
  intended at this gate: the loader accepts values the SPEC rejects. `pnpm typecheck`, `pnpm lint`
  and `pnpm fixtures:check` PASS.
- Note: K2 skips the "the key's text appears nowhere" check for the empty key (an empty string is
  part of every string) and for the literal placeholder key (as the SPEC says). The property test
  takes its "fixed messages" from the issues produced for one fixed unprintable key, because the
  SPEC says messages do not depend on the key.
- **Files changed (tests phase):** `src/config/config.server-url-keys.test.ts`,
  `src/config/config.server-url-keys.properties.test.ts`,
  `docs/tasks/T020-config-server-url-key-tests.md`, `docs/STATUS.md`.
- `SCOPE:` follow-up tasks: (1) `safeKey` tests in `src/facts`; (2) the same raw-string checks for
  `adapters.enable_banking.redirect_url` (amends the T011 rule).

## Decisions and assumptions (with labels)
- Spec-first: SPEC rule "absolute https, http only for localhost" does not mention the stricter
  rejection of user info, a query and a fragment in `actual.server_url` that the loader applies
  since T002's security round [V] (`docs/tasks/T002-config-facts-loaders.md`, Progress). The spec
  phase adds that rule; the anchor `#server-url-and-keys` is created there [L].
- Existing tests (`src/config/config.schema.test.ts`, AC17 and secret-field tests) already cover
  the scheme and localhost rule and the `SecretRef` form of `*_ref` fields [V]. New tests add to
  them; approved tests are not edited [V].
- The T002 follow-up also named `safeKey` (key names in issue paths). Whether that is in scope
  here alongside `actual.api_key_ref` is for the spec writer to confirm with the owner [U].
- Out of scope: contacting any Actual Budget server, or checking that a key is valid at the
  server [L].
- Spec interview (2026-12-13), every answer the offered default:
  - D1 `server_url` gets raw-string checks before parsing: no whitespace or control character; no
    `?`, `#`, `@` or `\`; an exact lower-case prefix `https://` (not followed by `/`) or
    `http://localhost` (followed by end, `:` or `/`) [V: owner, spec interview].
  - D2 The raw checks apply to `server_url` only. `redirect_url` keeps its T011 rule; tightening it
    is an open question [V: owner, spec interview].
  - D3 Plain `http` stays limited to `localhost`. `127.0.0.1`, `[::1]` and `localhost.` stay
    rejected [V: owner, spec interview].
  - D4 A port, a path and a trailing `/` stay allowed, and the value is returned exactly as written
    [V: owner, spec interview].
  - D5 `safeKey` is specified and tested in config only, through `parseConfig` and
    `formatConfigIssues`; `src/facts` is a follow-up task. `safeKey` is not exported
    [V: owner, spec interview].
  - D6 No new rule for `api_key_ref`: only tests that it is required, has the `SecretRef` form and
    is not echoed. It may equal `budget_ref` [V: owner, spec interview].
- The gaps D1 closes were found by running the WHATWG URL parser (Node 26) on sample strings on
  2026-12-13. These are accepted today: `https://actual.example/#`, `https://actual.example/?`,
  `https://@actual.example`, a leading or trailing space, a tab inside, `https:actual.example`,
  `https:///actual.example`, a backslash in the path, `HTTPS://…` and `http://LOCALHOST…` [V: local
  run]. The parser also accepts port `0`; left as an open question [V: local run].
- The implement phase must change `isAllowedServerUrl` in `src/config/schema.ts`: today it checks
  only the parsed URL [V: code read]. All currently approved AC17 cases keep their outcome under the
  new rule [V: checked against the AC17 lists].
- K3 assumes zod reports a `profiles` key that fails the id pattern with that key as the last path
  segment, so it goes through `renderPath` and `safeKey` [L: code read, not run; no TS runner is
  available in this role].
- Two unknown keys in one object that both become `<unprintable key>` can collapse into one issue,
  because `dedupeIssues` drops repeated (kind, path, message) triples. The SPEC accepts this
  ("at least one issue") [V: code read].
