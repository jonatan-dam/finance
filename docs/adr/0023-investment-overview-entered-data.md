# ADR 0023: Investment overview from entered data only

- Status: accepted (2026-12-29, owner)
- Date: 2026-12-28

## Context

Roadmap G12 asks for an overview of the funds that the user of the app holds: what was paid in, the value, its day, the gain or loss, and how
the value is divided. No module covers it. ADR 0007 keeps an optimiser out of this repository, among other things for investments, because it
needs outside product data that changes often. ADR 0013 lists the local pages and what they may save, and names no investments. The names of
funds, the amounts and the days are private. An entry can be wrong, but deleting stored data is a decision of the owner.

## Decision

- The first version knows only what the user of the app enters, by hand or from a file of the app's own format: funds, holdings from before the
  first entry, purchases, sales, payouts and current values. It fetches no price and no name, reads no statement of a bank or broker, gives no
  advice, ranks nothing and places no order. No new host, port or dependency.
- This is not the optimiser of ADR 0007. The overview adds up what was entered; it compares no products and needs no outside data. The
  optimiser stays outside this repository.
- The rules are a pure module, `src/investments`: no I/O, no clock, and it imports `core` only.
- The user enters and sees the data on one more page of the local server in `src/planner-web`. ADR 0010 and ADR 0013 hold for it unchanged.
  It is added to the pages of ADR 0013, and its entries to what a page may save through `src/store`. It writes nothing to Actual Budget.
- Entries are only added, and each is sealed in the store as in ADR 0011. A correction is a new entry that counts instead of the older one, or
  withdraws it. No call deletes or rewrites a stored entry.
- Results are computed again each time and never stored. What cannot be computed has a reason, and is never shown as 0.

## Consequences

- The value is as new as the last one entered. The page shows its day, and says when a later purchase or sale is not in it.
- The app cannot see that an entry is missing. A gain or loss is right only when the entries are complete.
- The gain or loss is no taxable gain, and no yearly return.
- A withdrawn or corrected entry stays in the store and in the backups, sealed.
- Prices from outside, another format of file, or tax on a gain each need a decision of their own.
- One more page in `src/planner-web` means more forms that save. Its spec needs the checks of ADR 0010, and its task a security pass.

## Sources

- `docs/ROADMAP.md`, G12. ADR 0007, ADR 0010, ADR 0011 and ADR 0013 (this repository). They stay as they are.
- `src/investments/SPEC.md` (T136).
