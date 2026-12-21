# Plan: T060 Actual sync: config fields for work folder, account mapping and run settings

Source: `src/config/SPEC.md` § Actual sync options, § Validation rules (T060), § Acceptance criteria ›
Actual sync options (T060) and § Invariants (T060). Approved tests: `src/config/config.actual-sync.test.ts`,
`src/config/config.actual-sync-types.test.ts`, `src/config/config.actual-sync.properties.test.ts`, and the
`ACTUAL_FIELDS` change in `src/config/config.server-url-keys.properties.test.ts`. They are frozen.

State at plan time [V] (`pnpm test`, 2026-12-21): 872 tests in 38 files fail, all because
`fixtures/config/valid.json` now has `accounts[0].actual` and three new `actual` keys that the strict
schema reports as "unknown key". The implementation below makes them pass; no other module changes.

## Steps (at most 7)
1. Types: `src/config/types.ts`. Done when `ActualConfig.max_deletes_per_account`, `work_dir` and
   `step_timeout_ms` are required and readonly, and the T060 stub comment is gone.
   - `encryption_password_ref?: SecretRef` and `AccountConfig.actual?: AccountActualConfig` stay optional,
     as the stubs already have them. `AccountActualConfig` and its export in `index.ts` are already right.
   - `pnpm typecheck` fails after this step alone (the loader's `d.actual` lacks the fields); step 2 fixes it.
2. Schema fields: `src/config/schema.ts`. Done when the fixture parses through `configSchema` and
   `pnpm typecheck` passes.
   - New `accountActual = z.strictObject({ account_id: nonEmpty("account_id"), start_date: isoDate }, { error:
     "actual must be an object with account_id and start_date" })`; `account` gets
     `actual: accountActual.exactOptional()`. `exactOptional` keeps an absent `actual` absent (AS2).
     Strict object gives `accounts[i].actual.note` for an extra key and per-key paths for `{}` (AS3).
   - `actual` gets `max_deletes_per_account: z.int(...).min(0)` (safe integer, no upper bound; reuse the
     `int(0, undefined, msg)` helper), `step_timeout_ms: int(1, MAX_STEP_TIMEOUT_MS, msg)`,
     `encryption_password_ref: secretRef.exactOptional()` and `work_dir` (step 3).
   - `MAX_STEP_TIMEOUT_MS = 2147483647` is a named constant with a comment: a SPEC range bound (the largest
     timer delay, `src/actual-sync/SPEC.md` § Library process), not a rate, limit or tax value, the same
     kind as `MAX_TCP_PORT`. No fact is added (task decision, [U: decision]).
   - Fixed messages that name the rule and hold no value, e.g. "max_deletes_per_account must be a safe
     integer ≥ 0", "step_timeout_ms must be an integer from 1 to 2147483647" (AS10).
3. Work directory rule: `src/config/schema.ts`. Done when AS7 and AS8 pass.
   - `isAllowedWorkDir(s)`: non-empty, starts with `/`, reuse `isAbsoluteNoDotDot` for the `..` segment
     rule, no `*`, no `\s` match, no code unit in U+0000–U+001F or U+007F–U+009F.
   - One `z.string({ error }).refine(isAllowedWorkDir, { error })`, so a value breaking several rules, a
     non-string and a missing value each give exactly one issue at `actual.work_dir` (AS8). No transform:
     the value is returned as written (AS7, invariant 2).
   - Write the control-character test as a code-unit range check (`charCodeAt` loop) or a `\u`-escaped
     class; if lint's `no-control-regex` objects, use the loop rather than a lint disable.
4. Each Actual account once: `src/config/rules.ts`. Done when AS4 and invariant 4 pass.
   - In `checkRules`, over `items(input, "accounts")`: read `actual.account_id` only when `actual` is an
     object and `account_id` is a non-empty string (valid by the schema row); keep a `Set`; on a repeat add
     `invalid-schema` at `accounts[i].actual.account_id` (`childPath`) with a fixed message such as
     "each Actual account may be mapped by one account only". Exact string compare, no trim or case fold;
     the first use is not reported; `""` repeats give no rule issue (the schema reports them).
5. Example config: `config/example.json`. Done when both AS1 example tests pass and `pnpm finance:demo`'s
   loader path (`parseConfig` of the example in `src/planner-web/demo.ts`) still accepts it.
   - `actual` gets `max_deletes_per_account` 10, `work_dir` `"/run/example-app/actual"`,
     `encryption_password_ref` `"secret:actual-encryption-password"`, `step_timeout_ms` 60000.
   - `acc-001` and `acc-003` get `actual` mappings with ids such as `"example-actual-account-1"` and
     `"example-actual-account-2"` and a `start_date` such as `"2026-01-01"`; `acc-002` stays unmapped.
     All values are synthetic. The `_comment` may mention the new fields generically.
6. Full check and leak review: no files beyond the above. Done when `pnpm check` passes.
   - Confirm AS10 (no value in any message or `formatConfigIssues` line), AS11 (`Object.isFrozen` on
     `accounts[0].actual` comes from the existing `deepFreeze`; no loader change needed [V]) and AS12.
   - Confirm `src/actual-sync/push.types.test.ts` (`AccountConfig` assignable to `PushAccountConfig`) and the
     other modules' fixture-based tests (tax, loans, planner-web) pass unchanged.

## Files to touch
- `src/config/types.ts`: three `ActualConfig` fields become required; stub comment removed.
- `src/config/schema.ts`: `accountActual` object, `account.actual`, four `actual` fields, work-dir predicate,
  `MAX_STEP_TIMEOUT_MS` constant.
- `src/config/rules.ts`: repeated `account_id` check.
- `config/example.json`: four `actual` fields and mappings on two of three accounts (synthetic).
- `docs/tasks/T060-actual-sync-config-fields.md` (Progress) and `docs/STATUS.md` at `/end-session`.

Not touched: `src/config/load.ts` (`d.actual` and `d.accounts` already pass through, and `deepFreeze`
freezes nested objects), `src/config/index.ts` (already exports `AccountActualConfig`), `issues.ts`,
`fixtures/`, every test file, every SPEC.

## Acceptance criteria
- [ ] AS1 Fixture and example load; approved config and actual-sync tests pass unchanged: met by steps 2, 5
      and 6, checked by `src/config/config.actual-sync.test.ts` (AS1 block) and `pnpm check`.
- [ ] AS2 Mapping accepted, absent `actual` key stays absent, any non-empty id returned unchanged: met by
      step 2, checked by `src/config/config.actual-sync.test.ts`.
- [ ] AS3 Mapping rejected at the stated paths: met by step 2, checked by `src/config/config.actual-sync.test.ts`.
- [ ] AS4 Each Actual account once: met by step 4, checked by `src/config/config.actual-sync.test.ts`.
- [ ] AS5 `max_deletes_per_account` range and types: met by step 2, checked by `src/config/config.actual-sync.test.ts`.
- [ ] AS6 `step_timeout_ms` range and types: met by step 2, checked by `src/config/config.actual-sync.test.ts`.
- [ ] AS7 `work_dir` accepted values returned exactly: met by step 3, checked by `src/config/config.actual-sync.test.ts`.
- [ ] AS8 `work_dir` rejected values, exactly one issue each: met by step 3, checked by
      `src/config/config.actual-sync.test.ts`.
- [ ] AS9 `encryption_password_ref` optional `SecretRef`: met by step 2, checked by
      `src/config/config.actual-sync.test.ts`.
- [ ] AS10 All issues together, no value in messages: met by steps 2–4 (fixed messages), checked by
      `src/config/config.actual-sync.test.ts`.
- [ ] AS11 Types and freezing: met by step 1 (and the existing `deepFreeze`), checked by
      `src/config/config.actual-sync-types.test.ts` and `pnpm typecheck`.
- [ ] AS12 Property tests for the six T060 invariants: met by steps 2–4, checked by
      `src/config/config.actual-sync.properties.test.ts`.

## Risks
- `z.int()` range: AS5 needs 9007199254740992 rejected. zod 4's `z.int()` accepts only safe integers [L]
  (the existing `int` helper already relies on it for other `≥ 0` fields). If not, add
  `.max(Number.MAX_SAFE_INTEGER)`; that is a language bound, not a fact.
- Lint on control-character regexes (`no-control-regex`) [L]: use a code-unit loop instead of a disable
  comment (step 3).
- `\s` and U+0085: JavaScript's `\s` does not match U+0085 [V] (ECMAScript WhiteSpace/LineTerminator
  sets); the U+007F–U+009F range check covers it, so both checks are needed (AS8).
- Duplicate check on invalid input: `rules.ts` runs on the raw JSON even when the schema failed, so it must
  type-check `actual` and `account_id` itself and skip `""` (AS4's last case, AS10).
- A zod default message could echo a value. Every new schema node gets an explicit fixed `error`, and
  `fixedMessage` covers the rest [V] (`src/config/issues.ts`); AS10 checks it.
- Other modules load `fixtures/config/valid.json` or `config/example.json` (tax, loans, planner-web demo)
  [V]; they fail today only because of the unknown keys and should pass after step 2. Step 6 confirms.
- Security: `work_dir` file-system checks (exists, mode 0700, outside the repository, real path) stay at run
  time in `openWorkFolder` (T052) and the client, as the SPEC says; config reads no other file [V] (SPEC
  § Validation rules (T060), "No other rule").

## Open questions
None

## Check commands
- `pnpm check:fast` after each step; `pnpm test -- src/config/config.actual-sync` for the T060 files.
- `pnpm check` before `/end-session`.
