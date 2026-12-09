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

- **Phase and state:** implement, done (security round 1 fixes). `pnpm check` exits 0. Blocked on
  the owner for the one blocking security finding (see Next step).
- **Done:**
  - This session (2026-12-09) fixed the two "should" findings from security round 1. Commit:
    "T002: security round 1: no user info in server URL, safe key names in issue paths".
    - `actual.server_url` rejects user info, a query and a fragment (`src/config/schema.ts`).
    - Key names in issue paths go through `safeKey`. A key with unusual characters, or longer than
      64 characters, shows as `<unprintable key>` (`src/config/issues.ts`, `src/facts/issues.ts`).
  - The two nits (permission warning and size cap on the config read) are not done. See Decisions.
  - Approved tests untouched. Test map (from the tests phase):
  - `src/config/config.load.test.ts`: AC1 (example loads), AC2 (not-found, unreadable,
    invalid-json, comments and trailing commas), AC3 (`configPathFromEnv`), AC19
    (`formatConfigIssues`).
  - `src/config/config.schema.test.ts`: AC4–AC9 and AC11–AC18 (several problems, unknown keys,
    version, money, rates, secrets, ids, references, loan, tax, sync, dates and ranges, server URL,
    deep freeze).
  - `src/config/config.messages.test.ts`: AC10 (no input value in any message), example-based and as
    a property.
  - `src/config/config.properties.test.ts`: invariants (parse never throws; valid configs accepted and
    round-trip; any unknown key rejected).
  - `src/config/config.boundaries.test.ts`: AC20 (run time: reads only the given file, no writes;
    static: imports only `src/core/index.ts`, no write calls).
  - `src/config/config.exports.test.ts`: AC21.
  - `src/facts/facts.load.test.ts`: AC1 (the repository's own `data/`), AC2 (file-level issues for
    every loader, all broken files at once), `formatFactsIssues`.
  - `src/facts/facts.schema.test.ts`: AC3–AC9, including two problems in one fact.
  - `src/facts/facts.lookup.test.ts`: AC10–AC12, AC19 for facts.
  - `src/facts/facts.tax-year.test.ts`: AC13–AC16, AC19 for tax years, including two problems in
    one tax leaf.
  - `src/facts/facts.due.test.ts`: AC17, AC18 (golden output strings, exit codes 0, 1 and 2).
  - `src/facts/facts.properties.test.ts`: invariants (parse never throws; `getFact` gives back the
    input; `factOn` uniqueness and gaps; `dueFacts` is monotone and exact; accessors agree with core).
  - `src/facts/facts.boundaries.test.ts`: AC20 (reads only under the data dir, no writes, core-only
    imports), AC21 (no rate, limit or tax literal).
  - `src/facts/facts.exports.test.ts`: AC22.
  - Fixtures: `fixtures/config/valid.json`, `fixtures/facts/data/` (facts, tax 2030 and 2031), all
    `"_synthetic": true`. Helpers in `tests/helpers/`.
- **Next step:** owner: rewrite the absolute local paths in `docs/reviews/T002.md` (review rounds 2
  and 3) as repository-relative paths. This is the blocking security finding, and role sessions may
  not write that file. Then `/security-pass T002` round 2.
- **Failing checks:** none.
- **Files changed:** `src/config/schema.ts`, `src/config/issues.ts`, `src/facts/issues.ts`,
  `docs/tasks/T002-config-facts-loaders.md`, `docs/STATUS.md`.
- `SCOPE:` the review runner should write only repository-relative paths in `docs/reviews/`.
- No TEST-DISPUTE or SPEC-QUESTION is open.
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
- Tests phase (2026-12-09):
  - The implementation existed before the tests, so the "fail first" step could not be shown. No
    stubs were written, because replacing working exports with stubs would delete implementation
    code. All 757 tests pass against the current code [V] (vitest run).
- Implement phase (2026-12-09): with the tests approved, `pnpm check` passes with no code change [V]
  (local run, exit 0).
- Security round 1 fixes (2026-12-09):
  - `actual.server_url` also rejects user info, a query and a fragment, so a credential cannot sit
    inline. This is stricter than SPEC rule "absolute https, http only for localhost"; it adds to the
    rule and does not change it [L]. The SPEC line should say so at the next spec edit.
  - Key names in issue paths go through `safeKey` in both modules: a key is shown as-is only if it
    is at most 64 characters of `[A-Za-z0-9_.-]`, otherwise it becomes `<unprintable key>`. This
    stops forged log lines and pasted values in `path` [L].
  - Not done (nits): file-permission warning and size cap on the config read. Left for the task that
    adds the composition root [L].
  - Blocking finding (absolute local paths in `docs/reviews/T002.md`): the implementer may not write
    that file. The owner or review runner rewrites those lines with repository-relative paths [V]
    (role write list).
