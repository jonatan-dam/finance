# Plan: T068 Ingest: aggregator route and import of a stored response

Source: `src/ingest/SPEC.md` § Import of a stored response, § Aggregator route, § Stored records, and § Acceptance
criteria › Schedule (F11, F17, F23, F25, F29 to F36). Approved tests, frozen: `src/ingest/route.test.ts`, the five
`src/ingest/import-stored*.test.ts` files, and the two changed lists in `src/ingest/dedup.boundaries.test.ts` and
`src/ingest/dedup.amounts.test.ts`.

State at plan time [V] (local run, 2026-12-22): in `src/ingest` 174 tests fail and 571 pass. All 174 are in the six new
files: `createEnableBankingRoute` is a stub in `src/ingest/index.ts`, and `src/ingest/import-stored.ts` does not exist.
`pnpm typecheck` and `pnpm lint` pass. The types are in place, `ImportOutcome` included.

## Steps (at most 7)
1. Route: `src/ingest/route.ts` (new), `src/ingest/index.ts`. Done when `route.test.ts` passes.
   - When the route is made: throw `RangeError` with a fixed text when two links share an account id or a `uid`. Keep the
     links in a `Map` by account id, and compute `rules` once with `ingestRules`.
   - `fetchAccount` is `async`. Without a link: `invalid-response` for both parts and no call. Else one call of
     `fetchAccounts` with a list of that one link and the given window.
   - If the adapter rejects or throws, throw a new `Error` with a fixed text and no `cause` (F35).
   - Anything but exactly one result with the same `accountId` gives `invalid-response` for both parts.
   - Success: build `{ window, pages }` and the body anew, so the account id is left out. One function maps an `EbError`:
     `rate-limited` (with its seconds) and `consent-expired` are passed on, all else is `failed` with only `kind`.
   - The two parsers call the adapter's functions with the profile. They return the `kind` as error, and `leftOut` is
     the length of `skipped`. They do not look at the links.
   - In `index.ts`, replace the stub with a re-export, and remove the imports and `eslint-disable` lines it needed. The
     import of the adapter's index in `route.ts` needs the same one-line `no-restricted-imports` exception (see Risks).
2. Shared checks: `src/ingest/shape.ts` (new), `src/ingest/stored-records.ts`, `src/ingest/schedule.ts`. Done when
   `stored-records.test.ts` and the `schedule.*.test.ts` files still pass.
   - Move `isObject` and the check of "exactly these keys, each with a valid value" to `shape.ts`, as one generic
     function that takes a table of checks. `storedRecords` uses it with its table as it is.
   - In `stored-records.ts`, split off an internal function that checks a list of documents for one account and gives the
     records, or null when one is not valid. `storedRecords` calls it and behaves as before. The import needs it because
     `storedRecords` does not return the revision.
   - In `schedule.ts`, only add `export` to `TIME_SHAPE`. Export none of these names from `index.ts`.
3. Checks on read: `src/ingest/stored-checks.ts` (new). Done when `pnpm typecheck` passes; step 4 tests it.
   - State: a table typed by the keys of `FetchState`, as in `stored-records.ts`, so a missing key is a type error. Then
     the rules between fields: `lastAttempt` null exactly when `attempts` is 0, `countThatDay` from 1 to `attempts`,
     `raws` strictly ascending with numbers from 1 to `attempts`, each pointer null or a number in `raws`.
   - `pausedUntil`: refuse an invalid `Date` before calling `toISOString()`, which throws for one. Then the text must
     equal that form.
   - Raw response: takes the `day` of the entry in `raws`. Check the whole document whichever pointer names it. The
     check that the named part is not null is made per part, in step 4 (see Open questions, 1).
4. One try of the import: `src/ingest/import-stored.ts` (new). Done when `import-stored.test.ts`,
   `import-stored.state.test.ts`, `import-stored.failures.test.ts` and `import-stored.properties.test.ts` pass.
   - Wrap every store call in one helper that turns a rejection into the error `storage`.
   - Read the state. An error gives `storage` for both parts. Revision 0 gives `none` for both. A state that is not valid
     gives `stored-invalid` for both.
   - Read each named raw response once, also when both pointers name it. `not-found` gives `raw-missing`, any other
     error `storage`, for the parts that name it.
   - Transactions: parse, compare `batch.accountId`, read the records, compare their revision with the state's **before**
     checking the documents, check them, then `planImport(records, batch, route.rules, today)`. Use only the `kind` of an
     `IngestError`. Take `importedTo` from the stored `window.to`, not from the batch.
   - Balance: parse, compare `accountId`, save it for the raw response's `day`.
   - Run the parsers and the plan inside `try`/`catch`; a throw gives `unexpected`, and the error is not read.
   - Commit once, with the state's revision and the changes of the parts that succeeded. Without such a part, do not
     commit. The new state is a copy of the old one with only the named fields replaced. A commit error gives `storage`
     for the parts in the commit; the other parts keep their own code.
5. Conflicts: `src/ingest/import-stored.ts`. Done when `import-stored.conflicts.test.ts` passes.
   - Loop over at most 3 tries (a named constant). `revision-conflict` from the commit, or records at another revision,
     ends the try, and everything is read again.
   - Remember both pointers of the first try. In a later try, a part whose pointer differs is `none`, also when it was
     null at first and is set now, and its pointer is written back unchanged.
   - After the third conflict, each part that is not `none` in that try is `conflict`, also one that failed otherwise.
6. Full check: no further files. Done when every part of `pnpm check` passes, except the sandbox-only failures in Risks.
   - Format only the module: `pnpm exec biome format --write src/ingest`.
   - Confirm with `git diff --name-only` that no test, fixture, helper or SPEC changed.

## Files to touch
- `src/ingest/route.ts` (new): `createEnableBankingRoute`.
- `src/ingest/shape.ts` (new): `isObject` and the generic check of keys and values, moved from `stored-records.ts`.
- `src/ingest/stored-checks.ts` (new): the checks of a stored state and a stored raw response.
- `src/ingest/import-stored.ts` (new): `importStored`.
- `src/ingest/stored-records.ts`: uses `shape.ts`; its check of a list is a function of its own. Same behaviour.
- `src/ingest/schedule.ts`: `TIME_SHAPE` is exported inside the module; no other change.
- `src/ingest/index.ts`: a re-export in place of the stub.
- `docs/tasks/T068-ingest-import-run-route.md` (Progress) and `docs/STATUS.md` at `/end-session`.

Not touched: `src/ingest/types.ts` (done in the tests phase), `src/ingest/plan.ts`, `src/ingest/apply.ts`,
`src/ingest/keys.ts`, `src/ingest/rules.ts`, `src/ingest/validate.ts`, `src/ingest/dates.ts`, `src/store`, `src/config`,
`src/adapters`, `data/`, `eslint.config.js`, every test, fixture, helper and SPEC.

## Acceptance criteria
- [ ] F23 The route for each `EbError` kind, link and answer: met by step 1, checked by `src/ingest/route.test.ts`.
- [ ] F29 Records, events, balance and state in one commit: met by step 4, checked by `src/ingest/import-stored.test.ts`
      and `src/ingest/import-stored.properties.test.ts`.
- [ ] F30 Null pointers, and pointers to two responses: met by step 4, checked by `src/ingest/import-stored.test.ts`.
- [ ] F11 The same data again, and balances per day: met by step 4, checked by `src/ingest/import-stored.test.ts`.
- [ ] F17 One part fails, or both: met by step 4, checked by `src/ingest/import-stored.failures.test.ts`.
- [ ] F31 A state that is not valid: met by steps 2 to 4, checked by `src/ingest/import-stored.state.test.ts`.
- [ ] F32 A raw response or record that is not valid or missing: met by steps 2 to 4, checked by
      `src/ingest/import-stored.failures.test.ts`.
- [ ] F33 Conflicts: met by step 5, checked by `src/ingest/import-stored.conflicts.test.ts`.
- [ ] F34 Store errors and rejections: met by step 4, checked by `src/ingest/import-stored.failures.test.ts`.
- [ ] F35 No marker in an outcome, error or message, and no `console`: met by steps 1 and 4, checked by
      `src/ingest/route.test.ts`, `src/ingest/import-stored.failures.test.ts` and `src/ingest/dedup.boundaries.test.ts`.
- [ ] F36 Exports: met by step 1, checked by `src/ingest/dedup.boundaries.test.ts`, `src/ingest/dedup.amounts.test.ts`,
      `src/ingest/route.test.ts` and `pnpm typecheck`.
- [ ] F25 (the part of this task) Examples A1 to A5 and I1 to I9; the boundary test of D18: met by steps 1 and 4,
      checked by `src/ingest/route.test.ts`, `src/ingest/import-stored.test.ts`, `src/ingest/dedup.boundaries.test.ts`
      and `pnpm fixtures:check`.

## Risks
- Security, bank text in an outcome: a code is passed on from the parser as it is. The aggregator route gives only the
  `kind` of an `EbError`, which is a fixed name [V] (repository source). Another route must keep the same contract.
- Records at another revision that are also not valid: the SPEC does not give an order. Decided: compare the revision
  first, so the outcome describes data that belong together [U: decision].
- A raw response has no revision. If another run deletes it between the read of the state and of the response, the
  outcome is `raw-missing`, or `conflict` when the other part still commits. Nothing is written for that part, and the
  next call reads the new pointers. The SPEC names no retry for this, so none is added [U: decision].
- The boundary test refuses the texts `fetch(`, `console.`, `new Date()` without an argument, and the words `process` and
  `crypto` in module code [V] (repository source). `new Date(text)` is allowed.
- The lint rule on imports refuses the adapter's `index.js`, which the module rules allow [V] (`eslint.config.js`). Use
  the one-line exception as the approved stub does; the rule is the owner's to fix. Do not edit `eslint.config.js`.
- `tests/helpers/import-stored.ts` loads `importStored` without a type check. The implementer compares the signature with
  the SPEC by reading; the run's task will use it with types.
- The number 3 for the tries is a technical bound from the SPEC, not a fact.
- Sandbox only: `format:check` stops on a placeholder file, which also stops `pnpm check`, and 9 tests of B11 and B14 in
  `src/actual-sync` fail [V] (local run, 2026-12-22). Run the parts of `pnpm check` on their own and report each result.
  Stage files by name.

## Open questions
Both come from the tests phase, and no test covers them. The recommended answer is what the steps above build, unless
the owner says otherwise at the gate.

1. Both pointers name one raw response of which only one part is null. Is the null part `stored-invalid`, or are both?
   Recommended: only the null part, and the other part is imported. The rule is about "the part that the pointer names",
   so it is a rule for each part. A run never stores such a state itself.
2. The state cannot be read, or is not valid, in a second or third try, and a part was `none` in the first. Is that part
   `failed` or `none`? Recommended: `failed` for both parts, as the codes table says for the state. The pointers of that
   try are unknown.

## Check commands
- `pnpm check:fast` after each step; `pnpm exec vitest run src/ingest` for this module only, in about a second.
  `pnpm test -- src/ingest` runs the whole suite, so do not use it for that.
- `pnpm check` before `/end-session`; in the sandbox its parts one by one, independent ones at the same time:
  `typecheck`, `lint`, `pnpm exec biome ci src/ingest`, `test`, `test:tools`, `test:golden`, `fixtures:check`,
  `secrets:scan`, `public:check`.
