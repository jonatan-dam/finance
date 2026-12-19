# ADR 0015: Actual is reached through a small client, and its budget copy lives for one run

- Status: accepted (2026-12-19, owner), with the rule for accounts without changes added in the T050 spec phase.
  ADR 0016 adds the library's own process and the lock on the work directory
- Date: 2026-12-19

## Context

The app pushes to the user's Actual server through `@actual-app/api`. The library keeps an unencrypted copy
of the whole budget on disk, also for an end-to-end encrypted budget, and does not delete it on shutdown [V].
ADR 0003 lets only `src/store` write to disk. The library does not compare its version with the server's, but
refuses a budget file it cannot open [V]. A push can stop at any point, and some of the library's behaviour
is not known yet [?]. The most likely threat is a compromised dependency (research summary §6) [L].

## Decision

- The run logic in `src/actual-sync` uses a small interface, `ActualClient`. Only one file, written in a
  follow-up task, imports the library. Everything else is tested with a fake.
- The budget copy lives for one run, in a new private folder inside a configured directory outside the
  repository. It is deleted when the run ends, also after an error. The next run removes what a crash left.
  A memory-backed directory is recommended.
- This amends ADR 0003: the client file may create and delete that folder, and the library may write in it.
  No other disk access is allowed in `src/actual-sync`.
- A failed server call stops the run, with no retry. Recovery is the next run, which reads Actual again
  (ADR 0014). An account that was written to counts as done only after a successful sync and a read-back. One
  without changes is done after the first read.
- Different versions do not stop a push. The server's version is reported, and a budget file that does not
  open stops the run before anything is written.
- End-to-end encrypted budgets are supported through an optional secret reference in the config.
- A run can be a preview that writes nothing, and a configured limit stops unusually many deletes.

## Consequences

- The run can be built and tested without the dependency, including failures at every step.
- Every run downloads the whole budget, which costs time and traffic.
- While a run is active, and after a crash until the next run, the budget is readable on disk by anyone with
  the app user's rights. A folder that cannot be deleted is reported as an error.
- Runs must not overlap, because they share the configured directory.

## Sources

- `data/facts.json` `actual.api.local_budget_copy`, `actual.api.version_compatibility` and
  `actual.api.import_matching` [V, checked 2026-12-19 by reading the source of one release, not by running it].
- `src/actual-sync/SPEC.md` §Connection (T049), 2026-12-19; ADR 0003 and ADR 0014.
