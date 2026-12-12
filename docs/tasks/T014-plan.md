# Plan: T014 Config schema for planner options

Spec: `src/config/SPEC.md` §Public API (`PlannerConfig`, `SavingsTargetConfig`, `PlannerWebConfig`),
§Validation rules ("Planner options (T014)"), §Acceptance criteria `#planner-options` (PL1–PL14),
§Invariants (T014 property invariants), §Synthetic examples, §Config options. Approved tests:
`src/config/config.planner.test.ts`, `src/config/config.planner.properties.test.ts`,
`src/config/config.planner-types.test.ts`. Other tests to fix: the existing T002/T009/T003/T010/T011
config tests and `src/tax/withholding.card.test.ts`. They fail today only because the shared fixture
now has `planner` and `planner_web`.

Design (follows the split from T002, T010 and T011): each field's own shape rules go in the zod schema
(`schema.ts`). Rules that need another field (`planner` required by `planner_web`) or the whole list
(repeated hosts) go in `rules.ts`. `rules.ts` always runs over the raw input, so every problem is
reported together (PL11). Messages are fixed strings that name the rule and never quote a value
(PL12). The types in `src/config/types.ts` and the exports in `index.ts` already match §Public API
(added in the tests phase), so they do not change.

## Steps (at most 7)

1. `planner` shape: `src/config/schema.ts`.
   - `percentShare`: the existing `rate` schema plus a refinement
     `compareRates(r, HUNDRED_PERCENT) <= 0`, with a fixed message ("percent must be from 0 to 100").
     `HUNDRED_PERCENT` is built once from `parsePercent("100")` and named as a SPEC range bound on a
     share. It is not a fact (SPEC D3). The existing regex already rejects `"-1"`, `""` and `"abc"`,
     and the string type rejects `10` and `null`.
   - `savings = z.discriminatedUnion("kind", [z.strictObject({ kind: z.literal("amount"),
     monthly_ore: money }), z.strictObject({ kind: z.literal("percent"), percent: percentShare })],
     { error: "savings.kind must be amount or percent" })`, the same pattern as `loanRate`. zod
     reports a missing or bad discriminator at `[kind]`, so it shows as `planner.savings.kind` [V:
     `node_modules/zod/v4/core/schemas.js`, version 4.6.7, read 2026-12-12]. A non-object input is
     reported at `planner.savings`. A missing branch field is reported at its own path. A forbidden
     field (for example `monthly_ore` under `percent`) is an unknown key of the strict branch, and
     `fromZodIssues` already reports it at `planner.savings.monthly_ore` (or `.percent`).
   - `planner = z.strictObject({ savings, past_spending_months: int(1, undefined,
     "past_spending_months must be an integer ≥ 1").default(DEFAULT_PAST_SPENDING_MONTHS) })`, with
     `DEFAULT_PAST_SPENDING_MONTHS = 6` as a named SPEC default.
   Done when `pnpm typecheck` passes and the PL3 to PL6 field cases are ready to run once step 2
   adds `planner` to the root schema.
2. `planner_web` shape and the host grammar: `src/config/schema.ts`.
   - `isAllowedHostEntry(s)`: a pure function. Split at `:`, allowing at most one. Host:
     1 to 253 characters, labels split on `.`, each label matching
     `^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$`, so 1 to 63 characters, with no edge `-`, no empty label
     and no trailing dot. If every label is all digits, the host must be IPv4: exactly 4 parts, each
     matching `^(0|[1-9][0-9]{0,2})$` and ≤ 255. Optional port: `^[1-9][0-9]{0,4}$` and ≤ 65535.
     The pattern already rejects upper case, a scheme, a path, a query, a fragment, user info,
     whitespace, `[`/`]` (IPv6) and `""`. The numbers 63, 253, 255 and 65535 are named
     protocol-grammar constants from the SPEC, not rates, limits or tax values.
   - `plannerWeb = z.strictObject({ port: int(1024, 65535, …).default(8790), allowed_hosts:
     z.array(z.string(…).refine(isAllowedHostEntry, { error: "allowed_hosts entries must be a
     lower-case host or host:port" }), { error: "allowed_hosts must be a list" }).default(() => []),
     session_idle_minutes: int(1, 1440, …).default(30), cookie_secure: z.boolean({ error: "must be
     true or false" }).default(false), baseline_path_ref: secretRef })`. Every bound and default is
     a named constant beside the existing SPEC bounds (`MIN_PLANNER_PORT`, `DEFAULT_PLANNER_PORT`,
     and so on). Each message is fixed.
   - Add `planner: planner.exactOptional()` and `planner_web: plannerWeb.exactOptional()` to
     `configSchema`.
   Done when `pnpm typecheck` passes and the PL3 to PL10 field cases in
   `config.planner.test.ts` pass, apart from the cross-field ones in step 3.
3. Cross-field rules: `src/config/rules.ts`. Add a "Planner options (T014)" block to `checkRules`.
   Every issue is `invalid-schema`:
   - if `has(input, "planner_web")` and `!has(input, "planner")`: issue at `planner`, "required when
     planner_web is present";
   - if `planner_web` is an object and its `allowed_hosts` is an array: for each string entry seen
     before, an issue at `planner_web.allowed_hosts[i]`, "allowed_hosts entries must be unique".
     Only strings are compared; other types are left to the schema. Build the path with `childPath`.
     The existing `checkUnique` reports only at the list path, so this needs a small per-index loop.
   Done when PL2 (page config without `planner`), the PL9 repeat case and PL11 pass.
4. Loader: `src/config/load.ts`. Add `planner` and `planner_web` to the returned `InstanceConfig`
   only when the parse has them, using a conditional spread
   (`...(d.planner === undefined ? {} : { planner: d.planner })`). That way the key is absent rather
   than `undefined`, as PL2 and `exactOptionalPropertyTypes` require. `deepFreeze` already freezes
   them (PL13). Narrow `savings` with no cast; the union output already has the
   `SavingsTargetConfig` shape. Done when PL1 for the fixture, PL2, PL7 (defaults), PL13 and the
   property file pass, and `pnpm typecheck` passes.
5. Example config: `config/example.json`. Add the SPEC's planner example: `"planner": {"savings":
   {"kind": "percent", "percent": "10"}, "past_spending_months": 6}` and `"planner_web": {"port":
   8790, "allowed_hosts": ["planner.example"], "session_idle_minutes": 30, "cookie_secure": false,
   "baseline_path_ref": "secret:planner-baseline-path"}`. Synthetic values only. Done when PL1 for
   `example.json` passes and `pnpm fixtures:check` passes.
6. Full run: `pnpm test -- src/config`, `pnpm test -- src/tax`, then `pnpm check`. Done when all
   T014 tests pass, the T002/T009/T003/T010/T011 config tests and
   `src/tax/withholding.card.test.ts` pass unchanged with the updated fixture, and `pnpm check` passes
   (types, lint, format, golden, fixtures, secrets, public:check).

## Files to touch

- `src/config/schema.ts`: `percentShare`, `savings` union, `planner`, `isAllowedHostEntry`,
  `plannerWeb`, both added to `configSchema`; named bound and default constants.
- `src/config/rules.ts`: `planner` required with `planner_web`; per-index repeat check on
  `allowed_hosts`.
- `src/config/load.ts`: return `planner` and `planner_web` when present.
- `config/example.json`: the synthetic planner example.
- `docs/tasks/T014-config-planner-options.md` (Progress) and `docs/STATUS.md` at hand-off.

No test file, fixture, SPEC, `types.ts` or `index.ts` is changed.

## Acceptance criteria

- [ ] PL1 example and fixture load, values unchanged, percent equal by `rateEquals`: steps 1, 2, 4,
      5; `config.planner.test.ts` (PL1).
- [ ] PL2 neither section gives no keys; `planner` alone loads; page config without `planner`
      fails at `planner`: steps 2, 3, 4; `config.planner.test.ts` (PL2), properties test (removal
      invariant).
- [ ] PL3 savings kind and field pairing, each at its own path: step 1; `config.planner.test.ts` (PL3).
- [ ] PL4 `monthly_ore` bounds and types: step 1 (existing `money`); `config.planner.test.ts` (PL4).
- [ ] PL5 `percent` 0–100 string: step 1; `config.planner.test.ts` (PL5), properties test.
- [ ] PL6 `past_spending_months` default 6 and bounds: steps 1, 4; `config.planner.test.ts` (PL6).
- [ ] PL7 `planner_web` defaults and `baseline_path_ref`: steps 2, 4; `config.planner.test.ts` (PL7),
      properties test (defaults invariant).
- [ ] PL8 `port`, `session_idle_minutes`, `cookie_secure` bounds and types: step 2;
      `config.planner.test.ts` (PL8).
- [ ] PL9 host grammar, repeats, not-a-list: steps 2, 3; `config.planner.test.ts` (PL9), properties
      test (grammar oracle, upper-case invariant).
- [ ] PL10 unknown keys in `planner`, `planner.savings`, `planner_web`: steps 1, 2 (strict objects);
      `config.planner.test.ts` (PL10).
- [ ] PL11 problems reported together: steps 2, 3; `config.planner.test.ts` (PL11).
- [ ] PL12 no value in any message: steps 1–3 (fixed messages only); `config.planner.test.ts` (PL12).
- [ ] PL13 returned sections frozen: step 4; `config.planner.test.ts` (PL13).
- [ ] PL14 exports and `InstanceConfig` types: already in place, checked in step 6;
      `config.planner-types.test.ts`.
- [ ] Existing config tests and `src/tax/withholding.card.test.ts` pass with the updated fixture:
      steps 1–4, 6; `pnpm test -- src/config`, `pnpm test -- src/tax`.

## Risks

- Default values shared between parses would make `deepFreeze` freeze a shared `[]`. In zod 4.6.7,
  `.default(value)` returns `shallowClone(value)` and a function default is called on each parse
  [V: `node_modules/zod/v4/classic/schemas.js`, read 2026-12-12]. The plan still uses
  `.default(() => [])` so the intent is clear.
- PL12 needs at least nine issues from one config, including a bad `percent` and a forbidden
  `monthly_ore` in the same `savings`. A strict object in zod v4 reports unknown keys next to field
  issues [L]. If the union stops at the first problem, the implementer checks the count and,
  if needed, moves the pairing into `rules.ts`, the way `tax.withholding` is done (loose shape in the
  schema, presence checks in rules) [L].
- The union-level `error` message also covers a non-object `savings` ("savings.kind must be amount
  or percent" at `planner.savings`). Tests check only the path and the absence of values, so this
  passes. An error function by issue code can give a clearer message for `invalid_type` [L].
- `planner_web` present but not an object (for example `null`): step 3 still reports a missing
  `planner`, because `has` treats `null` as present, and the schema reports the type. The SPEC
  defines "page config" by presence [U: decision, plan phase]. No test covers a non-object
  `planner_web` without `planner`.
- Duplicate issues at one path (for example a repeated entry that is also invalid): both may appear
  with different messages. Tests accept "at least" an issue at the path, and `dedupeIssues` removes
  exact repeats [L].
- The port, minute and host-grammar bounds, `100` for the share and the defaults are SPEC bounds,
  not rates, limits or tax values. They are named constants, like `MAX_PAYMENT_DAY` [V: SPEC §Open
  questions, T014 bullet]. `src/planner-web` has no code yet, so nothing is duplicated. When T007's
  implementation adds its own constants, the two must agree [L].
- No dependency is added. `compareRates` and `parsePercent` come from `src/core/index.ts`, which
  config may import [V: `src/config/CLAUDE.md`].

## Check commands

- `pnpm check:fast` after each step; `pnpm test -- src/config` after steps 2–5.
- `pnpm check` before /end-session.
