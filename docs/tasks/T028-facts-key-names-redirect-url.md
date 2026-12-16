---
id: T028
title: Facts key-name tests and raw-string checks for redirect_url
module: config
type: feature
risk: security
spec: src/config/SPEC.md#server-url-and-keys
allow_deps: false
paths: []
created: 2026-12-16
---
## Goal
Close the two follow-ups T020 left open. First, `adapters.enable_banking.redirect_url` gets raw-string
checks before parsing, like `actual.server_url`: whitespace, control characters, a backslash or an
inexact prefix are rejected instead of being silently repaired by the URL parser. A query string stays
allowed. Second, `src/facts` gets SPEC criteria and tests for how unusual key names are shown in issue
paths (`safeKey`), matching K1–K4 in `src/config/SPEC.md`; no behaviour change is expected there.

## Acceptance criteria (copied from the approved SPEC section)
From `src/config/SPEC.md#redirect-url` (inside `#server-url-and-keys`). Every case starts from
`fixtures/config/valid.json` with one field changed. "Rejected" means `ok: false` with an
`invalid-schema` issue at `adapters.enable_banking.redirect_url`. No public API change.

- [ ] R1 `redirect_url` accepts each of these, and the returned value equals the input string exactly:
      `"https://app.example"`, `"https://app.example/"`, `"https://app.example/consent/callback"`,
      `"https://app.example:8443/cb"`, `"https://App.Example/cb"`, `"https://app.example/a%20b"`,
      `"https://localhost:8080/cb"`, `"http://localhost"`, `"http://localhost/"`,
      `"http://localhost:8080"` and `"http://localhost:8080/cb"`.
- [ ] R2 A query string is accepted and returned exactly as written, also when it is empty or comes
      right after the host: `"https://app.example/cb?x=1"`, `"https://app.example/cb?"`,
      `"https://app.example?x=1"`, `"http://localhost?x=1"`, `"http://localhost:8080?x=1"`,
      `"https://app.example/cb?x=1?y=2"`, `"https://app.example/cb?u=a%40b"` and
      `"https://app.example/cb?u=https://b.example/x"`.
- [ ] R3 Whitespace or a control character anywhere is rejected: a leading space, a trailing space, a
      space inside the path, a space inside the query, a tab inside the path, a tab inside the query,
      a trailing `\n`, a trailing `\r\n`, U+0000 inside the path, U+007F inside the query, U+0085 at
      the end, U+00A0 (no-break space) at the end, and U+2028 at the end, each added to
      `"https://app.example/cb?x=1"`.
- [ ] R4 A `#`, `@` or `\` anywhere is rejected, the query included: `"https://app.example/cb#"`,
      `"https://app.example/cb?x=1#top"`, `"https://@app.example/cb"`, `"https://:pw@app.example/cb"`,
      `"https://app.example/a@b"`, `"https://app.example/cb?u=a@b"`, `"https://u?@app.example/cb"`,
      `"http://localhost@app.example/cb"`, `"http://localhost:8080@app.example/cb"`,
      `"https://app.example\\cb"` and `"https://app.example/cb?x=a\\b"` (one backslash each).
- [ ] R5 A wrong prefix is rejected: `"HTTPS://app.example/cb"`, `"Https://app.example/cb"`,
      `"https:app.example/cb"`, `"https:/app.example/cb"`, `"https:///app.example/cb"`,
      `"https:\\\\app.example/cb"` (two backslashes), `"//app.example/cb"`, `"app.example/cb"`,
      `"https://"`, `"https://?x=1"` and `"wss://app.example/cb"`.
- [ ] R6 Plain `http` to any host but `localhost`, written exactly so, is rejected:
      `"http://127.0.0.1:8080/cb"`, `"http://[::1]:8080/cb"`, `"http://localhost.:8080/cb"`,
      `"http://localhost.example/cb"`, `"http://localhostx/cb"`, `"http://LOCALHOST:8080/cb"` and
      `"http://app.example/cb?u=http://localhost"`.
- [ ] R7 A missing `redirect_url`, and the values `42`, `null`, `true`,
      `["https://app.example/cb"]` and `{}`, each give exactly one issue, at
      `adapters.enable_banking.redirect_url`. So does a value that breaks several rules at once,
      `" HTTP://u@app.example\\cb#"` (one backslash).
- [ ] R8 No issue `message`, and no line of `formatConfigIssues`, contains a value from a rejected
      `redirect_url`. Checked with distinctive synthetic values:
      `"https://zz-distinct-user-zz@app.example/cb"`, `"https://app.example/cb?u=zz-distinct-query-zz@"`
      and `"https:zz-distinct-host-zz.example"`.
- [ ] R9 The rule does not depend on whether a bank uses the route: with no EB bank, an
      `adapters.enable_banking` whose `redirect_url` is `" https://app.example/cb"` is rejected too.
- [ ] R10 The T011 E5 and T020 U1–U9 tests, and the T011 property tests, pass unchanged.

From `src/facts/SPEC.md#key-names`. Every case starts from a valid synthetic document
(`fixtures/facts/data`) with only the named keys added, each with the value `1` unless stated. Tests go
through `parseFacts`, `parseTaxYear` and `formatFactsIssues`; no behaviour change is expected.

- [ ] K1 An unknown key whose name is plain is shown as it is. Inside `facts[0]`, the key
      `"zz_extra-key.1"` gives an `invalid-schema` issue at `facts[0].zz_extra-key.1`, and a key of
      exactly 64 `a` characters gives one at `facts[0].` followed by those 64 characters. In a
      tax-year document, `"zz_extra-key.1"` inside `commuting` gives one at `commuting.zz_extra-key.1`.
- [ ] K2 Each of these unknown keys inside `facts[0]` gives exactly one issue, `invalid-schema` at
      `facts[0].<unprintable key>`, and no issue `path` or `message` contains the key's text (not
      checked for `""` or for the literal key `"<unprintable key>"`, whose text is the placeholder):
      65 `a` characters, `"bad key"`, `"x\nf.json: forged: line"`, `""`, `"nøkkel"`, `"a:b"`, `"a/b"`,
      `"a\"b"` and `"<unprintable key>"`. The two keys `"bad key"` and `"a:b"` together give two
      issues at that path.
- [ ] K3 The placeholder is used at every level. For `parseFacts`, the unknown key `"bad key"` at the
      top level gives an issue at `<unprintable key>`, and inside `facts[0].source` at
      `facts[0].source.<unprintable key>`. For `parseTaxYear`, it gives an issue at
      `<unprintable key>` (top level), `commuting.<unprintable key>`,
      `personal_allowance.<unprintable key>` (inside a leaf) and `bracket_tax[0].<unprintable key>`.
- [ ] K4 The rule also holds for the tax-year check that `value: "unknown"` goes with `label: "?"`,
      which runs on unknown keys too. The unknown top-level key `"bad key"` holding
      `{"value": "unknown", "label": "V"}` gives two issues, at `<unprintable key>` and at
      `<unprintable key>.label`, and no issue `path` or `message` contains `bad key`.
- [ ] K5 A key cannot forge a line. For a facts document, and for a tax-year document, whose only
      problem is the unknown top-level key `"x\nf.json: forged: line"`, `formatFactsIssues` returns
      exactly one line, which does not contain `forged`.

The property-test invariants labelled T028 in both SPECs apply as well.

## Progress / hand-off (written by /end-session)
- **Phase and state:** tests phase done; waiting at the tests gate for the owner.
- **Done:** four test files, 102 tests: 33 fail and 69 pass. Commit "T028: hand-off tests". No stubs:
  the public API does not change.
  - `src/config/config.redirect-url.test.ts`: R1–R9. 29 of 72 fail, each because the current code
    accepts a URL the SPEC rejects (R3: all 13, R4: 6, R5: 6, R6: 1, R8: 2, R9: 1).
  - `src/config/config.redirect-url.properties.test.ts`: the four T028 config invariants. All 4 fail,
    for the same reason.
  - `src/facts/facts.key-names.test.ts`: K1–K5. All 22 pass; the SPEC expects that, because it
    describes current behaviour.
  - `src/facts/facts.key-names.properties.test.ts`: the three T028 facts invariants. All 4 pass, for
    the same reason.
  - The 43 passing config tests are the accepted values (R1, R2) and values the current rule already
    rejects (all of R7, the rest of R4–R6 and R8). They guard against a rule that is too strict or
    that drops a check.
  - R10 has no new test: the existing T011 and T020 test files cover it and were not edited.
- **Not checked:** the new tests were not run against a conforming `redirect_url` rule, nor the facts
  tests against a broken `safeKey`. The guard allows this role no writes for a throwaway copy.
- **Next step:** the owner approves or rejects the tests. Then the implementation changes
  `isAllowedRedirectUrl` and its fixed message in `src/config/schema.ts`; see D4–D6.
- **Failing checks:** `pnpm test`: the 33 tests above, as intended. `pnpm typecheck`, eslint on
  `src/config` and `src/facts`, `pnpm format:check` and `pnpm fixtures:check` pass. `pnpm check` was
  not run as a whole.
- **Files changed:** `src/config/config.redirect-url.test.ts`,
  `src/config/config.redirect-url.properties.test.ts`, `src/facts/facts.key-names.test.ts`,
  `src/facts/facts.key-names.properties.test.ts`, `docs/STATUS.md`,
  `docs/tasks/T028-facts-key-names-redirect-url.md`.

## Decisions and assumptions (with labels)
- One task covers two modules. `module` is `config`, where the behaviour changes; the facts part needs
  criteria in `src/facts/SPEC.md` and tests in `src/facts` [U].
- `risk: security`, the same as T020: URL validation, and pasted data in issue paths [L].
- Today `isAllowedRedirectUrl` in `src/config/schema.ts` checks the raw string only for `#`, then
  checks the parsed URL [V: code read]. The existing E5 and U9 cases should keep their outcome, so
  approved tests need no edit [L].
- An `@` in the query is accepted today, and so are an empty user info (`https://@app.example/cb`), a
  leading space, `https:app.example/cb` and a backslash in the query [V: local run 2026-12-16]. D1
  settles the `@`.
- `safeKey` in `src/facts/issues.ts` has the same rule as the one in `src/config/issues.ts`. It is not
  exported from `src/facts/index.ts`; `parseFacts` and `formatFactsIssues` are [V: code read]. Tests
  go through those, as in T020 D5. The modules may not import each other, so the copies stay
  separate [L].
- The spec phase also updates the lines in `src/config/SPEC.md` § Out of scope and § Open questions
  that name these two follow-ups [L].
- Out of scope: the other T020 open questions (port `0`, non-ASCII host names), and whether the
  aggregator accepts an `http://localhost` redirect or a query string [U].
- Spec interview (2026-12-16), every answer the offered default:
  - D1 `@` is rejected everywhere in `redirect_url`, the query included; `%40` is written instead. A
    config with a raw `@` in its query stops loading [V: owner, spec interview].
  - D2 An empty query (a bare trailing `?`) stays accepted [V: owner, spec interview].
  - D3 The facts criteria cover both `parseFacts` and `parseTaxYear` [V: owner, spec interview].
- D4 `\` is rejected everywhere too, the query included, following the task goal [L].
- D5 `?` is allowed right after `http://localhost`, unlike in `server_url`. The approved T011 generator
  `redirectUrlArb` can produce `http://localhost?x=1` as a valid value, so the `server_url` prefix check
  cannot be reused unchanged [V: code read].
- D6 The fixed message for a bad `redirect_url` should name the whole rule, as T020 did for
  `server_url` [L]. A search of the test files under `src` for the current message text found none [V].
- The current facts code gives the paths and issue counts in K1–K5 [V: local run 2026-12-16; K1's
  `facts[0]` cases and the K2 key list on an inline synthetic fact, the rest on
  `fixtures/facts/data`]. Unlike config, `src/facts` does not merge repeated issues [V: code read].
- A throwaway version of the `redirect_url` rule gives the stated outcome for every R1–R6 string
  [V: local run 2026-12-16]. It is not in the repository.
- No new public fact is needed [L].
- D7 The key-name property test also skips the "key text appears nowhere" check for a key that is a
  substring of the fixed part of the path (such as `[0].`). The SPEC names only fixed messages and the
  placeholder, but such a key would appear in the path whatever the code does [L].
