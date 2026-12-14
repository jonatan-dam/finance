# Plan: T023 Move shared bank adapter types to core

Starting point [V, source and test run 2026-12-13/14]: `src/core/types.ts` already declares
`IsoDate`, `FetchedTransaction`, `FetchBatch` and `AccountBalance` as in SPEC §Adapter output types, and
`src/core/index.ts` exports them with `export type` (tests-phase stub). C1–C3, C6, A30–A41 already pass.
The failing approved tests are C4 ×4, C5 ×2 and A29 ×3, all caused by the copies that remain in other
modules:

| Module | Declares | Imports `IsoDate` from config |
|---|---|---|
| `src/config/types.ts` | `IsoDate` | – |
| `src/ingest/types.ts` | `FetchedTransaction`, `FetchBatch` | `types.ts`, `plan.ts`, `dates.ts`, `validate.ts` |
| `src/adapters/enable-banking/types.ts` | `FetchedTransaction`, `FetchBatch`, `AccountBalance` | `types.ts`, `parse.ts`, `adapter.ts` |
| `src/facts/types.ts` | `IsoDate` | – |

The work is type-only: delete each copy, import the core type, and re-export it from the module's
`index.ts`. No runtime code, no behaviour, no test and no SPEC changes.

Import pattern (same in every module):
- `index.ts` re-exports the names straight from core: `export type { … } from "../core/index.js";`
  (path adjusted), in its own statement and not in the `from "./types.js"` list.
- `types.ts` and every other internal file that uses a name imports it with
  `import type { … } from "<…>/core/index.js";`. Nothing imports these names from `./types.js` any more
  (merge them into the file's existing core import where there is one).
- Delete outdated comments that go with the copies ("Replaced by core's date type when that lands",
  "the implementation may move them to src/core", "T005 moves this type to src/core").

## Steps (at most 7)
1. Config: `src/config/types.ts` drops `export type IsoDate = string;` and its comment, and adds
   `IsoDate` to its existing `import type { Money, Rate } from "../core/index.js"`;
   `src/config/index.ts` removes `IsoDate` from the `./types.js` list and adds
   `export type { IsoDate } from "../core/index.js";`. Done when `pnpm test -- src/config` passes and
   `pnpm typecheck` passes (C3 config line in `src/core/adapter-types.test.ts`).
2. Ingest: `src/ingest/types.ts` drops the `FetchedTransaction` and `FetchBatch` declarations and imports
   `FetchBatch`, `FetchedTransaction`, `IsoDate`, `Money` from `../core/index.js` (the remaining ingest
   types still use them); `src/ingest/index.ts` re-exports `FetchBatch`, `FetchedTransaction` from core;
   `plan.ts`, `dates.ts`, `validate.ts` take `IsoDate` from core instead of config; `validate.ts`
   (`FetchBatch`), `keys.ts` (`FetchedTransaction`) and `plan.ts` (`FetchBatch`) take those names from
   core instead of `./types.js`. Done when `pnpm test -- src/ingest` passes and the C5 `src/ingest`
   case passes.
3. Enable Banking: `src/adapters/enable-banking/types.ts` drops the three declarations and the "Shared
   output types" section and imports `AccountBalance`, `FetchBatch`, `FetchedTransaction`, `IsoDate`,
   `Money` from `../../core/index.js` (the adapter interface types further down still use them);
   `index.ts` removes the three names from the `./types.js` list and re-exports them from core;
   `parse.ts` imports `IsoDate` from core (keeps `BankProfile` from config) and `AccountBalance`,
   `FetchBatch`, `FetchedTransaction` from core instead of `./types.js`; `adapter.ts` imports `IsoDate`
   from core. Done when `pnpm test -- src/adapters/enable-banking` passes, including
   `eb.amendment.types.test.ts` (A29) and the C5 enable-banking case.
4. Facts: `src/facts/types.ts` drops `export type IsoDate = string;` and adds `IsoDate` to its core
   import; `src/facts/index.ts` removes `IsoDate` from the `./types.js` list and re-exports it from
   `../core/index.js` (facts' public API keeps exporting `IsoDate`, so `facts.exports.test.ts` and
   callers do not change); `due.ts`, `units.ts`, `lookup.ts` take `IsoDate` from core instead of
   `./types.js`. Done when `pnpm test -- src/facts` passes and the C4 `IsoDate` case passes.
5. Whole check: `pnpm check` (types, lint, biome import order, all tests, golden, fixtures, secrets,
   public:check). Confirm with
   `grep -rnE "type (IsoDate|FetchedTransaction|FetchBatch|AccountBalance)\b *=" src --include=*.ts | grep -v '\.test\.ts'`
   that only `src/core/types.ts` matches, and that `git diff --stat main` shows no test, SPEC or
   fixture file changed by this phase. Done when everything passes.

## Files to touch
- `src/config/types.ts`: delete the `IsoDate` declaration; import it from core.
- `src/config/index.ts`: re-export `IsoDate` from core.
- `src/ingest/types.ts`: delete `FetchedTransaction`, `FetchBatch`; import them and `IsoDate` from core.
- `src/ingest/index.ts`: re-export `FetchedTransaction`, `FetchBatch` from core.
- `src/ingest/plan.ts`, `src/ingest/dates.ts`, `src/ingest/validate.ts`, `src/ingest/keys.ts`: import
  the names from core.
- `src/adapters/enable-banking/types.ts`: delete the three declarations; import from core.
- `src/adapters/enable-banking/index.ts`: re-export the three names from core.
- `src/adapters/enable-banking/parse.ts`, `src/adapters/enable-banking/adapter.ts`: import from core.
- `src/facts/types.ts`, `src/facts/index.ts`, `src/facts/due.ts`, `src/facts/units.ts`,
  `src/facts/lookup.ts`: same for `IsoDate`.
- Not touched: `src/core/**` (already done in the tests phase), all `*.test.ts`, all SPEC.md files.

## Acceptance criteria
- [ ] C1 core exports the four types: already met (tests-phase stub); re-checked in step 5 by
  `pnpm typecheck` (`src/core/adapter-types.test.ts`).
- [ ] C2 core types equal the SPEC shapes: already met; step 5, `pnpm typecheck`
  (`src/core/adapter-types.test.ts`).
- [ ] C3 re-exports are the same types: steps 1–3; `pnpm typecheck` and `pnpm test -- src/core`
  (`adapter-types.test.ts` C3).
- [ ] C4 one definition, only under `src/core/`: steps 1–4; `pnpm test -- src/core` (C4 cases) and the
  grep in step 5.
- [ ] C5 config, ingest, enable-banking get the names only through core's index: steps 1–3;
  `pnpm test -- src/core` (C5 cases).
- [ ] C6 core's runtime exports and imports unchanged: no core edit; step 5, `pnpm test -- src/core`
  (C6 cases, `money.exports.test.ts`, `rate-helpers.exports.test.ts`).
- [ ] C7 no behaviour change, approved tests unedited: step 5, `pnpm check` and `git diff --stat main`.
- [ ] A29 enable-banking types equal core's, no local declaration: step 3;
  `src/adapters/enable-banking/eb.amendment.types.test.ts`.
- [ ] A30–A36 parsing (description, fields, balance-after, indicator, dates, shape checks, balance
  index): already met by the T021 code; no parsing change; step 5,
  `src/adapters/enable-banking/eb.amendment.parse.test.ts`.
- [ ] A37–A41 consent checks, revoke, empty fetch, fetch shapes, other statuses: already met; no I/O
  change; step 5, `src/adapters/enable-banking/eb.amendment.io.test.ts`.

## Risks
- Facts is not in the SPEC's re-export list, but the approved C4 test checks all non-test `src/**` and
  fails on `src/facts/types.ts` [V, test source and run 2026-12-13]. The tests gate approved that test,
  so step 4 moves facts to core's `IsoDate` (facts may import core [V, `src/facts/CLAUDE.md`]); the
  type stays `string`, so nothing changes for callers [V]. Remaining drift: `src/facts/SPEC.md` still
  shows `export type IsoDate = string;` and `src/core/SPEC.md` §Adapter output types does not list
  facts as a re-exporter. The implementer does not edit SPECs; this needs a follow-up SPEC sync (a
  chore like T022) [L]. Open question for the plan gate.
- A30–A41 describe merged T021 behaviour and pass today [V, test run 2026-12-13]. If any fails after
  the import moves, it is a mistake in the move, not a reason to change parsing; the implementer stops
  and reports rather than editing tests or behaviour.
- Lint: biome sorts imports and `export type` statements; ESLint `consistent-type-imports` and the
  module-boundary rules apply. All new imports are type-only from `core/index.js`, which every touched
  module may import [V, module CLAUDE.md files]. Run `pnpm check:fast` after each step.
- Re-exporting through `./types.js` would also satisfy C5 (own files are allowed), but the SPEC says
  the index re-exports from core [V, `src/core/SPEC.md` §Adapter output types]; the direct form is
  chosen so there is one obvious path [L].
- Security (task risk): no runtime code path, logging or error content changes; the change is erased at
  compile time [L]. The security pass should still check that no runtime export was added or removed
  (the `*.exports.test.ts` files of config, facts and core, and C6).
- No dependencies, no money arithmetic, no rate/limit/tax values involved.
- Size: 5 steps, about 16 small files; fits one session.

## Check commands
- `pnpm check:fast` after each step; `pnpm check` before /end-session.
- Per module: `pnpm test -- src/config`, `pnpm test -- src/ingest`,
  `pnpm test -- src/adapters/enable-banking`, `pnpm test -- src/facts`, `pnpm test -- src/core`.
