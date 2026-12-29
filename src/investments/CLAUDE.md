# src/investments

Purpose: An overview of funds from what the user of the app enters: paid in, value and its day, gain or loss, and how the value is divided.
Read SPEC.md first. Public API: `src/investments/index.ts` (nothing else is imported from outside).

## Invariants
- Only entered data: no price or name from outside, no advice, no ranking, no order (ADR 0023).
- Documents are only added. For each key the one that was added last counts; a withdrawal is a document too. Nothing is deleted or repaired.
- `createInvestmentDocument` never makes a document that `readInvestments` refuses: a stored one that is not valid would block the whole overview.
- A file (SPEC § File; built by T140) is accepted as a whole or not at all, and only adds. It never guesses: an amount that can be read in two ways, or a fund that is not clear, refuses the file.
- What cannot be computed is a result with a reason: never 0, never an exception (but see SPEC § Limits for sums outside core's range), and never left out of a total without its fund id in `without`.
- A gain holds only movements up to the day of the value. Later ones are in `later`, and the value is then `outdated`.
- Results are computed again and never stored.
- The gain or loss is no taxable gain. No tax rule belongs here.
- Names, days and amounts are private: no error message or log holds one. An error about a file has line numbers and rules only. An id says nothing about the fund.
- No clock and no random number: the caller passes today's date and the ids.
- Money is integer øre; never a float for money. Shares are whole hundredths of a per cent.
- No rate, limit or tax literal in code; read it from data/ by fact id. The technical limits of SPEC § Limits and § File are named constants.
- No real data. Synthetic fixtures only, each with "_synthetic": true. Funds are called "Example fund A" and so on.

## Imports
- May import: `src/core/index.ts`.
- Must not import: any other module; never another module's internal files; no Node built-in.
- No I/O of any kind. The page in `src/planner-web` reads and adds the documents through `src/store`.

Test only this module: `pnpm test -- src/investments`
