# Plan: T162 Config: the settings of the mail server for alerts

Source: `src/config/SPEC.md` § Alert mail server (MS1 to MS12) and its tests, which are frozen. The type `MailServerConfig`, the field `alerts.mail_server` and the export are there already.
Missing are the schema of the object, one rule in `rules.ts` and the object in the example. `load.ts` needs no change: it returns `alerts` as parsed and freezes it with everything inside.

## Steps (at most 7)
1. The object in the schema: `src/config/schema.ts`. Done when `pnpm typecheck` passes and, in the three new test files, only the two MS2 tests and tests that expect the issue of step 2 still fail.
   - Constants, with a comment that they are technical limits of the app and the protocols (SPEC § Alert mail server, T162), not rates, limits or tax values: the longest address 254, the lowest port 1, and patterns for `user`
     (`!` to `~`, 1 to 254 characters) and for the part of `from` before the `@` (the SPEC's list, 1 to 64 characters). Reuse `MAX_TCP_PORT`, `MAX_HOST_LENGTH`, `LABEL_PATTERN` and `ALL_DIGITS_PATTERN`.
   - A function for a mail host name: at most 253 characters, at least two labels, every label matches `LABEL_PATTERN`, and the last is not only digits. Do not change or reuse `isAllowedHostEntry`: it allows one label, a port and
     an IPv4 address.
   - A function for a sender address: at most 254 characters, exactly one `@`, the pattern before it, and after it a mail host name once only `[A-Z]` are made lower case. Do not call `toLowerCase` on the whole text: it turns
     U+212A into `k`.
   - A strict object `mailServer` above `alerts`, with the five fields, all required, and the message "mail_server must be an object with host, port, user, from and password_ref". Each field has one fixed message, the same for a
     wrong type and a wrong form. `host`, `user` and `from` use one check each, `port` the helper `int`, and `password_ref` the existing `secretRef`.
   - In `alerts`: `mail_server: mailServer.exactOptional()`, with no default. A short comment there: `null` and `{}` are rejected, never read as "no mail server".
2. A secret of its own: `src/config/rules.ts`. Done when all tests in `src/config` pass, except the two MS2 tests.
   - Beside the rule for the backup key: when `alerts` and `alerts.mail_server` are objects and `password_ref` is a string that matches `SECRET_REF_PATTERN`, compare it with the other references: `credentials_ref` of every bank,
     `actual.budget_ref`, `actual.api_key_ref`, `actual.encryption_password_ref`, `store.path_ref`, `store.key_ref`, `backup.key_ref` and `planner_web.baseline_path_ref`. Read each only when its section is an object.
   - When at least one is equal, add exactly one `invalid-schema` issue at `alerts.mail_server.password_ref`, with the fixed message "password_ref must name a secret that no other field names". The message names no reference.
   - Leave the rule for the backup key as it is: with all three equal, both rules give their issue (MS9).
3. The example: `config/example.json`. Done when all tests in `src/config` pass.
   - Add `mail_server` to `alerts`, with exactly the five values of `V` in the task file. No `_comment` in the object, because unknown keys are rejected.
4. Full check: no further files. Done when every part of `pnpm check` passes, except the known sandbox failures under Risks.
   - `git diff --stat 9a7b4ef -- src tests fixtures config` names only `src/config/schema.ts`, `src/config/rules.ts` and `config/example.json`.

## Files to touch
- `src/config/schema.ts`: constants, two functions, the object `mailServer`, one field in `alerts`.
- `src/config/rules.ts`: one check.
- `config/example.json`: the object `alerts.mail_server`, synthetic values only.
- `docs/tasks/T162-config-mail-server-settings.md` (Progress, Decisions) and `docs/STATUS.md` at `/end-session`.

Not touched: `src/config/types.ts`, `index.ts`, `load.ts`, any SPEC, any test, helper or fixture, `src/alerts`, `docs/runbooks/install-linux.md`, `data/`, `package.json`.

## Acceptance criteria
- [ ] MS1 No approved test, helper or fixture changes: kept by step 4, checked by its `git diff` and by `pnpm test`.
- [ ] MS2 The example has the object and loads: met by steps 1 and 3, checked by `config.mail-server.test.ts`.
- [ ] MS3 Absent and present: met by step 1, checked by `config.mail-server.test.ts`.
- [ ] MS4 `host`: met by step 1, checked by `config.mail-server.test.ts`.
- [ ] MS5 `port`: met by step 1, checked by `config.mail-server.test.ts`.
- [ ] MS6 `user`: met by step 1, checked by `config.mail-server.test.ts`.
- [ ] MS7 `from`: met by step 1, checked by `config.mail-server.test.ts`.
- [ ] MS8 `password_ref` is a reference: met by step 1, checked by `config.mail-server.test.ts`.
- [ ] MS9 A secret of its own: met by step 2, checked by `config.mail-server.test.ts`.
- [ ] MS10 Keys and kind: met by step 1, checked by `config.mail-server.test.ts`.
- [ ] MS11 No other rule, and no values in a text: met by steps 1 and 2, checked by `config.mail-server.test.ts`.
- [ ] MS12 Types, freezing and properties: the types are there already, the rest is met by steps 1 and 2, checked by `config.mail-server-types.test.ts` and `config.mail-server.properties.test.ts`.

## Risks
- Two issues for one wrong value: `dedupeIssues` merges issues only when the message is the same too, so each field needs its one message. `z.int` can report both no safe integer and too large [V] (read in `schema.ts` and `issues.ts`).
  MS5 checks it with 9007199254740992 and 465.5.
- A reference that is forgotten in step 2 would let a key of the app be sent to the mail server. MS9 and a property test check each of the nine. A new reference field in a later task has to be added to the list: say so in the comment
  above the check.
- A line break in `host`, `user` or `from` could reach the mail protocol. The patterns are anchored at both ends and have no `m` flag, so `$` does not match before a last line break in JavaScript [V] (tried in the plan phase). MS4, MS6, MS7 and a property test
  check it.
- A value in a message: every message is a fixed text, and an unknown key goes through `safeKey` as before [V]. MS11 checks it.
- Other tests, the demo and the deployment test read `config/example.json`. The new object is optional and no reader uses it, so nothing else should change [L]. Step 4 runs them all.
- Before any code, the new tests have 214 failures, and the other config tests pass (2340) [V] (run in the plan phase). Outside `src/config`, only B11 and B14 fail (9 tests, in `src/actual-sync/create-client.offline-budget.test.ts` and
  `create-client.download.test.ts`), as `docs/STATUS.md` says of the AI sandbox [V]. Report them as such; no other failure is expected.
- `pnpm check` joins its parts with `&&`, so in the sandbox it stops at B11 and B14 and does not reach the parts after the tests [V] (read in `package.json`). Run every part by itself.
- `docs/STATUS.md` has 60 lines [V]. Change lines at `/end-session`, do not add any.

## Open questions
None

## Check commands
- After each step, at the same time: `pnpm exec vitest run src/config` (about 6 s [V]) and `pnpm typecheck`.
- After step 3: `pnpm check:fast`.
- Before `/end-session`: every part of `pnpm check`, in groups that run at the same time. First `pnpm typecheck`, `pnpm lint`, `pnpm format:check`, `pnpm fixtures:check`, `pnpm secrets:scan` and `pnpm public:check`; then `pnpm test`,
  `pnpm test:tools` and `pnpm test:golden`.
