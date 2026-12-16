---
id: T030
title: "Config: port 0 and non-ASCII host names in URLs"
module: config
type: feature
risk: security
spec: src/config/SPEC.md#server-url-and-keys
allow_deps: false
paths: []
created: 2026-12-16
---
## Goal
Settle two open questions that T020 and T028 left in `src/config/SPEC.md`, for both
`actual.server_url` and `adapters.enable_banking.redirect_url`. First, decide whether a port of `0`,
which the URL parser accepts but which is not a usable port, is rejected when the config loads.
Second, decide whether a host name with non-ASCII characters is rejected; today it is returned as
written, while the parser would turn it into punycode. Write the decided rules into the SPEC with
acceptance criteria, then add tests and the implementation.

## Acceptance criteria (copied from the approved SPEC section)
From `src/config/SPEC.md#url-port-and-characters` (inside `#server-url-and-keys`). Every case starts
from `fixtures/config/valid.json` with one field changed. "Both fields" means that each value is set
in turn as `actual.server_url` and as `adapters.enable_banking.redirect_url`, with the same outcome.
"Redirect only" values hold a `?`, which `actual.server_url` rejects anyway. "Rejected" means
`ok: false` with exactly one issue, `invalid-schema`, at the changed field. "Accepted" means
`ok: true` with the returned value equal to the input string. `<U+XXXX>` stands for that one
character. No public API change.

- [ ] N1 Both fields accept a port of 1–65535 and no port: `"https://app.example:1"`,
      `"https://app.example:80"`, `"https://app.example:443"`, `"https://app.example:8443/cb"`,
      `"https://app.example:65535"`, `"http://localhost:1"`, `"http://localhost:65535/cb"`,
      `"https://[::1]"` and `"https://[::1]:8443/cb"`.
- [ ] N2 Both fields reject port zero: `"https://app.example:0"`, `"https://app.example:00"`,
      `"https://app.example:0/cb"`, `"http://localhost:0"`, `"http://localhost:0/cb"` and
      `"https://[::1]:0"`. Redirect only: `"https://app.example:0?x=1"` is rejected.
- [ ] N3 Both fields reject an empty port, a leading zero and anything else that is not a decimal
      1–65535: `"https://app.example:"`, `"https://app.example:/cb"`, `"http://localhost:"`,
      `"http://localhost:/"`, `"https://app.example:0443"`, `"https://app.example:08443/cb"`,
      `"http://localhost:08080"`, `"https://app.example:65536"`, `"https://app.example:99999"`,
      `"https://app.example:+1"`, `"https://app.example:-1"`, `"https://app.example:8a"` and
      `"https://app.example:0x50"`. Redirect only: `"https://app.example:?x=1"`,
      `"http://localhost:?x=1"` and `"https://app.example:0443?x=1"` are rejected.
- [ ] N4 A `:` outside the authority is not a port. Both fields accept `"https://app.example/a:0"`,
      `"https://app.example/cb:"` and `"http://localhost/a:0"`. Redirect only:
      `"https://app.example/cb?x=:0"`, `"https://app.example?x=a:0"` and
      `"https://app.example/cb?u=https://b.example:0"` are accepted.
- [ ] N5 Both fields reject a non-ASCII character in the host or port: `"https://nøkkel.example"`,
      `"https://app<U+3002>example"` (ideographic full stop), `"https://app<U+00AD>.example"` (soft
      hyphen), `"https://<U+0430>pp.example"` (Cyrillic letter), `"https://<U+212A>.example"` (Kelvin
      sign) and `"https://app.example:<U+FF18><U+FF10>"` (full-width digits). Both accept the ASCII
      form: `"https://xn--nkkel-vua.example"` and `"https://xn--nkkel-vua.example:8443/cb"`.
- [ ] N6 Both fields reject a non-ASCII character in the path: `"https://app.example/bø"`,
      `"https://app.example/a<U+200B>b"` (zero-width space) and `"https://app.example/<U+1F600>"`.
      Redirect only: `"https://app.example/cb?x=ø"` is rejected. Percent-encoded, it is accepted:
      `"https://app.example/b%C3%B8"` in both fields, and `"https://app.example/cb?x=%C3%B8"` and
      `"https://app.example?x=%C3%B8"` in redirect only.
- [ ] N7 Both fields reject a `%` in the authority: `"https://%61pp.example"`,
      `"https://%61pp.example:8443"`, `"https://n%C3%B8kkel.example"`, `"https://app%2Eexample/cb"`,
      `"https://app.example%2Fcb"` and `"http://localhost%2E"`. Redirect only:
      `"https://%61pp.example?x=1"` is rejected. Both accept `"https://app.example/a%20b"`.
- [ ] N8 A value that breaks several of these rules at once, `"https://n%C3%B8kkel.ø.example:0/ø"`,
      gives exactly one issue in total for the otherwise valid config, at the changed field.
- [ ] N9 For each field, the issue `message` is the same text for every rejected string in N2–N8, and
      it contains the words `ASCII` and `port`. No issue `message`, and no line of
      `formatConfigIssues`, contains a value from the rejected URL. Checked in both fields with
      distinctive synthetic values: `"https://zz-distinct-host-zz.example:0"`,
      `"https://zz-distinct-host-zz.ø.example"`, `"https://%61.zz-distinct-host-zz.example"` and
      `"https://app.example/zz-distinct-path-zz/ø"`.
- [ ] N10 The rule does not depend on whether a bank uses the route: with no EB bank, an
      `adapters.enable_banking` whose `redirect_url` is `"https://app.example:0/cb"` is rejected too.
- [ ] N11 `config/example.json` and `fixtures/config/valid.json` still load with `ok: true`, and the
      approved T002, T011 (E5), T020 (U1–U9) and T028 (R1–R10) tests and their property tests pass
      unchanged.

The property-test invariants labelled T030 in the SPEC apply as well.

## Progress / hand-off (written by /end-session)
- **Phase and state:** tests phase done; waiting for the tests gate.
- **Done:** 143 new tests in two files (commit "T030: hand-off tests"). No stubs: the public API does
  not change. No new fixtures.
  - `src/config/config.url-port-characters.test.ts`: N1–N11 and the T030 synthetic examples. 72 of 131
    fail, each because today's rule accepts a value that must be rejected ("expected the config to be
    rejected, but it was accepted"). The two N9 message tests stop at that point too.
  - `src/config/config.url-port-characters.properties.test.ts`: the four T030 property-test invariants,
    for both fields. 10 of 12 fail for the same reason, with counterexamples such as port `0`, a
    non-ASCII character in the host, and a percent-encoded letter in the host.
  - 61 of the new tests pass already and are kept as regression guards: the accepted values in N1 and
    N4–N7 and the `:443` example; the strings in N3, N5 and N7 that the URL parser or the prefix check
    already refuses (`:65536`, `:99999`, `:+1`, `:-1`, `:8a`, `:0x50`, full-width digits, `%2F` in the
    host, `http://localhost%2E`); N11 and the N10 set-up check; and the property for a single inserted
    `%`, which the parser refuses.
- **Next step:** the owner approves or rejects the tests (`pnpm task approve T030 tests`); then the
  runner's next phase.
- **Failing checks:** `pnpm test -- src/config`: 82 new tests fail, as intended; the 996 approved
  config tests pass. Type check, lint, format and `pnpm fixtures:check` pass.
- **Files changed:** `src/config/config.url-port-characters.test.ts`,
  `src/config/config.url-port-characters.properties.test.ts`,
  `docs/tasks/T030-config-url-port-host.md`, `docs/STATUS.md`.

## Decisions and assumptions (with labels)
- Proposed default for the spec interview: reject both, in both fields, with one shared rule. The host
  can be written in its ASCII (`xn--`) form instead [U].
- `risk: security`, the same as T020 and T028: URL validation [L].
- Today both fields accept `https://app.example:0` and `https://nøkkel.example` [V: code read].
- Parser behaviour the rule must consider [V: local run 2026-12-16, Node 26]:
  - `:00` is also parsed as port `0`. An empty port (`https://app.example:`) and a leading zero
    (`:0443`) are accepted too; a port above 65535 already fails.
  - A percent-encoded host (`https://n%C3%B8kkel.example`) is also converted to punycode, and an
    ideographic full stop (U+3002) in a host becomes a plain dot.
  - Non-ASCII in a path or query is percent-encoded by the parser.
- For the spec interview: whether an empty port, leading zeros and percent-encoded hosts are covered by
  the same rule, and whether non-ASCII in a path or query stays accepted [?].
- A stricter rule can stop a config that loads today from loading, as in T028 D1 [L].
- Approved tests are not edited. The spec phase checks that the values and property-test generators in
  them keep their outcome under the new rule [U].
- Out of scope: `planner_web.port` and `planner_web.allowed_hosts`, which have their own rules, and
  whether the aggregator accepts an `http://localhost` redirect or a query string [L].

Decided at the spec interview (2026-12-16); each applies to both fields [U: decision]:
- D1 A written port is decimal 1–65535 without a leading zero, the same as in
  `planner_web.allowed_hosts`. Port zero, an empty port and leading zeros are rejected. No port, and a
  default port written out, are accepted.
- D2 A non-ASCII host is rejected. The user of the app writes the `xn--` form.
- D3 Non-ASCII in a path or query is rejected too, so the whole value is ASCII. It is written
  percent-encoded, as an `@` already must be (T028).
- D4 Any `%` in the host or port is rejected, since the parser decodes it in a host and it would be a
  way around D2. Percent-encoding in a path or query stays allowed.

Notes from the spec phase:
- The rules need checks on the raw string, because the parser drops an empty port, leading zeros and a
  default port [V: local run 2026-12-16, Node 26].
- The fixed message of each field must name the new parts (N9). No approved test pins the current
  text [V: code read].
- The approved URL tests and generators expect no value to load that the new rules reject, so they
  need no edit [L: code read]. The tests phase confirms this by running them (N11).
- The values in N1–N7 were run through a throwaway version of the rule and gave the outcomes written
  there [V: local run 2026-12-16, Node 26].
- Left open in the SPEC: ASCII hosts that the parser rewrites, such as a numeric IPv4 shorthand [?].
- No new public fact is needed; the port range is a format check, not a financial value [L].

Notes from the tests phase:
- With a throwaway version of the rule swapped in, in memory only, all 1139 config tests pass, the
  approved ones included. So the new tests can be satisfied and no approved test needs an edit [V:
  local run 2026-12-16, Node 26].
- One property test goes beyond the wording of its invariant: besides inserting a `%`, it replaces one
  character of the authority with its percent-encoded form. It follows from the rule "the authority has
  no `%`", and it is the form that the parser decodes instead of refusing [L].
- N9 reads "the words `ASCII` and `port`" as whole words, with that letter case [L].
- Invisible and lookalike characters are written by code point (`String.fromCodePoint`), so a reviewer
  can see them [L].
