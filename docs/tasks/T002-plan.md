# Plan: T002 Instance-config schema and facts loaders

Inputs: `src/config/SPEC.md` § Instance config and `src/facts/SPEC.md` (spec gate approved 2026-12-08,
commit a085567), `src/config/CLAUDE.md`, `src/facts/CLAUDE.md`, ADR 0001 (stack), ADR 0003 (I/O
boundary), ADR 0006 (public repo, private config). Type `feature`, risk `normal`, `allow_deps: false`
(zod 4.6.7 is already a dependency [V] `package.json`).

The tests phase comes after this plan. The test-writer will put the public signatures in
`src/config/index.ts` / `src/facts/index.ts` (and `types.ts` if used). The implementer keeps those
signatures and adds internal files next to them. As in T001, `index.ts` ends up as type and value
re-exports. No new dependency, and no change to tests, SPEC, `data/` or `scripts/`.

## Facts checked while planning (2026-12-08, local, read-only)

- `data/facts.json` (41 facts) passes every drafted fact rule: keys, id pattern, units, unknown
  triple, null source/checked_on, value parses under its unit, dates, two dated series without
  overlap or mixed units [V] (scripted check).
- `data/tax/2026.json` and `2027.json` fit the drafted `TaxYear` shape: units per key as in the SPEC,
  `NOK` values are safe integers (or `"unknown"` with label `?`), percents are strings, bracket
  thresholds strictly increase, `pending_changes` has `label`/`source`/`changes` [V] (scripted check).
  So F1 needs no `data/` edit.
- Node 26.13.1 strips types natively, but only "erasable" syntax. `src/core/rate.ts` uses a
  constructor parameter property (`constructor(readonly num: bigint, readonly den: bigint)`), and
  strip-only mode rejects it with `ERR_UNSUPPORTED_TYPESCRIPT_SYNTAX` [V] (probe). Node 26 has no
  `--experimental-transform-types` flag, and `stripTypeScriptTypes` accepts only `mode: "strip"` [V]
  (probe). The rest of `src/core` and zod load natively, given a resolve hook that maps relative `.js`
  specifiers to `.ts` (`module.registerHooks`) [V] (probe).
- zod 4.6.7 `z.iso.date()` rejects `2026-02-30` and `2025-02-29` and accepts `2024-02-29` [V] (probe).
- `new Intl.DateTimeFormat("en", { timeZone })` accepts `Europe/Oslo` and `UTC`, rejects
  `Mars/Base`, but also accepts the offset form `+01:00` [V] (probe).

## Steps (at most 7)

1. **Config schema and issue mapping**: `src/config/schema.ts`, `src/config/issues.ts` (new).
   - zod `z.strictObject` at every level. The top level adds optional `_comment` (string) and
     `_synthetic` (`true`). `version: z.literal(1)`.
   - Value schemas, each with a fixed message naming the rule: id `^[a-z0-9][a-z0-9-]*$`. Money is a
     `number` where core `isMoney(x)` holds and x ≥ 0, plus > 0 for `principal_ore` and
     `monthly_payment_ore`. Rate is a string matching `^[0-9]+(\.[0-9]+)?$` and then core
     `parsePercent`. SecretRef is `^secret:[a-z0-9][a-z0-9-]*$`. Date is `z.iso.date()`. Time is
     `^([01][0-9]|2[0-3]):[0-5][0-9]$`. Time zone: see D4. URL: `new URL()` must succeed, with
     protocol `https:`, or `http:` only when the hostname is `localhost`. E-mail is `z.email()`.
     Integer ranges are as in the SPEC. `rate.fact_prefix` uses the fact-id pattern, copied with a
     comment pointing to `src/facts/SPEC.md`, because config may not import facts.
   - `fees_per_payment_ore` defaults to core `ZERO`.
   - `issues.ts` maps zod issues to `ConfigIssue`. The path is rendered as `a.b[1].c`. Each
     `unrecognized_keys` key becomes its own issue, with the key in `path` and the message
     `"unknown key"`. The message comes from a fixed table keyed by issue code or by our own refine
     message, so zod's default text never reaches `message` (D2).
   - Done when `pnpm typecheck` passes.

2. **Config rules, loader and example**: `src/config/rules.ts`, `src/config/load.ts` (new),
   `config/example.json`.
   - `rules.ts` is a defensive pass over the raw parsed JSON. It always runs, even when the schema
     failed (D1). It reports `invalid-schema` for:
     - duplicate ids in `banks`, `accounts`, `loans`;
     - a loan without `monthly_payment_ore` or the full principal/term/start set;
     - `detection` without a matcher;
     - the tax `table`/`percent` pairing (the issue sits at the missing or forbidden field, e.g.
       `tax.table_number`);
     - `sync.times` that are unsorted, duplicated or empty, and duplicate `consent_warn_days`.

     It reports `invalid-reference` for `banks[].profile`, `accounts[].bank` and
     `loans[].detection.from_account`. Each check runs only where the fields it reads have the right
     type. Issues are merged with the schema issues and de-duplicated on (kind, path, message).
   - `load.ts`:
     - `CONFIG_PATH_ENV`.
     - `configPathFromEnv`: unset or `""` gives `not-configured`. There is no default.
     - `loadConfig`: `readFileSync(path, "utf8")` only. `ENOENT` gives `not-found`; any other read
       error (`EISDIR`, `EACCES`, …) gives `unreadable`. A `JSON.parse` failure gives `invalid-json`
       with the fixed message "not valid JSON". V8's message is never used, because it quotes input
       text.
     - `parseConfig` (schema + rules), `formatConfigIssues` (`<file>: <path>: <message>`, path part
       left out when `""`), and a `deepFreeze` used before returning `ok`.
   - `config/example.json`:
     - `loans[].type` becomes `kind` + `amortisation`: loan-001 `kind: "student"`; loan-002
       `kind: "mortgage"`, `amortisation: "annuity"`.
     - `alerts.tax_card_gap_nok: 2000` becomes `tax_card_gap_ore: 200000`.
     - `sync.times_per_day` is dropped.
     - Keep `_synthetic: true`. Update `_comment` to say the schema is in `src/config`.
   - Done when the approved tests under `src/config/` pass.

3. **Fact schema and `parseFacts`/`loadFacts`**: `src/facts/schema.ts` (new, named by the task),
   `src/facts/units.ts`, `src/facts/issues.ts`, `src/facts/load.ts` (new).
   - `units.ts` holds one table `UNIT_PARSERS: Record<FactUnit, (s) => Result>`:
     - percent / percent_per_year: `parsePercent`;
     - factor / months: `parseRate`;
     - days / minutes / fetches_per_day: `^[0-9]+$` and `Number.isSafeInteger`;
     - NOK: `parseMoney`;
     - boolean: `"true"`/`"false"`;
     - date: `z.iso.date()`;
     - text / account_number: any string.

     Load validation and the typed accessors (step 4) both use this table, so an accessor can only
     fail on unit or `unknown`.
   - The fact schema is strict, with all twelve keys required (nullable where the SPEC allows) and
     `source` strict with four keys. Per-fact `superRefine` covers: the unknown triple, the value
     parsing under its unit, null `source`/`checked_on` only with label `?`, `applies_to` requiring
     `applies_from`, and from ≤ to.
   - A cross-fact pass over the items that parsed checks duplicate ids and dated series. Series are
     grouped by the parent id; the pass flags mixed units and overlap after sorting by
     `applies_from`. A previous `applies_to` of null, or one on or after the next start, is an
     overlap; adjacent periods are fine. The issue goes on the later fact's `applies_from` (or
     `unit`).
   - `FactIndex` is a module-private class (frozen array + `Map` by id). `parseFacts` returns it
     deeply frozen. `loadFacts` uses the same file-error mapping as config (copied: the modules may
     not share code). Add `formatFactsIssues`.
   - Done when the facts-schema tests (unknown keys, triple, units, series, file errors, multiple
     issues) pass.

4. **Lookup and typed accessors**: `src/facts/lookup.ts` (new).
   - `UnknownFactError extends Error` with `readonly id` (a field, not a parameter property: see D5).
   - `getFact` and `allFacts`, reading the index.
   - `factOn(prefix, date)`: the series is the facts with id `prefix.<one segment>` and a non-null
     `applies_from`. If there are none, throw. Otherwise return the one with
     `applies_from ≤ date ≤ (applies_to ?? ∞)` (string compare on ISO dates), else `no-period`.
   - `asRate`, `asDecimal`, `asInteger`, `asMoney`, `asBoolean`, `asDate`, `asText`. Each checks
     `value === "unknown"` first (`unknown-value`), then the unit list (`unit-mismatch` with
     `expected`), then `UNIT_PARSERS`.
   - Done when the lookup and accessor tests pass.

5. **Tax-year files and `loadData`**: `src/facts/tax-year.ts` (new), `src/facts/load.ts`.
   - The zod schema follows `TaxYear`. There are leaf schemas per unit: `NOK` is a safe integer
     ≥ 0 or `"unknown"`; `NOK_per_km` is a decimal string through `parseMoney`; `percent` is a string
     through `parsePercent`; `text` is a string. `"unknown"` ⇔ label `?`. Leaves are strict
     `{ value, unit, label, note? }` with the unit fixed per key.
   - Top-level refinements: thresholds in `bracket_tax` (non-empty) strictly increase among the known
     ones, and `proposal` requires `next_check`.
   - The file-name rule lives in `parseTaxYear`: the basename of `file` must be `<year>.json` and
     match `year` (D6).
   - After validation, a build pass walks the object and makes `TaxValue`s with their `path`
     (`bracket_tax[2].rate`). `NOK` goes through core `kroner()`. `pending_changes` is copied as data
     and never applied.
   - Add `loadTaxYear`, `taxYear` (`missing-year`) and `known`.
   - `loadData(dir)` loads `<dir>/facts.json` and every `*.json` in `<dir>/tax/`, in sorted name
     order. It collects the issues of all files and returns them together. A missing `tax/`
     directory is a `not-found` issue (D7). `taxYears` is a read-only `Map` subclass whose `set`,
     `delete` and `clear` throw, and every `TaxYear` is deeply frozen.
   - Done when the tax-year tests pass and `loadData("data")` is `ok` on the repository's own data.

6. **facts:due**: `src/facts/due.ts`, `src/facts/due-main.ts` (new), `src/core/rate.ts` (D5).
   - `dueFacts` takes facts with non-null `next_check ≤ today` and tax years likewise. It sorts by
     `next_check`, then by the id or file string (plain code-unit order). `file` is
     `<dataDir>/tax/<name>`, so with `data` it prints `data/tax/2031.json`.
   - `runFactsDue`:
     - `FACTS_TODAY` undefined: use `now().toISOString().slice(0, 10)`.
     - `FACTS_TODAY` present but not a valid IsoDate (including `""`): write one line to `err` and
       return 2.
     - Load errors: write `formatFactsIssues` lines to `err` and return 1.
     - Otherwise print the exact lines of the current `scripts/facts-due.mjs` and return 0.
   - `due-main.ts` imports only `node:module` statically. It calls `registerHooks` with a resolve
     hook (relative `.js` specifier that fails → retry with `.ts`). It then does
     `await import("./index.js")`, runs `runFactsDue` with `"data"`, `process.env`, `() => new Date()`
     and `process.stdout`/`process.stderr` writers (no `console`, per the lint rule), and sets
     `process.exitCode`. Run it as `node src/facts/due-main.ts`.
   - `src/core/rate.ts`: replace the parameter property in `ExactRate` with two declared
     `readonly num: bigint; readonly den: bigint;` fields assigned in the constructor. The behaviour
     is identical, and the T001 tests must stay green.
   - Done when the `dueFacts`/`runFactsDue` tests pass, and `FACTS_TODAY=2027-01-15 node
     src/facts/due-main.ts` prints the same text as `FACTS_TODAY=2027-01-15 node
     scripts/facts-due.mjs`, with exit 0.

7. **Wire-up and self-checks**: `src/config/index.ts`, `src/facts/index.ts`, task Progress.
   - Both `index.ts` files hold only re-exports, matching the test-writer's signatures.
   - Self-checks:
     - `grep -rnE "from \"\.\./" src/config src/facts`: the only hit is `../core/index.js`.
     - `grep -rnE "writeFile|appendFile|mkdir|rm(Sync)?\(|unlink" src/config src/facts`: no hits.
     - `grep -nE "[0-9]+\.[0-9]+|[0-9]{3,}" src/facts/*.ts src/config/*.ts` (non-test): read each
       hit. Only structural constants (date/time patterns, year range 2000–2100 from the SPEC) are
       allowed, never a rate, limit or tax value.
   - Record D1–D7 and the owner chores in Progress.
   - Done when `pnpm test -- src/config src/facts src/core` is fully green and `pnpm check` passes.

## Files to touch

- `src/config/schema.ts`, `issues.ts`, `rules.ts`, `load.ts` (new): schema, issue mapping,
  raw-input rules, loading.
- `src/config/index.ts`: re-exports only.
- `config/example.json`: the three schema changes above; it stays synthetic.
- `src/facts/schema.ts`, `units.ts`, `issues.ts`, `load.ts`, `lookup.ts`, `tax-year.ts`, `due.ts`,
  `due-main.ts` (new).
- `src/facts/index.ts`: re-exports only.
- `src/core/rate.ts`: parameter property to declared fields (D5), no behaviour change.
- `docs/tasks/T002-config-facts-loaders.md` (Progress) and `docs/STATUS.md`: hand-off.
- Not touched: tests, fixtures, both SPECs and CLAUDE.md files, `data/`, `package.json`,
  `tsconfig.json`, `scripts/`, `.github/`.

## Acceptance criteria

Config (C1–C21) and Facts (F1–F22), numbered in the task file's order. "Tests" means the approved
tests under `src/config/` or `src/facts/`, written after this plan.

- [ ] C1 example loads: step 2, config tests (example load) + `config/example.json` diff
- [ ] C2 not-found / unreadable / invalid-json: step 2, config tests
- [ ] C3 `configPathFromEnv`: step 2, config tests
- [ ] C4 all problems in one error: steps 1–2 (D1), config tests
- [ ] C5 unknown keys, `_comment`/`_synthetic` top level only: step 1, config tests
- [ ] C6 `version`: step 1, config tests
- [ ] C7 money fields: step 1, config tests
- [ ] C8 rate fields, `"5.25"` equals `parsePercent`: step 1, config tests
- [ ] C9 secret refs: step 1, config tests
- [ ] C10 no input values in messages: steps 1–2 (D2), config tests (distinctive values)
- [ ] C11 duplicate and malformed ids: steps 1–2, config tests
- [ ] C12 `invalid-reference`: step 2, config tests
- [ ] C13 loan rules, fee default `ZERO`: steps 1–2, config tests
- [ ] C14 tax withholding rules: step 2, config tests
- [ ] C15 sync rules: steps 1–2 (D4), config tests
- [ ] C16 dates and integer ranges: step 1, config tests
- [ ] C17 `actual.server_url`: step 1, config tests
- [ ] C18 deep freeze: step 2, config tests
- [ ] C19 `formatConfigIssues`: step 2, config tests
- [ ] C20 read-only, imports only core: steps 2 and 7, config tests or `pnpm lint` + step 7 grep
- [ ] C21 exports from `index.ts`: step 7, config tests + `pnpm typecheck`
- [ ] F1 `loadData("data")` ok: step 5, facts tests (verified feasible above [V])
- [ ] F2 file errors, all files at once: steps 3 and 5, facts tests
- [ ] F3 several problems with paths: step 3, facts tests
- [ ] F4 keys, ids, unit, label, status: step 3, facts tests
- [ ] F5 unknown triple: step 3, facts tests
- [ ] F6 value parses under its unit: step 3 (`UNIT_PARSERS`), facts tests
- [ ] F7 null source/checked_on: step 3, facts tests
- [ ] F8 `applies_to`/`applies_from`: step 3, facts tests
- [ ] F9 overlap and mixed units, adjacent ok: step 3, facts tests
- [ ] F10 `getFact`, `UnknownFactError`: step 4, facts tests
- [ ] F11 `factOn`: step 4, facts tests
- [ ] F12 typed accessors: steps 3–4, facts tests
- [ ] F13 2026 `personal_allowance`, 2027 unknown leaves: step 5, facts tests
- [ ] F14 tax-file rejections: step 5 (D6), facts tests
- [ ] F15 `pending_changes` as data: step 5, facts tests
- [ ] F16 `taxYear`: step 5, facts tests
- [ ] F17 `dueFacts`: step 6, facts tests
- [ ] F18 `runFactsDue` golden lines, exit codes: step 6, facts tests + the step 6 side-by-side run
- [ ] F19 deep freeze: steps 3 and 5, facts tests
- [ ] F20 read-only, imports only core: step 7, facts tests or `pnpm lint` + step 7 grep
- [ ] F21 no rate/limit/tax literal, synthetic fixtures: step 7 grep, `pnpm fixtures:check`
- [ ] F22 exports from `index.ts`: step 7, facts tests + `pnpm typecheck`

## Decisions for the plan gate

The SPEC leaves these open. The owner can override any of them at the gate, and none needs a SPEC
change. The test-writer should follow them.

- **D1 All issues, not the first.** Zod skips object refinements when the object already has an
  issue. So the cross-field and cross-reference rules run as a separate pass over the raw JSON, and
  they always run; the results are merged with the schema issues [L].
- **D2 Messages are fixed strings** from our own table. Zod's default messages and V8's JSON error
  text are never used, because both can quote input. Unknown keys appear in `path` only [L].
- **D3 Issue paths** use the form `accounts[1].bank` / `facts[3].applies_to`, with the same
  formatter in both modules (duplicated, since the modules may not import each other) [V] SPEC.
- **D4 Time zone** is valid when `Intl.DateTimeFormat` accepts it and it starts with a letter. This
  rejects offset forms like `+01:00`, which the runtime would otherwise accept [V] (probe).
- **D5 `facts:due` without a build step or new dependency** (resolves the SPEC open question). Run it
  as `node src/facts/due-main.ts`, using Node's native type stripping and a `.js`→`.ts` resolve hook
  registered by the entry itself. This needs one change outside the task's modules: `src/core/rate.ts`
  drops its constructor parameter property, the only non-erasable syntax in the import graph [V]
  (probe). There is no behaviour change, and the T001 tests guard it.

  Alternatives I rejected:
  - a `typescript.transpileModule` load hook: it puts the compiler on the runtime path, and its
    import would sit inside `src/facts`;
  - a `tsc` emit step: a build directory and a new tsconfig.
- **D6 The file-name check is in `parseTaxYear`**, using the basename of `file`, so both entry points
  enforce it. Tests that call `parseTaxYear` directly must pass a `<year>.json` name [L].
- **D7 `loadData` with no `tax/` directory** returns `not-found` (fail closed). Test fixtures for
  `loadData` need a `tax/` directory, which may be empty [L].

Notes for the test-writer (not requirements):
- a smoke test that spawns `node src/facts/due-main.ts` with `FACTS_TODAY` and checks the output and
  exit code would catch any future non-erasable syntax in `src/core` or `src/facts`;
- `loadData` tests need directory fixtures under `fixtures/facts/` with `"_synthetic": true`.

## Risks

- **Size.** About 1,000–1,300 lines across 12 new files, in one implementer session (60 turns) [L].
  Mitigation: each step ends green on its own test files. If the session runs out, the hand-off
  continues at the next step. If the tests phase shows the task is clearly too big, split it at the
  plan gate:
  - T002a config: steps 1–2 plus its part of 7;
  - T002b facts: steps 3–6 plus its part of 7.

  The two halves share no code.
- **Zod output types vs the SPEC types.** `exactOptionalPropertyTypes` and branded `Money`/`Rate`/
  `SecretRef` won't match `z.infer` directly [L]. Mitigation: build the returned objects explicitly
  (or cast once at the boundary after validation) and type the result as the SPEC type.
- **Native type stripping is a Node feature, not a TypeScript guarantee.** New non-erasable syntax
  in `src/core` or `src/facts` (enums, parameter properties, namespaces) would break `facts:due` at
  runtime while typecheck stays green [V] (probe). Mitigation: the smoke test suggested above.
  Owner chore: add `"erasableSyntaxOnly": true` to `tsconfig.json`. The implementer may not edit it.
- **Rewiring `facts:due`** in `package.json`, `scripts/task.mjs` (line 548) and CI
  (`.github/workflows/ci.yml` line 74) is an owner chore after merge. Until then the old script stays
  in use. It does not validate data, so CI does not yet fail closed [V].
- **A frozen `Map` is not frozen by `Object.freeze`.** Mitigation: the read-only `Map` subclass in
  step 5 [L].
- **Structural constants look like literals** (the year range 2000–2100, `payment_day` 1–31, time and
  date patterns). These are SPEC schema bounds, not rates, limits or tax values [L]. Mitigation:
  named constants with a comment pointing to the SPEC.
- **Tests not written yet.** This plan precedes the tests phase, so a test may need a decision D1–D7
  to come out differently. Mitigation: the implementer never edits approved tests. A conflict goes
  to Progress for the owner.

## Check commands

- `pnpm check:fast` after each step, plus the step's `pnpm test -- src/config` or
  `pnpm test -- src/facts`.
- Step 6: `pnpm test -- src/core` (rate.ts change), and the side-by-side `facts:due` run.
- `pnpm check` before `/end-session`.
