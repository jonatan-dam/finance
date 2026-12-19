# ADR 0016: The Actual library runs in its own process, and a system lock guards the work directory

- Status: accepted (2026-12-19, owner), with the rules for keeping the lock and for deleting as much as possible
  added in the T052 spec phase.
- Date: 2026-12-19

## Context

ADR 0015 gives each run a private folder for the unencrypted budget copy, and leaves open how a hanging
library call is stopped and how a crash is told apart from a run in progress. The library always prints
warnings and errors, which can hold budget data [V]. Nothing was found that stops a library call from within
the same process [U]. The most likely threat is a compromised dependency (research summary §6) [L].

## Decision

- The client starts one child process per run. Only that process loads `@actual-app/api`. It gets the
  values it needs as messages, never as arguments or environment variables, and what it prints is discarded.
- At the time limit the app ends the child process. The folder is deleted only after that process is gone.
- A run holds an SQLite lock, through Node's built-in `node:sqlite`, on an empty file in the work directory.
  On Linux the lock is released when the process ends, also when it is killed [V]. Whoever holds the lock may
  delete every run folder it finds, because none can be in use. The lock holds until the folder is removed or the
  process ends, also when the app loses its reference to the folder.
- The work directory must exist, lie outside the repository and give no access to other users. The app never
  creates it and never changes its permissions.
- Only folders with the app's own name pattern are deleted. One that cannot be deleted stops the run, after
  everything in it that can be deleted is gone.
- Deleting the run's folder is synchronous, so that a command can do it when it receives a stop signal.
- This amends ADR 0003 and ADR 0015: the file for the work folder may touch the disk too, inside the work
  directory only. The process that loads the library is the only place that imports it.

## Consequences

- A hanging call can always be ended, and nothing from the library reaches the app's console or logs.
- The secrets that other parts of the app use are not given to the process that runs the library.
- A crash never blocks the next run. A hard kill or a power loss leaves a budget copy until the next run or,
  in a memory-backed directory, until a restart of the machine.
- A memory-backed directory has to be created again at every start, by the service setup.
- The work directory must be on a local file system, because SQLite advises against network file
  systems, where locks can fail [V].
- The app's process may open the lock file only through `node:sqlite`. A second copy of SQLite in the same process
  does not see the lock and can drop it [V], which is one more reason to keep the library in its own process.
- Runs that start at the same moment can all be refused [L]. The next scheduled run continues.
- The client needs a small message format between the two processes, with its own checks.

## Sources

- `data/facts.json` `actual.api.console_output` and `actual.api.local_budget_copy` [V, checked 2026-12-19 by
  reading the source of one release, not by running it]; `sqlite.lock_release` [V, checked 2026-12-19 by reading
  documentation and source, not by running it].
- `src/actual-sync/SPEC.md` §The client (T051, amended in T052), 2026-12-19; ADR 0003, ADR 0012 and ADR 0015.
