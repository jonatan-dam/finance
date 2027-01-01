# src/ingest

Purpose: Scheduled fetch (at most 4 a day), raw response store, deduplication, and turning pending transactions into booked ones.
Read SPEC.md first. Public API: `src/ingest/index.ts` (nothing else is imported from outside).

## Invariants
- Every raw response is stored (encrypted, via store) before it is parsed.
- Re-running an import never creates duplicates (idempotent).
- A pending transaction becomes booked exactly once; a vanished pending item is flagged, not deleted silently.
- Dedup keys are deterministic and double as record ids (ADR 0009): no random ids, no clock (pass `asOf`).
  Changing how keys are built needs a migration. A new record whose key is already an id gets the
  reuse suffix of SPEC §Keys (T024); a plan from `planImport` never fails `applyPlan`.
- Amounts are checked against the internal `MAX_INGEST_AMOUNT` (SPEC §Amounts); `planImport` never throws.
- `planImport` / `applyPlan` are pure; bank behaviour comes only from `IngestRules`, never from a bank name.
- Date arithmetic uses the module's internal helper (SPEC §Dates); it is not exported and adds no dependency.
- Strings are compared in code-unit order (`<`), never with `localeCompare`. `Intl` is used only as
  `Intl.DateTimeFormat`, to get the local day and minute (SPEC §When a fetch is due, T067).
- `decideFetch` and `fetchWindow` are pure (pass `now` or `today`). Input that cannot be read never leads to a fetch (T067).
- Other modules read stored records only through `storedRecords`, which checks them (SPEC §Stored records, T067), and the
  fetch state only through `storedImportedTo` (the imported day; SPEC §Imported day, T088) and `storedImportProgress` (how
  far the import has come; SPEC §Import progress, T105). Both check the whole
  state, and nothing else of it is given out.
- A stored state or raw response is checked before use and never repaired; the import saves records, events, balance and
  state in one commit (SPEC §Import of a stored response, T068). Codes are kind names, never text from a bank or an error.
- `importStored` is internal: only this module and its tests import it, from `import-stored.ts` (T068).
- `runImport` keeps the order of SPEC §Order of a run (T069): the attempt is committed before the request, the raw
  response before any parser, and a leftover response is imported before old ones are deleted.
- An answer that is not complete is imported, but it never moves `importedTo` and no item vanishes because of it; the outcome gives the
  reasons as kind names (SPEC § Incomplete answer, PA1 to PA12; specified in T181, built by T182). The SB1 route is the first to give one.
- Other modules cannot see that an answer was not complete. Which of their rules that affects, and what the user of the app sets then, is in the
  same section, "What it means for the readers"; a change to either side changes that table too.
- SPEC § SB1 route (SX1 to SX12; specified in T183, built by T184): `createSb1Route` asks for an access token only when a request is about to be
  sent, and at most once more for an account when the bank refuses it. The token stays in memory, for one run, and is never in an error, a message or
  anything stored. A refused token is `failed`, never `consent-expired`: that would block a valid access until a new login. After an error of the
  access, a second refusal or a rate limit the route sends nothing more in that run. It never imports the consent command; the access comes in as a function.
- SPEC § Numbers of other accounts, in § SB1 route (OM1 to OM10; specified in T203, not built yet): the route tells the reader the longest answer for the other
  accounts of the bank in this run, never that of the account itself. The numbers stay in memory; a stored answer is judged by its own text alone. When the bank refuses the
  token at the extra request the route forgets it, and a rate limit there stops the route.
- Fetch frequency never exceeds the configured limit; the default limit comes from facts.
- Money is integer øre; never a float for money.
- No rate, limit or tax literal in code; read it from data/ by fact id.
- No real data. Synthetic fixtures only, each with "_synthetic": true.

## Imports
- May import: `src/core/index.ts`, `src/config/index.ts`, `src/facts/index.ts`, `src/store/index.ts`, `src/adapters/sb1/index.ts`, `src/adapters/enable-banking/index.ts`.
- Must not import: `reconcile`, `loans`, `tax`, `actual-sync`, `alerts`; never another module's internal files.
- No direct I/O: network only through adapters, disk only through store.

Test only this module: `pnpm test -- src/ingest`
