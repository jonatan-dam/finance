# src/tables-command

Purpose: Composition root of one download of the published withholding tables: config, facts, one call of `fetchWithholdingTables`, one line and an exit code.
Read SPEC.md first. Public API: `src/tables-command/index.ts` (nothing else is imported from outside). T158 is the spec, T159 builds the function; a
follow-up task specifies and builds the entry file, and until then nothing starts the function.

## Invariants
- `runTablesCommand` never rejects. Exit codes: 0 the file of the year is there and valid, downloaded now or before; 1 refused before
  `fetchWithholdingTables` was called, or an exception; 2 `fetchWithholdingTables` gave an error.
- A config without `store.tables_dir` is refused, never a silent 0, also with a percentage card. Any argument is refused and never repeated.
- A tables directory that is this repository or lies inside it is refused before the facts are read. The paths are compared as text.
- The address, sizes and checksums come only from `pinnedTables` of `src/facts`, for `tax.income_year`. Never a literal, a default or another year's values.
- How the file is requested, checked and written belongs to `src/store`: never repeat or adjust it here. No option accepts a file that does not match.
- Output holds only fixed texts, the year, a fact id, the kind, field, part and reason of an error, sizes, an HTTP status, and the lines of `formatConfigIssues`
  (which name the config file). Never another path, an address, a checksum, an argument, anything the server sent, or the text of an exception.
- The network is reached only through the injected `io.fetch`, which is only passed on. Tests use an invented answer, never the internet or the
  publisher's address or file.
- The command needs no secret and never opens the encrypted store.
- Money is integer øre; never a float for money. This command handles no amount.
- No rate, limit or tax literal in code; read it from data/ by fact id. The time limit and the number of redirects are technical constants in `limits.ts`.
- No real data. Synthetic fixtures only, each with "_synthetic": true.

## Imports
- May import: `src/core/index.ts`, `src/config/index.ts`, `src/facts/index.ts` (only `loadFacts`, `pinnedTables` and types), `src/store/index.ts` (only
  `fetchWithholdingTables` and types).
- Must not import: `src/secret-refs`, `src/tax` (tests may), `src/planner-web`, `src/backup-command`; never another module's internal files.
- No package, no `node:` built-in, no global `process` or `fetch`, no timer, no clock. Only the later entry file is an exception.
- Nothing imports this module but its entry file and its tests.

Test only this module: `pnpm test -- src/tables-command`
