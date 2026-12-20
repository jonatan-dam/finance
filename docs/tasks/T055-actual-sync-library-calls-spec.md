---
id: T055
title: "Actual sync: calls to the library (spec)"
module: actual-sync
type: spec-only
risk: security
spec: src/actual-sync/SPEC.md#requirements-for-the-library-calls
allow_deps: false
paths: []
created: 2026-12-20
---
## Goal
Write the spec for the program that loads `@actual-app/api` in the library process and for what each of the seven
client calls does there. Turn "Requirements for the library calls" in `src/actual-sync/SPEC.md` into testable criteria:
login, the replaced `fetch` that refuses redirects and other servers, the mapping of accounts and transactions, the
error kinds, `sync`, and the export of `createActualClient`. Also decide what the app does when broken data arrives
on the message channel, and how the calls are tested without a real server. No code.

Not in this task:
- Code: a follow-up implementation task, which adds `@actual-app/api` to `package.json` (`allow_deps: true`).
- The config fields in the SPEC's § Config options: a follow-up config task.
- Storing the `pushed` list, resolving the secrets, handling stop signals, the push command with `--disable-sigusr1`,
  and wiring fetch, store and push together.

## Acceptance criteria (copied from the approved SPEC section)
From `src/actual-sync/SPEC.md` § Acceptance criteria, "The client: message channel (T055)" and "The client: library
calls (T055)". This task writes no code; two follow-up tasks implement them. L1 and L11 of the library process were
amended for the channel.

- [ ] M1 The process has no built-in message channel: in a stand-in, `process.send` is undefined. Its only open pipes to
      the app are its standard input and file descriptor 3. `library-serve.ts` imports `node:net`, used only for that
      descriptor, and no other built-in. No file and no exported name is added, apart from `MAX_MESSAGE_LENGTH` in
      `library-messages.ts`.
- [ ] M2 Each of these lines from a real stand-in during a call gives `invalid-response` and ends the process, and
      `close` then gives `ok` and removes the folder: a text that is not JSON, an empty line, half a message, and a line
      that is too long and never ends. Between two calls, such a line ends the process, and the next call gives `failed`.
      The app has no uncaught exception or unhandled rejection, and a marker in the line is in no output or result.
- [ ] M3 An answer arrives unchanged when it is sent in pieces of any size, also when a piece ends inside a character,
      and when its texts hold line feeds, quotes, U+2028 and characters outside the basic plane. An answer of exactly
      `MAX_MESSAGE_LENGTH` is used; one that is one longer is broken. A right answer without its line feed gives
      `timeout` at the limit. Two lines at once during a call: the first is the answer, the second ends the process.
- [ ] M4 When the process closes file descriptor 3 or its standard input but keeps running, the call in progress or the
      next call gives `timeout` or `failed`, nothing is thrown, and `close` works as in L8.
- [ ] B1 `index.ts` also exports `createActualClient` and the type `ActualClientOptions`, and nothing else new. The code
      is in the four files named in §Library calls. Only `library-main.ts` names `@actual-app/api`, no file imports
      `library-main.ts`, and loading `index.ts` loads neither. Of these files, only `create-client.ts` and
      `library-main.ts` import built-ins, and only `node:path`, `node:url` and `node:module`. `readable` is exactly the
      two directories in "What the program may read", and every symbolic link in them leads to a place in them.
- [ ] B2 With a server on localhost, `guardFetch` passes a request to the server's origin on with the same method,
      headers and body, and gives its answer back, also for statuses 200, 304, 400 and 500. A request to another host,
      port or scheme, or to a `data:` address, is refused before anything is sent. All this holds for an address given
      as a text, a `URL` and a `Request`.
- [ ] B3 Answers with 301, 302, 303, 307 and 308 are refused, for GET and POST, to another origin and to the same one,
      and also when the caller sets `redirect: "follow"`. The target gets no request. A refusal is a `TypeError` whose
      text holds no marker from the address or headers. `refused` gives null, `"redirect"` or `"address"`, and keeps the
      first one.
- [ ] B4 `open` calls, in this order: `load`, `init`, `downloadBudget`, `sync` and `getServerVersion`, each once and with
      exactly the arguments in "Opening", with and without an encryption password. `serverVersion` is the text that the
      library gives. It is null, and `open` still succeeds, when `getServerVersion` throws, rejects, or gives an error,
      null or a version that is not a string.
- [ ] B5 When `load`, `init`, `downloadBudget` or `sync` fails during `open`, the result is the kind of that error, and no
      later step is called.
- [ ] B6 For each of the seven calls, every `code` in the table gives its kind, also when the library throws instead of
      rejecting. An unknown code, a code that is not a string, an error without a code, and a rejection with undefined,
      null or a text give `failed`. With markers in the message, the code and other fields of the error, no marker is in
      a result.
- [ ] B7 After a refused redirect, a call that fails gives `redirected`, whatever its code, and after a refused address
      it gives `failed`. A call that succeeds after a refusal gives its value.
- [ ] B8 `accounts` and `entries` give the table in "Reading", in the library's order: open and closed accounts, entries
      with and without `imported_id`, reconciled ones, one side of a transfer, and a split with its parts, which is given
      once with the full amount. `entries` calls `getTransactions` with the account id and without dates. Further fields
      in the library's answer change nothing.
- [ ] B9 Each of these gives `invalid-response`: an answer that is not a list, an item that is not an object, an item
      without one of the fields `id`, `closed`, `amount`, `date`, `cleared`, `reconciled` or `is_parent`, one of these
      with a wrong type (for example `cleared` 1), an amount of 0.5 or NaN, the date `2026-02-30`, an `imported_id` that
      is a number, a `transfer_id` that is `""` or a number, and an item with `is_child` true.
- [ ] B10 The real library runs through `createActualClient`, within all limits of §Library process, against small
      servers on localhost. A server that refuses the key gives `unauthorized`. One that redirects every request gives
      `redirected`, and the second server gets no request at all. A closed port gives `unreachable`. After `close`, only
      `actual-lock` is left in the work directory. The first two also show that the library uses the replaced `fetch`
      and that its native code loads.
- [ ] B11 The real library runs within the same limits on an invented budget that a test program creates in the work
      folder, without a server. `libraryCalls` creates entries with and without a payee, reads them back with the same
      date, amount, cleared status and `imported_id`, changes each of the three fields alone and together, and deletes
      one. It reads a closed account, a split, a transfer and a reconciled entry as in "Reading". An `imported_id` of
      2000 characters with quotes, line feeds and letters outside ASCII comes back unchanged. Entries dated
      2005-01-03 and 2035-01-03 are read too. Creating an entry equal to a hand-typed one gives two entries.
- [ ] B12 `create` calls `addTransactions` once, with the options in "Writing" and items with exactly the fields of
      `NewTransaction`; `payee_name` is absent when `payeeName` is null. An empty list gives `ok` without a call.
      `update` sends exactly the fields in `changes`, and `remove` only the id. Each gives null, whatever the library
      returns, also an empty list. `sync` gives `ok` only after the library's `sync` has succeeded.
- [ ] B13 Every Library calls example below passes as a test; every fixture carries `"_synthetic": true`.

## Progress / hand-off (written by /end-session)
- **Phase and state:** spec phase done; waits for the owner's decision at the spec gate.
- **Done:** the interview was answered. The SPEC has a new "Message channel" in § Library process (M1 to M4, with L1 and
  L11 amended), § Library calls instead of the list of requirements (API, rules, B1 to B13), invariants, examples W1 to
  W12 and updated open questions. ADR 0017 is amended. Three placeholder facts were added. Commit: "T055: hand-off spec".
- **Next step:** the owner approves or rejects the spec, then checks the three facts and creates the follow-up tasks
  listed below, the message channel first.
- **Failing checks:** none. Run: `pnpm test` and `pnpm public:check`. The full `pnpm check` was not run.
- **Files changed:** `src/actual-sync/SPEC.md`, `src/actual-sync/CLAUDE.md`, `docs/adr/0017-actual-process-limits.md`,
  `data/facts.json`, `docs/tasks/T055-actual-sync-library-calls-spec.md`, `docs/STATUS.md`.

## Decisions and assumptions (with labels)
Decided by the owner in the interview (2026-12-20), recorded in ADR 0017:
- The message channel becomes two plain pipes with one JSON message per line and a maximum length. Broken data gives
  `invalid-response` and ends the process, like any other wrong message.
- This spec covers both parts, and the code is split into two tasks: first the channel (M1 to M4, no new dependency),
  then the library calls (B1 to B13, `allow_deps: true`).
- Automated tests also run the real library on an invented budget without a server, if the library can create one.
- The check by hand on a local test server belongs to the task that adds the push command, before first use.

Settled by the spec-writer, for the owner to check at the gate:
- `open` also syncs after the download. Without it, entries from an earlier push could be missing from the copy, and
  the run would create them again. [L]
- The maximum length of a message is 67108864 characters, a technical limit and not a config option. [U]
- A refused redirect decides the error kind of every later failed call in the same process; a refused address gives
  `failed`. A call that succeeds stays successful. [U]
- The process may read `src/actual-sync` and `node_modules`, because both hold only public code. [U]
- Library values are passed on without conversion, and a missing or wrong field gives `invalid-response`, so a changed
  library stops the run instead of giving wrong data. [U]
- An update or delete of an entry that is gone succeeds; the read-back shows the difference. [U]
- The server's version is null when it cannot be read; that does not stop the run. [U]
- `NODE_V8_COVERAGE` is now part of L11. The environment of the process is empty. [L]
- The library calls have 13 criteria, one more than the usual limit. Two of them run the real library and need the
  other parts, so no further split is proposed. [U]

New placeholder facts [?]: `actual.api.open_methods`, `actual.api.payee_name` and `actual.api.offline_budget`. Check
them before the tests of the library calls are written. The channel task does not need them.

Follow-up tasks to create:
- "Actual sync: message channel over pipes" (feature, risk security, no new dependency).
- "Actual sync: implement the library calls" (feature, risk security, `allow_deps: true`), after the channel and the facts.
- "Config: Actual account mapping and run settings" (already listed in T049).

Tried on Node.js 26.13.1, inline and without writing files, with invented text and localhost only. The library was not
run, so what this means for the library is [L]:
- With the limits of § Library process and an empty environment, messages over the standard input and file descriptor 3
  (written with a `net.Socket`) worked both ways, also one of 5 million characters. The app caught a broken line. The
  environment was empty with the key `NODE_V8_COVERAGE: undefined`.
- A waiting process ended by itself when its parent was killed with SIGKILL.
- `fetch` with `redirect: "manual"` gives the real status of a redirect, for 301, 302, 303, 307 and 308, and the second
  server got no request.
- With read access to only `src/actual-sync` and `node_modules`, an installed package and the module's files loaded. The
  import paths end in `.js` and the files in `.ts`, so `library-main.ts` needs the same `registerHooks` as
  `src/planner-web/main.ts`.
- No symbolic link in the current `node_modules` leads out of it.

Assumptions made when the task was created:
- Risk is `security`: the task covers the API key, the encryption password, network access, a new dependency and an
  unencrypted budget copy on disk. It also maps amounts, which must reach Actual unchanged as integer øre. [U]
- `allow_deps: false`: this task writes no code. The implementation task needs `allow_deps: true`, with a version
  that is at least 7 days old. [L]
- The implemented work folder (T052) and library process (T054), and ADR 0014 to ADR 0017, are the starting point and
  are not reopened, unless a checked fact contradicts them. The message channel is the exception, see below. [U]

Found in T054, settled above:
- Text that is not JSON on the message channel gives an uncaught exception in the app, and the error message holds
  that text. `close` is then not called, so the budget copy stays until the next run. The spec adds this to Limits or
  chooses another channel. [L]
- `library-process.ts` keeps `NODE_V8_COVERAGE` from reaching the child process, but no test covers it. Decide whether
  a criterion is needed. [L]

Facts to use, checked by reading source and documentation, without running the library:
`actual.api.read_write_methods`, `actual.api.dependencies`, `actual.api.redirects`, `actual.api.api_key_login`,
`actual.api.error_codes`, `actual.api.sync_behaviour`, `actual.api.import_matching`, `actual.api.console_output`,
`node.permission_model` and `node.system_ca` [V].

Idea from T053, settled above: `open` also calls `sync()` after the download, so that the budget is as the server has it
now and a failure shows before anything is written. [U]

Open questions at task creation (settled above, or kept in § Open questions in the SPEC):
- Whether the library uses a `fetch` that was replaced before it is loaded [L], and whether it works under the
  permission model with the limits of § Library process [?]. The library is not installed, so this task can only write
  criteria that show it; if one fails, the implementation stops and asks.
- Whether the library runs on the Node.js version in `package.json`, and whether it starts worker threads. [?]
- Whether the way pnpm links packages puts symbolic links in `readable` that lead out of it. [?]
- Whether very long record ids fit as `imported_id`. If not, a shorter form is needed, which also changes § Push. [?]
- Whether a connection works with `--use-system-ca` under the permission model. [L]
- Whether the task should be split, as T051 and T053 were for their size. [U]
