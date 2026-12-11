# Plan: T011 Config schema for Enable Banking adapter options

Spec: `src/config/SPEC.md` §Validation rules ("Enable Banking options (T011)"), §Acceptance criteria
`#enable-banking-options` (E1–E12), §Invariants (T011 property invariants), §Synthetic examples,
§Config options. Approved tests: `src/config/config.enable-banking.test.ts`,
`src/config/config.enable-banking.properties.test.ts`, `src/config/config.enable-banking-types.test.ts`,
plus the existing T002/T009/T010 config tests and `src/tax/withholding.card.test.ts`, which fail today
only because the shared fixture carries the new keys.

Design (follows the existing split, plan D1 of T002): per-field shape rules go in the zod schema
(`schema.ts`); rules that depend on another field (`adapter`, which banks name a profile) go in
`rules.ts`, which always runs over the raw input so every problem is reported together (E9). All
messages are fixed strings that name the rule and never quote a value (E10).

## Steps (at most 7)

1. Schema shapes: `src/config/schema.ts`. Add
   - `aspsp = z.strictObject({ name: nonEmpty("aspsp.name"), country: string matching
     /^[A-Z]{2}$/ })` with a fixed message ("country must be two upper-case letters"), and
     `aspsp: aspsp.exactOptional()` on `bank`;
   - `balance_type: nonEmpty("balance_type").exactOptional()` on `profile`;
   - `enableBanking = z.strictObject({ redirect_url, max_retries: int(0, …), retry_backoff_ms:
     int(0, …), max_pages: int(1, …), request_timeout_ms: int(1, …) })`, each with a fixed message
     naming the field and bound, the same `int` helper T010 uses (safe integers, no upper bound);
   - `adapters = z.strictObject({ enable_banking: enableBanking.exactOptional() })` and
     `adapters: adapters.exactOptional()` on `configSchema`.
   `redirect_url`: a string, refined by a new `isAllowedRedirectUrl(s)`. It rejects any `#` in the
   raw string (so a bare trailing `#`, which `URL.hash` reports as "", is also rejected), parses
   with `new URL`, requires empty `username` and `password`, and allows a query string. The
   protocol/host part (https, or http only for `localhost`) is factored out of
   `isAllowedServerUrl` into a shared helper so both use the same rule; `isAllowedServerUrl` keeps
   rejecting query and fragment exactly as now. Done when `pnpm typecheck` passes and E3–E6
   per-field cases (except "required/forbidden" ones) pass.
2. Cross-field rules: `src/config/rules.ts`, a new "Enable Banking options (T011)" block in
   `checkRules`, all `invalid-schema`:
   - for each bank with `adapter === "enable-banking"`: no `aspsp` → issue at `banks[i].aspsp`
     ("required when adapter is enable-banking"); `profile === null` → issue at `banks[i].profile`
     ("must not be null when adapter is enable-banking"); a string profile is added to a `Set` of
     EB profile ids;
   - for each bank with `adapter === "sb1"` and `aspsp` present (`has`) → issue at `banks[i].aspsp`
     ("not allowed when adapter is not enable-banking");
   - if any EB bank exists and `adapters` is absent, or is an object without `enable_banking` →
     issue at `adapters.enable_banking` ("required when a bank uses enable-banking"). A non-object
     `adapters` is left to the schema;
   - for each id in the EB profile set that is a key of an object `profiles`, whose value is an
     object without `balance_type` (`has`) → one issue at `profiles.<id>.balance_type`. The set
     gives "exactly once" (E8); a missing profile stays only `invalid-reference` (E7).
   A wrong-typed field is never checked here (the schema reports it), matching the existing rules.
   Done when E2, E6 (required/forbidden), E7, E8 and E9 pass.
3. Loader: `src/config/load.ts`. Add `adapters: d.adapters ?? {}` to the returned `InstanceConfig`
   (a fresh object per call, deep-frozen with the rest). Done when E2's "returned `adapters` equals
   `{}`" and E11 (frozen `adapters`, `enable_banking`, each `aspsp`) pass.
4. Types: `src/config/types.ts`. Add `readonly adapters: AdaptersConfig` to `InstanceConfig` (after
   `ingest`, as in §Public API) and drop the stub note on `AdaptersConfig` about the field being left
   out. No change to `index.ts` (exports already present). Done when
   `src/config/config.enable-banking-types.test.ts` passes in full and `pnpm typecheck` passes.
5. Example config: `config/example.json`. Add `aspsp: {"name": "Example Bank", "country": "NO"}` to
   the `enable-banking` bank `bank-b`, `"balance_type": "ITAV"` to `example-card-profile`, and the
   SPEC's synthetic `adapters.enable_banking` section (`redirect_url:
   "https://app.example/consent/callback"`, `max_retries: 2`, `retry_backoff_ms: 1000`,
   `max_pages: 50`, `request_timeout_ms: 10000`). Synthetic values only. Done when E1 for
   `example.json` passes and `pnpm fixtures:check` passes.
6. Full run: `pnpm test -- src/config` and `pnpm test -- src/tax`, then `pnpm check`. Done when all
   T011 tests, the T002/T009/T010 config tests (including the owner-approved AC12 setup change) and
   `src/tax/withholding.card.test.ts` pass, and `pnpm check` is green (types, lint, golden, fixtures,
   secrets, public:check).

## Files to touch

- `src/config/schema.ts`: `aspsp`, `balance_type`, `adapters.enable_banking` shapes; redirect-URL
  check; shared https/localhost helper.
- `src/config/rules.ts`: EB cross-field rules (aspsp required/forbidden, EB profile non-null,
  `adapters.enable_banking` required, `balance_type` required once per EB profile).
- `src/config/load.ts`: return `adapters` (`{}` by default).
- `src/config/types.ts`: `InstanceConfig.adapters: AdaptersConfig`; remove stub note.
- `config/example.json`: synthetic EB fields.
- `docs/tasks/T011-config-enable-banking.md` (Progress) and `docs/STATUS.md` at hand-off.

No test file, fixture or SPEC is changed.

## Acceptance criteria

- [ ] E1 example and fixture load with the new fields, returned unchanged: steps 1, 3, 5; checked by
      `src/config/config.enable-banking.test.ts` (E1).
- [ ] E2 `adapters.enable_banking` required iff an EB bank exists; `adapters` defaults to `{}`:
      steps 1, 2, 3; `config.enable-banking.test.ts` (E2), properties test (removal invariant).
- [ ] E3 each of the five fields required; unknown keys in `adapters`, `enable_banking`, `aspsp`
      rejected at their path: step 1 (strict objects, required fields); `config.enable-banking.test.ts` (E3).
- [ ] E4 integer bounds and type rejections at each field's path: step 1; `config.enable-banking.test.ts` (E4).
- [ ] E5 `redirect_url` accept/reject list: step 1; `config.enable-banking.test.ts` (E5).
- [ ] E6 `aspsp` required/forbidden at `banks[i].aspsp`, `name`/`country` format at their own path,
      missing fields at their own path: steps 1, 2; `config.enable-banking.test.ts` (E6), properties
      test (sb1→EB switch).
- [ ] E7 EB `profile: null` rejected; sb1 `profile: null` loads; missing profile stays
      `invalid-reference`: step 2; `config.enable-banking.test.ts` (E7), `config.schema.test.ts` (AC12).
- [ ] E8 `balance_type` required once per EB-named profile, optional otherwise, format checks:
      steps 1, 2; `config.enable-banking.test.ts` (E8), properties test.
- [ ] E9 the three new problems reported together: step 2 (rules run over raw input alongside the
      schema); `config.enable-banking.test.ts` (E9).
- [ ] E10 no message contains a value from the new fields: steps 1, 2 (fixed messages only);
      `config.enable-banking.test.ts` (E10).
- [ ] E11 `adapters`, `adapters.enable_banking` and each `aspsp` frozen: step 3;
      `config.enable-banking.test.ts` (E11).
- [ ] E12 exports and `InstanceConfig.adapters` / `BankConfig.aspsp` / `BankProfile.balance_type`
      types: step 4; `src/config/config.enable-banking-types.test.ts`.
- [ ] Existing T002/T009/T010 config tests and `src/tax/withholding.card.test.ts` pass with the
      updated fixture: steps 1–4, 6; `pnpm test -- src/config`, `pnpm test -- src/tax`.

## Risks

- A bare trailing `#` (`https://app.example/cb#`) gives an empty `URL.hash`, so a hash check alone
  would let it through; the SPEC says "the string must not contain `#`". Mitigation: check the raw
  string, not only `URL.hash` (step 1). [V] (checked in the local Node runtime, 2026-12-11:
  `new URL("https://app.example/cb#").hash` is `""`.)
- Duplicate issues at the same path from schema and rules (for example EB bank with `aspsp: 5`):
  rules only check presence (`has`), and the schema reports the type, with different messages; both
  may appear. Tests accept "at least" an issue at the path, and `dedupeIssues` removes exact repeats.
  [L]
- `adapters: null` or a non-object: the schema reports `adapters`; rules must not also claim
  `adapters.enable_banking` is missing for a non-object, or must at least not crash. Mitigation:
  rules report the missing section only when `adapters` is absent or an object (step 2). [L]
- Zod's `.default({})` might share one object between calls, and deepFreeze would then freeze a
  shared default. Mitigation: use `exactOptional()` in the schema and `?? {}` in the loader, which
  builds a fresh object per parse (step 3). [L]
- Adding the required `InstanceConfig.adapters` could break other code that builds an
  `InstanceConfig` literal. Search found only `load.ts` (fixed in step 3) and
  `tests/helpers/config.ts`, which only reads a result. [V] (grep on this branch, 2026-12-11)
- No rate, limit or tax value is added: the integer lower bounds (0, 1) and the country pattern are
  schema bounds from the SPEC, as with T010's bounds, not facts. No dependency is added.
- T005's field names may still change at its spec gate; this SPEC then follows them in a new task
  [L] (task file, Decisions).

## Check commands

- `pnpm check:fast` after each step; `pnpm test -- src/config` after steps 2–5.
- `pnpm check` before /end-session.
