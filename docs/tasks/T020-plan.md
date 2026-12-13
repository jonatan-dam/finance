# Plan: T020 Config server URL and key validation tests

Make the 26 approved failing tests pass by adding the T020 raw-string rule (spec decision D1) to
`actual.server_url`. Source of truth: `src/config/SPEC.md` §Validation rules (the `actual.server_url`
bullet, lines on whitespace, `? # @ \` and the exact prefix), §Server URL and keys (T020) U1–U9,
A1–A2, K1–K4, and the T020 property invariants. Spec and tests gates passed (runner: `spec:ok
tests:ok`). No new dependency (`allow_deps: false`), no edit to tests, test helpers, fixtures or
the SPEC.

Checked against the code on 2026-12-13 [V: code read]:
- `src/config/schema.ts` `isAllowedServerUrl` checks only the parsed URL (search, hash, user info,
  protocol, host). That is the whole gap the failing tests name (D1).
- A1, A2 and K1–K4 already pass: `secretRef` and `safeKey`/`renderPath`/`childPath` in
  `src/config/issues.ts` exist since T002. They need no change.
- `server_url` is read nowhere outside `src/config`; `fixtures/config/valid.json` and
  `config/example.json` both use `https://actual.example`, which stays valid.

## Steps (at most 7)

1. Raw-string checks for `server_url`: `src/config/schema.ts`. Before `parseUrl`, the new
   `isAllowedServerUrl` returns `false` when the string
   - has whitespace or a control character: any code point that `/\s/u` matches, or in
     U+0000–U+001F or U+007F–U+009F. Write this as a loop over the code points (as the SPEC words
     it), not as a regex with control-character escapes, so lint's `no-control-regex` cannot trip;
   - contains `?`, `#`, `@` or `\` (one small regex or `includes` checks);
   - does not start with exactly `https://` followed by a character other than `/`, or with exactly
     `http://localhost` followed by the end of the string, `:` or `/`. Name the prefixes as
     constants next to `LOCAL_HOST` (build the localhost prefix from it); these are URL syntax, not
     rates or limits.
   Then keep the existing parsed-URL checks unchanged (`new URL` succeeds; `https:`, or `http:` with
   host name `localhost`; empty user name, password, `search` and `hash`). The value stays returned
   as written (the `refine` does not transform). Keep the checks in one `refine`, so a value that
   breaks several rules still gives exactly one issue (U7). Done when
   `pnpm test -- src/config/config.server-url-keys` passes (all 26 formerly failing tests green).
2. Fixed message: `src/config/schema.ts`. Widen the `server_url` refine message so it names the
   whole rule, as a fixed string with no input in it, for example "server_url must be an absolute
   https URL (http only for localhost), written with no user info, query, fragment, backslash,
   whitespace or control character". The `z.string` type message stays. Done when
   `pnpm test -- src/config/config.messages` and the U8/A2 cases pass (no test pins the old text
   [V: grep of `src` and `tests`]).
3. Keep `redirect_url` as it is (D2, U9): do not touch `isAllowedRedirectUrl` or
   `isHttpsOrLocalNoUserInfo`'s behaviour. If step 1 factors out a helper, `redirect_url` must not
   call the new raw checks. Done when `pnpm test -- src/config/config.enable-banking` (T011 E5) and
   `src/config/config.schema.test.ts` (T002 AC17) pass unchanged.
4. Whole module and repo checks: run `pnpm test -- src/config`, then `pnpm check`. Done when both
   pass with no test, fixture or SPEC file changed (`git diff --stat` shows only `schema.ts`, the
   task file and `docs/STATUS.md`).
5. Hand-off: tick U1–U9, A1–A2 and K1–K4 in the task file's acceptance list, write Progress, and
   update `docs/STATUS.md` (T020 implemented, awaiting review; follow-ups below). Then
   `/end-session T020`.

## Files to touch
- `src/config/schema.ts`: raw-string checks in `isAllowedServerUrl` (plus small private helpers and
  prefix constants); wider fixed `server_url` message.
- `docs/tasks/T020-config-server-url-key-tests.md`: acceptance ticks and Progress.
- `docs/STATUS.md`: current task line and follow-ups.

Nothing else. `src/config/issues.ts`, `load.ts`, `rules.ts`, `index.ts` and `types.ts` need no
change; the public API does not change and `safeKey` stays internal.

## Acceptance criteria
- [ ] U1 accepted values returned exactly: met by step 1, checked by
      `src/config/config.server-url-keys.test.ts` (U1) and the T020 first property.
- [ ] U2 query, fragment, user info (even empty) rejected: step 1, `config.server-url-keys.test.ts`.
- [ ] U3 whitespace or control character rejected: step 1, `config.server-url-keys.test.ts` and the
      insertion property in `config.server-url-keys.properties.test.ts`.
- [ ] U4 wrong prefix rejected: step 1, `config.server-url-keys.test.ts` and the upper-case property.
- [ ] U5 plain `http` only for `localhost` written exactly so: step 1, `config.server-url-keys.test.ts`.
- [ ] U6 missing or non-string rejected: unchanged `z.string`, kept by step 1;
      `config.server-url-keys.test.ts`.
- [ ] U7 several broken rules give exactly one issue: step 1 (one `refine`),
      `config.server-url-keys.test.ts` and the first property.
- [ ] U8 no rejected value in messages or `formatConfigIssues`: step 2 (fixed message),
      `config.server-url-keys.test.ts` and `config.messages.test.ts`.
- [ ] U9 `redirect_url` keeps its T011 rule: step 3, `config.enable-banking.test.ts` (E5) and
      `config.server-url-keys.test.ts` (U9).
- [ ] A1, A2 `api_key_ref`/`budget_ref` required, `SecretRef` form, may be equal, not echoed: no code
      change (already pass), kept by step 4; `config.server-url-keys.test.ts`.
- [ ] K1–K4 key names in paths and the line-count property: no code change (already pass), kept by
      step 4; `config.server-url-keys.test.ts` and `config.server-url-keys.properties.test.ts`.
- [ ] Nothing else breaks: step 4, `pnpm check`.

## Risks
- Whitespace definition drift: the SPEC set is "JavaScript `\s`, or U+0000–U+001F, or
  U+007F–U+009F". `\s` already covers U+00A0, U+2028, U+FEFF; U+0085 is in the C1 range. The test
  helper uses the same set [V: `config.server-url-keys.properties.test.ts` `hasWhitespaceOrControl`].
  Mitigation: implement exactly that set, iterating by code point (`for … of`), not by UTF-16 unit.
- Lint on control-character regexes (`no-control-regex`) or on `\` escaping: mitigation in step 1
  (code-point loop; `"\\"` as the backslash literal). Whether the rule is on in the flat config [?];
  the loop avoids the question.
- One issue only (U7): splitting the checks into several `refine`s or `superRefine` with several
  `addIssue` calls would give more than one issue. Mitigation: one boolean predicate, one `refine`.
- `redirect_url` regression: it shares `isHttpsOrLocalNoUserInfo` and `parseUrl`. Mitigation: step 3
  adds nothing to those shared helpers; the new checks live only on the `server_url` path [V: code
  read].
- Port `0` and non-ASCII host names stay accepted; both are open questions in the SPEC [?], not in
  scope. Do not add rules for them.
- The SPEC `server-url-and-keys` checkboxes and any SPEC status line stay unticked: the implementer
  does not edit the SPEC. A status-sync chore can tick them after merge [L].
- Follow-ups already recorded by the spec phase (not in this task): `safeKey` tests in `src/facts`;
  the same raw-string checks for `adapters.enable_banking.redirect_url` (amends T011) [V: task file].
- No fact, rate, limit, tax value or money is involved; no `data/` read is needed [V: SPEC section].

## Check commands
- `pnpm test -- src/config/config.server-url-keys` after step 1
- `pnpm check:fast` after each step
- `pnpm test -- src/config` and `pnpm check` before `/end-session`
