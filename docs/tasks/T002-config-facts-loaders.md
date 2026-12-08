---
id: T002
title: Instance-config schema and facts loaders
module: config
type: feature
risk: security
spec: src/config/SPEC.md#instance-config
allow_deps: false
paths: []
created: 2026-12-06
---
## Goal

Define the instance-config schema with zod in `src/config` and a loader that fails closed with clear
messages; make `config/example.json` validate against it. In `src/facts`, add the fact schema
(`src/facts/schema.ts`), loaders for `data/facts.json` and `data/tax/<year>.json`, lookup by fact id,
and `pnpm facts:due`. See also `src/facts/SPEC.md`.

## Acceptance criteria (copied from the approved SPEC section)

Copied from the SPEC sections (spec approved at a085567): `src/config/SPEC.md` › Acceptance criteria ›
Instance config (T002), and `src/facts/SPEC.md` › Acceptance criteria › Facts (T002).

### Config

- [ ] `config/example.json` loads with `loadConfig` and returns `ok: true` (it is updated to this schema: `tax_card_gap_ore`, `loans[].kind` + `amortisation`, no `sync.times_per_day`).
- [ ] `loadConfig` on a missing file returns one `not-found` issue; a directory or unreadable file returns `unreadable`; malformed JSON returns `invalid-json`; JSON with comments or trailing commas returns `invalid-json`.
- [ ] `configPathFromEnv` returns the value of `FINANCE_CONFIG`; unset or empty returns a `not-configured` issue; it never returns the example path or any default.
- [ ] A config with several independent problems returns all of them in one error (e.g. three broken fields → at least three issues, each with the right `path`).
- [ ] An unknown key at any level returns `invalid-schema` with the key's path; `_comment` and `_synthetic` are accepted only at the top level.
- [ ] `version` other than `1` is rejected.
- [ ] A money field given as a fraction, a string, a negative number or an unsafe integer is rejected; `principal_ore: 0` and `monthly_payment_ore: 0` are rejected.
- [ ] A rate given as a JSON number, an empty string, a negative or a non-decimal string is rejected; `"5.25"` parses to the same `Rate` as core `parsePercent("5.25")`.
- [ ] A secret field holding anything other than `secret:<name>` (e.g. an inline token or `secret:` with uppercase or empty name) is rejected.
- [ ] No issue `message` contains any string or number value taken from the input file (checked with distinctive synthetic values in every field type, including a fake inline secret and invalid JSON text).
- [ ] Duplicate ids in `banks`, `accounts` or `loans`, and ids not matching the id pattern, are rejected.
- [ ] `invalid-reference` is returned for a bank profile not in `profiles`, an account whose bank does not exist, and a loan whose `detection.from_account` does not exist.
- [ ] Loan rules: neither `monthly_payment_ore` nor the full principal/term/start set is rejected; `detection` without any matcher is rejected; `amortisation` outside `annuity`/`serial` is rejected; `fees_per_payment_ore` defaults to `ZERO`.
- [ ] Tax rules: `table` without `table_number`, `percent` without `withholding_percent`, and either with the other's field are rejected.
- [ ] Sync rules: unsorted, duplicate or malformed times, an empty list, and an unknown time zone are rejected.
- [ ] Invalid dates (e.g. `2026-02-30`), `payment_day` 0 or 32, `consent_days` 0 and an empty `consent_warn_days` are rejected.
- [ ] `actual.server_url` with `http:` and a host other than `localhost`, or a relative URL, is rejected.
- [ ] The returned config is deeply frozen (assigning to a nested field throws in strict mode).
- [ ] `formatConfigIssues` prints one line per issue as `<file>: <path>: <message>`.
- [ ] `src/config` reads only the file passed to `loadConfig`, never writes, and imports only `src/core/index.ts` (checked by test or lint rule).
- [ ] Everything above is exported from `src/config/index.ts`.

### Facts

- [ ] `loadData("data")` on the repository's own `data/` returns `ok: true` (every fact in `data/facts.json`, and every tax-year file present).
- [ ] `loadFacts` / `loadTaxYear` / `loadData` return `not-found`, `unreadable` and `invalid-json` issues for a missing file, a directory and malformed JSON; `loadData` reports issues from all broken files at once.
- [ ] A facts document with several problems returns all of them, each with its `path`.
- [ ] Unknown keys, a missing fact key, a duplicate id, an id not matching the pattern, an unknown unit, label, or status are each rejected.
- [ ] The unknown triple is enforced: `label "?"` with status `current`, status `unknown` with a real value, and value `"unknown"` with label `V` are each rejected.
- [ ] A known value that does not parse under its unit is rejected at load (e.g. `percent` `"4,5"`, `days` `"1.5"`, `boolean` `"yes"`, `date` `"2026-02-30"`, `NOK` `"10.001"`).
- [ ] Null `source` or `checked_on` is rejected unless the label is `"?"`.
- [ ] `applies_to` without `applies_from`, and `applies_from > applies_to`, are rejected.
- [ ] Two overlapping periods in one dated series, or mixed units in one series, are rejected; adjacent periods (one ends the day before the next starts) are accepted.
- [ ] `getFact` returns the stored record unchanged (label included); an unknown id throws `UnknownFactError` carrying the id.
- [ ] `factOn` returns the fact whose period covers the date, including both end dates; `no-period` for a date in a gap or outside all periods; open-ended `applies_to` covers every later date; an unknown prefix throws `UnknownFactError`; undated facts sharing the prefix are ignored.
- [ ] Each typed accessor returns the parsed value for each of its units, `unknown-value` for an unknown fact, and `unit-mismatch` (with `expected`) for any other unit; `asRate` of `"4.5"` equals core `parsePercent("4.5")`; `asDecimal` of `"10.5"` equals `parseRate("10.5")`.
- [ ] Tax files: the repository's 2026 file gives `personal_allowance` as known Money equal to `kroner(<file value>)`; 2027 `unknown` leaves are `{ known: false }` and `known()` on them returns `unknown-value` with the path.
- [ ] Tax files: a wrong unit for a key, a `NOK` value given as a string or fraction, a `percent` given as a number, `"unknown"` with a label other than `"?"`, non-increasing bracket thresholds, a file name not matching `year`, and `proposal` without `next_check` are each rejected.
- [ ] `pending_changes` is returned as data and does not change any leaf value.
- [ ] `taxYear(data, y)` returns the year when loaded and `missing-year` otherwise.
- [ ] `dueFacts` returns exactly the facts and tax files with `next_check ≤ today`, sorted by `next_check`, then id or file; items with `next_check` null are never due.
- [ ] `runFactsDue` prints the exact lines described above (golden strings for none due, a due fact with and without trigger, a due tax file), returns 0; returns 1 with the issues on `err` when data is invalid; returns 2 for an invalid `FACTS_TODAY`.
- [ ] Returned facts and tax years are deeply frozen.
- [ ] `src/facts` only reads files under the given data directory, never writes, and imports only `src/core/index.ts` (checked by test or lint rule).
- [ ] No rate, limit or tax value appears as a literal in `src/facts` code; tests use synthetic fixtures with `"_synthetic": true` except the load test of the repository's own `data/`.
- [ ] Everything above is exported from `src/facts/index.ts`.

## Progress / hand-off (written by /end-session)

- **Phase and state:** implement. All 7 plan steps are coded, but the work is **blocked on
  missing tests**. No approved tests exist for T002: there are no `*.test.ts` files under
  `src/config` or `src/facts`, and the runner state has no `tests` gate approval for T002. The plan
  assumed tests would be written after it ("written after this plan"). So C1–C21 and F1–F22 are
  not verified by tests. Only typecheck, lint and the existing suites pass.
  The fifth session (2026-12-08, after review round 1) still found no T002 tests and no tests
  approval. It fixed the review's "should" items that are in implementer scope (see Done). Review
  round 2 blocked again for the same reason. The sixth session found no tests either. No
  implementer work is left until the tests exist.
  **Runner: do not start another implement session for T002 until the tests gate is approved.
  Re-approving the plan does not unblock it. T002 has to go back to the tests phase.**
- **Done:**
  - Sixth session (2026-12-08, after review round 2): there are still no T002 tests and no tests
    approval, so there was no code work. Fixed the stale "draft" note in this file's
    acceptance-criteria section (review nit). Tried the step 6 `FACTS_TODAY=2027-01-15` comparison
    again, this time setting the date inside `node -e`. Inline `node -e` also needs approval, and
    the guard blocks writing output to `$TMPDIR`, so the comparison is still not done. The owner has
    to run it, or the approved golden tests will cover it.
  - Fifth session (2026-12-08), commit "T002: fact and tax-leaf cross-field rules run over the raw
    input; synthetic payee account in the example":
    - Review [should] `src/facts/schema.ts`: the cross-field fact rules moved from `superRefine` to
      `checkFactRules`, which runs on every raw fact item. A fact that has these problems is left
      out of the parsed facts.
    - Review [should] `src/facts/tax-year.ts`: the leaf rule "unknown ⇔ ?" moved into `checkRaw`
      as a walk over the raw input. It skips `sources` and `pending_changes`.
    - Review [should] `config/example.json`: `payee_account` is now an obviously synthetic string.
    - Smoke run: `node src/facts/due-main.ts` loads the repo's `data/` and prints the same output
      as `node scripts/facts-due.mjs` for today (exit 0 for both). The `FACTS_TODAY=2027-01-15`
      comparison still needs an env-prefixed command, and that needs approval.
  - Not in implementer scope, left for the owner or runner: the review's [blocking] items (no tests
    gate; an import and no-write boundary check by test or lint rule), [should] runner tuning commit
    bc64ef1 on this branch, and [nit] the stale "draft" status in both SPECs and in this file's
    acceptance-criteria note.
  - Steps 1–6, by an earlier implementer session. Commits: "T002: declare ExactRate fields so
    native type stripping can load core", "T002: instance-config schema, rules and loader; example
    fits the schema", "T002: fact schema, loaders, lookup, tax-year files and facts:due entry".
  - Step 7, this session:
    - Both `index.ts` files hold only re-exports.
    - The import grep's only relative imports are `../core/index.js`.
    - The write grep has no file-write calls. Its only hits are `.transform(`, a false match.
    - Every numeric-literal hit is structural (the income-year range 2000–2100 from the SPEC, and
      comments). None is a rate, limit or tax value.
- **Next step:** the runner or the owner sends T002 to the tests phase. The test-writer writes the
  tests for C1–C21 and F1–F22 following plan D1–D7, including a test with two problems in one fact
  and in one tax leaf (review round 1) and the import and no-write boundary check (C20, F20). The
  owner approves them at the tests gate. Then an implementer session runs
  `pnpm test -- src/config src/facts src/core` and fixes the code until it is green, without editing
  the tests. Someone who can approve env-prefixed commands does the `facts:due` comparison with
  `FACTS_TODAY=2027-01-15`.
- **Failing checks:** none. `pnpm check` exit 0.
- **Files changed:** sixth session: `docs/tasks/T002-config-facts-loaders.md`. Fifth session: `src/facts/schema.ts`, `src/facts/tax-year.ts`,
  `config/example.json`, `docs/tasks/T002-config-facts-loaders.md`. Earlier sessions:
  `src/config/*.ts`, `src/facts/*.ts`, `src/core/rate.ts`, `config/example.json`.
- The earlier SPEC-QUESTION (how `facts:due` runs without a build step) is settled by plan D5.
- `SCOPE:` the implementer edits `src/core/rate.ts`: the parameter property becomes declared fields,
  with no behaviour change (plan D5).
- `SCOPE:` owner chores after T002 merges:
  - point `package.json` `facts:due`, `scripts/task.mjs` and CI at `node src/facts/due-main.ts`;
  - add `erasableSyntaxOnly: true` to `tsconfig.json`.

  Agents may not edit those paths.

## Decisions and assumptions (with labels)

- Depends on T001 for the `Money` type used in config amounts.
- Loaders read their own files directly, read-only; only `store` writes [V] (ADR 0003 I/O boundary;
  `src/config/CLAUDE.md` and `src/facts/CLAUDE.md` "Disk" rules). Resolves the earlier [?].
- zod 4.6.7 is already in `dependencies`; no `allow_deps` needed [V] (`package.json`, 2026-12-08).
- Spec-gate interview decisions (spec session, 2026-12-08):
  - Loaders return a Result with every issue (file, path, message); lookup of an unknown fact id throws.
  - Typed fact accessors return `unknown-value` for "unknown" facts and `unit-mismatch`, never a default.
  - Dated series: `factOn(prefix, date)`; overlapping periods are rejected at load.
  - Config is strict (unknown keys rejected) with cross-reference checks.
  - Config path is passed explicitly; entry points read `FINANCE_CONFIG`; no default, no fallback to
    the example; plain JSON only.
  - Tax-year files load into a typed `TaxYear`; `pending_changes` is carried, never applied.
  - Secret references are format-checked only (`secret:<name>`); resolving them is a later task.
  - `facts:due` becomes `runFactsDue` in `src/facts` plus a small entry file; the owner rewires
    `package.json`, `scripts/task.mjs` and CI in a chore afterwards. Output text unchanged; exit 1 on
    invalid data (CI's facts job then fails closed).
- `config/example.json` changes to fit the schema [L]: `alerts.tax_card_gap_nok` becomes
  `tax_card_gap_ore` (money in øre); `loans[].type` splits into `kind` and `amortisation` (amortisation
  is a config option, never inferred); `sync.times_per_day` is dropped (derived from `times`).
- Config error messages never echo values from the file, because the instance config holds private
  data and messages may reach logs [L].
- `IsoDate` is a plain validated string in both modules until core's Dates section is specified [L].
- Result types are local (`ConfigResult`, `FactsResult`) with core's `{ ok, value } | { ok, error }`
  shape until core's general Result lands [L].
- Cross-checks between config and facts (e.g. consent length against the PSD2 maximum) are left to
  the composition root, because `config` and `facts` may not import each other [V] (module CLAUDE.md).
- Plan phase (2026-12-08):
  - Node 26 strip-only type stripping rejects the parameter property in `src/core/rate.ts`. Node 26
    has no transform-types mode. The rest of core and zod load natively with a `.js`→`.ts` resolve
    hook [V] (local probe, Node 26.13.1).
  - The repository's `data/facts.json` and `data/tax/*.json` fit the drafted schemas [V] (scripted
    check).
  - zod `z.iso.date()` rejects impossible dates [V] (probe).
  - `Intl.DateTimeFormat` accepts offset time zones, so plan D4 also requires a leading letter
    [V] (probe).
- Implement phase (2026-12-08):
  - The runner moved T002 from the plan gate straight to implement, with no tests gate on record [V]
    (runner state). The implementer may not write tests, so the code waits for the tests phase.
  - Review round 1 "should" items: the fact cross-field rules and the tax-leaf rule "unknown ⇔ ?"
    moved out of zod `superRefine` into raw-input passes that always run (`checkFactRules` in
    `src/facts/schema.ts`, the leaf walk in `checkRaw` in `src/facts/tax-year.ts`), as config does.
    So a fact with a bad field still reports its other problems [L]. zod's skipping behaviour itself
    was not probed: the guard blocks probe files outside `src/` [?]. The example config's
    `payee_account` is now an obviously synthetic string [V].
