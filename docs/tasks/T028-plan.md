# Plan: T028 Facts key-name tests and raw-string checks for redirect_url

Make the 33 approved failing tests pass by giving `adapters.enable_banking.redirect_url` the raw-string
checks `actual.server_url` already has, with a query still allowed. The only code file that changes is
`src/config/schema.ts`. The facts part needs no code: its tests already pass. Source of truth:
`src/config/SPEC.md` § Validation rules (the `redirect_url` bullet) and § Redirect URL (T028), and
`src/facts/SPEC.md` § Key names in issue paths (T028). The spec and tests gates are approved
[V: `pnpm task status`, 2026-12-16].

Checked on 2026-12-16 [V: code read, local run]:
- `pnpm test` gives 33 failed, 4012 passed. The failures are all in `config.redirect-url.test.ts` (29)
  and `config.redirect-url.properties.test.ts` (4).
- `isAllowedRedirectUrl` checks the raw string only for `#`; the rest is checked after parsing.
- The helpers to reuse exist in the same file: `hasWhitespaceOrControl`, `hasAllowedServerUrlPrefix`,
  `isAllowedServerUrlText`, `parseUrl` and `isHttpsOrLocalNoUserInfo`.
- The approved T011 generator `redirectUrlArb` and the E5 and U9 accepted values all meet the new rule,
  as do `config/example.json` and `fixtures/config/valid.json`.

## Steps (at most 7)

1. Share the raw-string helpers, with no behaviour change: `src/config/schema.ts`.
   - Rename `hasAllowedServerUrlPrefix` to a neutral name such as `hasAllowedUrlPrefix`, and let `?`
     follow `http://localhost` as well. `server_url` is not affected, because it rejects `?` anywhere
     through its forbidden characters; say so in the comment.
   - Split the forbidden characters: a shared list `#`, `@`, `\`, and the `server_url` list, which is
     the shared list plus `?`.
   - Make the raw-text check take the list of forbidden characters as a parameter, so both URL rules
     call the same function.

   Done when `pnpm test -- src/config/config.server-url-keys` still passes.
2. Apply the checks to `redirect_url`: `src/config/schema.ts`. `isAllowedRedirectUrl` first calls the
   raw-text check with the shared list (no whitespace or control character, no `#`, `@` or `\`, an
   allowed prefix), then keeps the parsed-URL check it has now. Keep one boolean predicate in one
   `refine`, and no transform, so there is one issue and the value is returned as written. The empty
   `hash` the SPEC asks for follows from rejecting `#`. Done when
   `pnpm test -- src/config/config.redirect-url` passes (both files).
3. Fixed message and comments: `src/config/schema.ts`. Widen the `redirect_url` refine message to name
   the whole rule, for example "redirect_url must be an absolute https URL (http only for localhost),
   written with no user info, fragment, @, backslash, whitespace or control character". It must hold no
   value from the file. Correct the comments that say the raw checks are for `server_url` only. Done
   when `pnpm test -- src/config` passes.
4. Show that the facts key-name tests can fail: `src/facts/issues.ts`, temporarily. Make `safeKey`
   return the key unchanged, run `pnpm test -- src/facts/facts.key-names`, note which criteria fail,
   then restore the file. Done when K2–K5 have failing tests under the change, and after the restore
   `git diff --exit-code src/facts` is clean and the tests pass. If one of K2–K5 does not fail, record
   `TEST-DISPUTE:` in Progress and do not edit the test.
5. Full check and hand-off: run `pnpm check`, tick R1–R10 and K1–K5 in the task file, write Progress,
   update `docs/STATUS.md`, then `/end-session T028`. Done when `pnpm check` passes and the session's
   diff holds only the files below.

## Files to touch
- `src/config/schema.ts`: shared raw-text helpers, `isAllowedRedirectUrl`, its message, comments.
- `docs/tasks/T028-facts-key-names-redirect-url.md`: acceptance ticks and Progress.
- `docs/STATUS.md`: current task line.

`src/facts/issues.ts` is changed and restored in step 4 and must not be in the commit. No other file
changes: no test, fixture, SPEC, type or public export.

## Acceptance criteria
"Unit" is `src/config/config.redirect-url.test.ts`; "property" is
`src/config/config.redirect-url.properties.test.ts`.
- [ ] R1 accepted values returned exactly: met by step 2, checked by unit and the first property.
- [ ] R2 query accepted, also empty or right after the host: steps 1 and 2, unit and the first property.
- [ ] R3 whitespace or control character rejected: step 2, unit and the insertion property.
- [ ] R4 `#`, `@` or `\` rejected anywhere: step 2, unit and the insertion property.
- [ ] R5 wrong prefix rejected: step 2, unit and the upper-case property.
- [ ] R6 plain `http` only for `localhost` written exactly so: step 2, unit and the upper-case property.
- [ ] R7 exactly one issue: step 2 (one `refine`), unit and the first property.
- [ ] R8 no rejected value in messages or output lines: step 3 (fixed message), unit.
- [ ] R9 checked with no Enable Banking bank too: step 2 (the rule is in the schema), unit.
- [ ] R10 T011 E5, T020 U1–U9 and T011 property tests unchanged and passing: steps 1–3, checked by
      `config.enable-banking.test.ts`, `config.server-url-keys.test.ts` and
      `config.enable-banking.properties.test.ts`.
- [ ] K1–K5 key names in facts issue paths: no code change; checked by
      `src/facts/facts.key-names.test.ts` and `facts.key-names.properties.test.ts` in steps 4 and 5.

## Risks
- `server_url` could start to accept `?` if the shared prefix check is used without its own forbidden
  list. Mitigation: step 1 keeps `?` in the `server_url` list, and T020 U2 and its property tests
  cover it [V: code read].
- A config that loads today can stop loading: a raw `@` or `\` in the query, or surrounding whitespace.
  This is intended (task D1, D4); the message names the rule, and `%40` or `%5C` is the replacement [V].
- The consent redirect must match what is registered with the aggregator app. The value is still
  returned as written, so an accepted value is sent unchanged [L].
- The temporary change in step 4 could be left behind. Mitigation: the `git diff --exit-code` check in
  that step, and the key-name tests in `pnpm check`.
- Port `0` and non-ASCII host names stay accepted; both are open SPEC questions [?] and out of scope.
- The SPEC status lines for T028 still say "draft, awaiting spec gate". The implementer does not edit
  the SPEC; a later status-sync chore can correct them [L].
- No fact, rate, limit, tax value, money or new dependency is involved [V: SPEC sections].

## Check commands
- `pnpm check:fast` after each step; `pnpm check` before `/end-session`
- `pnpm test -- src/config/config.redirect-url` after step 2
- `pnpm test -- src/facts/facts.key-names` in step 4
