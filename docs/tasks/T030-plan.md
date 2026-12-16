# Plan: T030 Config: port 0 and non-ASCII host names in URLs

Make the 82 approved failing tests pass by adding one shared rule (ASCII only, no `%` in the authority,
port 1–65535 or none) to the raw-string check that `actual.server_url` and
`adapters.enable_banking.redirect_url` already share. The only code file that changes is
`src/config/schema.ts`. Source of truth: `src/config/SPEC.md` § Validation rules ("Shared character,
host and port rules") and § URL port and characters (T030). The spec and tests gates are approved
[V: `pnpm task status`, 2026-12-16].

Checked on 2026-12-16 [V: code read, local run]:
- `pnpm test` gives 82 failed, 4137 passed. The failures are all in `config.url-port-characters.test.ts`
  (72) and `config.url-port-characters.properties.test.ts` (10).
- Both fields go through `isAllowedUrlText`, then `parseUrl`, inside one `refine` each. A check added to
  `isAllowedUrlText` therefore covers both fields and still gives one issue.
- `PORT_PATTERN` (`^[1-9][0-9]{0,4}$`) and `MAX_TCP_PORT` exist in the same file and already express
  the port rule, for `planner_web.allowed_hosts`.
- No test pins the text of the two fixed messages.

## Steps (at most 7)

1. Share the port check, with no behaviour change: `src/config/schema.ts`. Move `PORT_PATTERN` and
   `MAX_TCP_PORT` above the URL helpers, and take the test out of `isAllowedHostEntry` into a small
   function, for example `isDecimalPort(s)`: the pattern matches and the number is at most
   `MAX_TCP_PORT`. `isAllowedHostEntry` calls it. Done when `pnpm test -- src/config/config.planner`
   passes.
2. ASCII only: `src/config/schema.ts`. Replace `hasWhitespaceOrControl` with one check that every
   character is in U+0021–U+007E, for example the pattern `^[!-~]*$` without the `m` flag. This is the
   old whitespace and control rule plus the new ASCII rule, so the old helper has no caller left and is
   removed. Done when the N5 and N6 tests and the non-ASCII property pass, and
   `pnpm test -- src/config/config.server-url-keys src/config/config.redirect-url` still passes.
3. Authority rule: `src/config/schema.ts`. Add a function, for example `hasAllowedAuthority(s)`, and
   call it last in `isAllowedUrlText`, after the prefix check, so `//` is known to be there. It works on
   the raw string, never on the parsed URL:
   - authority: the text after the first `//` up to the first `/` or `?`, or to the end;
   - reject when the authority contains `%`;
   - host end: directly after `]` when the authority starts with `[`, else at the first `:`, else the
     end of the authority. Reject a `[` without a `]`;
   - the rest must be empty, or `:` followed by text that `isDecimalPort` accepts.

   Whether the host itself is valid stays with `new URL`, which still runs afterwards. Keep one
   predicate in one `refine` per field, and no transform. Done when only the two N9 message tests in
   the T030 files still fail.
4. Fixed messages and comments: `src/config/schema.ts`. Extend both `refine` messages so that each names
   its whole rule: keep the present text and add ASCII characters only, no `%` in the host, and an
   optional port from 1 to 65535 without a leading zero. They must hold the whole words `ASCII` and
   `port`, and no value from the file. Update the comments on the shared helpers to mention T030. Done
   when `pnpm test -- src/config` passes in full.
5. Full check and hand-off: run `pnpm check`, tick N1–N11 in the task file, write Progress, update
   `docs/STATUS.md`, then `/end-session T030`. Done when `pnpm check` passes and the session's diff holds
   only the files below.

## Files to touch
- `src/config/schema.ts`: shared port check, ASCII check, authority check, two messages, comments.
- `docs/tasks/T030-config-url-port-host.md`: acceptance ticks and Progress.
- `docs/STATUS.md`: current task line.

No other file changes: no test, fixture, SPEC, type or public export.

## Acceptance criteria
"Unit" is `src/config/config.url-port-characters.test.ts`; "property" is
`src/config/config.url-port-characters.properties.test.ts`.
- [ ] N1 port 1–65535 and no port accepted, returned as written: met by step 3, checked by unit and the
      port property.
- [ ] N2 port zero rejected: met by steps 1 and 3, checked by unit and the port property.
- [ ] N3 empty port, leading zero and non-decimal port rejected: met by steps 1 and 3, checked by unit
      and the two port properties.
- [ ] N4 a `:` outside the authority accepted: met by step 3 (authority ends at `/` or `?`), checked by
      unit.
- [ ] N5 non-ASCII in host or port rejected, `xn--` form accepted: met by step 2, checked by unit and
      the non-ASCII property.
- [ ] N6 non-ASCII in path or query rejected, percent-encoded form accepted: met by steps 2 and 3,
      checked by unit and the non-ASCII property.
- [ ] N7 `%` in the authority rejected, in a path accepted: met by step 3, checked by unit and the two
      `%` properties.
- [ ] N8 exactly one issue for several broken rules: met by steps 2 and 3 (one `refine` per field),
      checked by unit.
- [ ] N9 one fixed message per field with `ASCII` and `port`, no value echoed: met by step 4, checked by
      unit.
- [ ] N10 checked with no Enable Banking bank too: met by step 3 (the rule is in the schema), checked by
      unit.
- [ ] N11 example and fixture still load, approved tests unchanged and passing: met by steps 1–4,
      checked by unit, `pnpm test -- src/config` and no test file in the diff.
- [ ] T030 property-test invariants: met by steps 2 and 3, checked by property.

## Risks
- Reading the port from the parsed URL would miss `:`, `:0443` and `:443`, because the parser drops or
  rewrites them [V: task notes, local run, Node 26]. Mitigation: step 3 uses the raw string only; N3
  covers it.
- Splitting an IPv6 literal at its first `:` would reject `https://[::1]`. Mitigation: the `[...]` case
  in step 3; N1 and the port property cover it.
- `isAllowedHostEntry` could change behaviour in step 1. Mitigation: the move is mechanical, and the
  approved planner tests cover the port bounds [L].
- A config that loads today can stop loading: a non-ASCII URL, a `%` in the host, or an odd port. This is
  intended (task D1–D4). The message names the rule; the user of the app writes the `xn--` or
  percent-encoded form instead [U: decision].
- Some ASCII hosts that the parser rewrites, such as a numeric IPv4 shorthand, stay accepted for `https`.
  This is an open SPEC question [?] and out of scope.
- The SPEC status line for T030 still says "draft, awaiting spec gate". The implementer does not edit the
  SPEC; a later status-sync chore can correct it [L].
- 65535 is a format bound that is already in the file, not a rate, limit or tax value, so it needs no
  fact id [L]. No money and no new dependency is involved [V: SPEC section].

## Check commands
- `pnpm check:fast` after each step; `pnpm check` before `/end-session`. Until step 4 is done,
  `check:fast` reports the T030 tests that are still open.
- `pnpm test -- src/config/config.planner` after step 1
- `pnpm test -- src/config/config.url-port-characters` after steps 2, 3 and 4
