# ADR 0014: Actual push reads first, and the app owns only amount, date and cleared status

- Status: accepted (2026-12-19, owner), with the transfer rule and the list scope added in the T048 spec phase
- Date: 2026-12-19

## Context

The app pushes stored transactions to a self-hosted Actual Budget, where the user also works: they set
categories, rename payees, split, lock and delete entries. A push can be repeated or stop halfway. It must
not create duplicates, undo the user's work or hide a difference between Actual and the bank. Reconcile
reports balance differences and never corrects them. Ingest record ids are deterministic and stay the same
from pending to booked (ADR 0009).

## Decision

- The ingest record id is the entry's imported id in Actual. Only entries with such an id belong to the app;
  nothing is matched by amount or date.
- Each push reads the account's entries first and plans the difference with a pure function. The app keeps
  no copy of the entries, only a list of the ids it has pushed, to recognise entries the user deleted.
- The app owns amount, date and cleared status. Payee is set once, on creation. Category and notes belong to
  the user.
- Entries that the user split, reconciled or deleted are never changed or created again; differences are
  reported. An unlocked, unsplit entry that is not a transfer is deleted when the bank drops the pending item.
- A transfer is never deleted and its amount is never changed, because Actual would also delete or change the
  entry in the other account. Such a difference is reported. Date and cleared status are still updated.
- The list of pushed ids belongs to one pair of app account and Actual account. A new mapping starts empty.
- The app never writes a balance. The user enters the starting balance, each account has a start date, and
  Actual's balance is read back for reconcile.

## Consequences

- Idempotence and recovery after an interruption can be checked as property tests without a server.
- Each push has to read all entries of an account.
- A purchase the user typed in by hand appears twice until the user deletes their own entry.
- Changing how record ids are built would also need a migration in Actual.
- Record ids can hold amounts and text, so they must stay out of logs and errors.

## Sources

- `src/actual-sync/SPEC.md` §Push (T047) and `src/ingest/SPEC.md` §Keys, 2026-12-19.
- `data/facts.json` `actual.api.amount_integer_minor_unit` [V, checked 2026-12-09];
  `actual.api.imported_id`, `actual.api.import_matching` and `actual.api.transfer_side_effects` [V, checked
  2026-12-19 by reading the source of one release, not by running it].
