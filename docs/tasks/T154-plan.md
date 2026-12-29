# Plan: T154 Config: settings of the SB1 route

Source: `src/config/SPEC.md` § SB1 route options, § Validation rules (T154), § Acceptance criteria › SB1 route options (T154) and
§ Invariants (T154). Approved tests, frozen: `src/config/config.sb1-route.test.ts`, `src/config/config.sb1-route-types.test.ts`,
`src/config/config.sb1-route.properties.test.ts`, and the two edits of SO1 in `src/config/config.enable-banking-types.test.ts` and
`src/config/config.enable-banking.test.ts`.

State at plan time [V] (local run, 2026-12-29): 157 tests in 5 files fail. 148 are in the three new T154 files (139, 1 and 8). The other 9
are B11 and B14 of `src/actual-sync`, which fail in the AI sandbox only (`docs/STATUS.md`). `pnpm typecheck` passes. The types and the
export of `Sb1Config` are already there, from the tests phase.

## Steps (at most 7)
1. Schema: `src/config/schema.ts`. Done when `pnpm typecheck` passes and, in `pnpm exec vitest run src/config`, only tests on `bank_key` on
   an `enable-banking` bank (SO10, SO11, properties) and the two SO2 tests still fail.
   - Move the `redirect_url` schema out of `enableBanking` into one constant, `redirectUrl`, with its two messages unchanged, and use it in
     both sections. Then SO8 (same text for both routes) holds by construction.
   - Add `const sb1 = z.strictObject({...})` after `enableBanking`: `redirect_url: redirectUrl`, and the existing helper `int(min, max, message)`
     for `max_retries` 0 to 10, `retry_backoff_ms` 0 to 60000, `max_pages` 1 to 1000 and `request_timeout_ms` 1 to 600000. Give the four
     upper limits names, with a comment that they are technical limits of the app (SPEC), not facts. One fixed message per field.
   - In `adapters`, add `sb1: sb1.exactOptional()`. Leave the integers of `enableBanking` without an upper limit.
   - Add `BANK_KEY_PATTERN = /^[A-Za-z0-9._-]{1,64}$/` (no flags), and in `bank` the field `bank_key`: a string with that pattern and a
     fixed message, `.exactOptional()`. No trimming, no default, no `nullable`.
2. Rule across fields: `src/config/rules.ts`. Done when only the two SO2 tests still fail in `src/config`.
   - In the loop over `banks`, in the branch for `enable-banking`: when `has(bank, "bank_key")`, whatever its value, add `invalid-schema` at
     `${base}.bank_key` with the message "not allowed when adapter is not sb1".
   - This message must differ from the message on the form in step 1: `dedupeIssues` merges issues with the same path and message, and
     SO10 asks for two issues.
   - Add no rule for a missing or unknown `adapter`, for an `sb1` bank without the new fields, or for `adapters.sb1` without an `sb1` bank.
3. Example config: `config/example.json`. Done when `pnpm exec vitest run src/config src/planner-web` is green.
   - Add `"bank_key": "bank-x"` to `banks[0]`, and `adapters.sb1` with the five values of `S` after `enable_banking`. Change nothing else.
4. Full check: no further files. Done when every part of `pnpm check` passes, except B11 and B14 of `src/actual-sync` in the sandbox.
   - `check` stops at the first failing part, so B11 and B14 stop it at `pnpm test`. Run the remaining parts separately and report each
     result (see Check commands).
   - Confirm with `git diff 9e5ff79` that this phase changed no test, helper, fixture or SPEC, and with `git diff main` that the two older
     test files have only the edits of SO1.

## Files to touch
- `src/config/schema.ts`: shared `redirectUrl`, the section `sb1`, the field `bank_key`.
- `src/config/rules.ts`: `bank_key` refused on an `enable-banking` bank.
- `config/example.json`: the new synthetic values.
- `docs/tasks/T154-config-sb1-route-settings.md` (Progress) and `docs/STATUS.md` at `/end-session`.

Not touched: `src/config/types.ts` and `src/config/index.ts` (done in the tests phase), `src/config/load.ts` (it returns `banks` and
`adapters` whole and freezes them), `src/config/issues.ts`, `fixtures/config/valid.json`, every test and helper, every SPEC, and
everything outside `src/config` except the example.

## Acceptance criteria
- [ ] SO1 Only the two named approved tests change: done in the tests phase, kept by steps 1 to 4, checked by the `git diff` commands of
      step 4 and the two files themselves.
- [ ] SO2 The example has the new values and loads: met by steps 1 and 3, checked by `src/config/config.sb1-route.test.ts`.
- [ ] SO3 Both parts are optional and nothing is filled in: met by step 1 (`exactOptional`), checked by the same file.
- [ ] SO4 The two sections stand beside each other: met by step 1 and the existing rule for `enable_banking`, checked by the same file.
- [ ] SO5 Missing, extra and misspelled keys: met by step 1 (strict objects), checked by the same file.
- [ ] SO6 Limits of the four integers: met by step 1 (`int`), checked by the same file.
- [ ] SO7 Accepted redirect URLs, returned as written: met by step 1 (`redirectUrl`), checked by the same file.
- [ ] SO8 Rejected redirect URLs, same message as the other route: met by step 1 (`redirectUrl`), checked by the same file.
- [ ] SO9 Form of `bank_key`: met by step 1, checked by the same file.
- [ ] SO10 `bank_key` with another adapter: met by steps 1 and 2, checked by the same file.
- [ ] SO11 All problems together, no value in a message: met by steps 1 and 2 (fixed messages), checked by the same file.
- [ ] SO12 Types, freezing and properties: met by steps 1 and 2, checked by `src/config/config.sb1-route-types.test.ts`,
      `src/config/config.sb1-route.properties.test.ts` and `pnpm typecheck`.

## Risks
- Security, the redirect address: the bank sends the user back to it with the code of a login. A second copy of the URL rule could become
  weaker than the first. So one shared constant, and no new URL check. SO7, SO8 and a property test check it.
- Security, `bank_key` may later stand in an address: the pattern must hold for the whole string. Without the `m` flag, `$` does not match
  before a final line break in JavaScript [L]; SO9 tests that case.
- Security, a value in a message: only fixed strings, never the key or the URL. SO11 checks it.
- Moving `redirect_url` could change the Enable Banking route. Its approved tests (`config.enable-banking*`, `config.redirect-url*`,
  `config.url-port-characters*`) must stay green after step 1.
- A number above the safe integers can break two checks of `int`. Both have the same message, so `dedupeIssues` leaves one issue, as for
  `step_timeout_ms` [L]. SO6 checks it.
- The strict schema refuses the new keys in the example until step 1 is done, so step 3 comes after it.
- Other tests read the example. The proof run of the tests phase found none that fails [L]; step 4 shows it. If another approved test fails,
  stop and report it (SO1).

## Open questions
None

## Check commands
- `pnpm check:fast` after each step; `pnpm exec vitest run src/config` for this module only (about 5 seconds). `pnpm test -- <file>` runs
  the whole suite [V] (local run), so use `pnpm exec vitest run <file>` for one file.
- `pnpm check` before `/end-session`. When B11 and B14 stop it, run the parts after `pnpm test` in parallel, in one go: `pnpm test:tools`,
  `pnpm test:golden`, `pnpm fixtures:check`, `pnpm secrets:scan` and `pnpm public:check`.
