# ADR 0017: The Actual library's process has limited rights, refuses redirects and is ended without a shutdown

- Status: accepted (with the T053 spec, owner), with the rules for a `*` in a path and for SIGUSR1 added in the T054
  spec phase, and the message channel, the replaced `fetch` and the tests with the real library in the T055 spec
  phase, and the reason for the maximum length in the T056 spec phase. The check of `--disable-sigusr1` by the push
  command was added in the T062 spec phase, and the same check by the planner page in the T063 spec phase.
- Date: 2026-12-19, amended 2026-12-20, 2026-12-21 and 2026-12-22

## Context

ADR 0016 gives the Actual library a process of its own, but not what that process may do. The most likely threat
is a compromised dependency (research summary §6) [L]. Without limits the process can read every file that the
app's user can read. The library also follows redirects to any host and sends the API key along [V]. Its own
shutdown syncs first and hides a failure of that [V]. A self-hosted server can have a certificate from a private
authority.

## Decision

- The process runs under Node's permission model. It reads only the program files and the run's folder, writes only
  in that folder, and starts no process or worker thread. If the library does not work under these limits, the
  implementation stops and asks; the limits are not loosened silently.
- No path with a `*` is given to the permission model, because it would open every path with the same beginning [V].
  Such a work directory is refused; such a program path is a programming error.
- The process can signal the app's own process, and SIGUSR1 opens the inspector there [V]. The command that starts a
  push therefore runs Node.js with `--disable-sigusr1`. The `actual-sync` module does not check it; the push command
  refuses to start without it (T062). This protects only that process: every other long-running Node.js process of the
  app that runs as the same user needs the option too. The planner page, which holds the store key, and its demo
  therefore also refuse to start without it (T063).
- `close` ends the process at once with SIGKILL and does not call the library's shutdown. Only a successful `sync`
  counts, and the next run adds what is missing (ADR 0014).
- The two processes talk over two plain pipes, with one JSON message per line and a fixed maximum length. The
  length is low enough that a hostile line does not use up the app's memory, which would end the app before `close`
  [L]. Node's built-in message channel is not used, because broken data in it throws in the app, and the budget copy
  then stays on disk until the next run [L].
- Every redirect is refused, also one within the same server. The user sees it as the error kind `redirected`. The
  program replaces the global `fetch` before it loads the library; the replacement also refuses every other origin.
- The process may read the module's own directory and `node_modules`, and nothing else of the repository.
- After the download, `open` also syncs, so that a run never plans with an old copy and creates entries twice.
- The process also trusts the certificate authorities in the operating system's store. Certificate checks can never
  be turned off, and there is no config option for them.
- The process part is built and tested first, with stand-in programs. The calls to the library follow in a separate
  task. They are tested with a stand-in library, and with the real library against a small localhost server and, if it
  can create one, on an invented budget without a server. One manual check with an invented budget and a local test
  server belongs to the task that adds the push command, before first use. Actual's server package does not become a
  dependency.

## Consequences

- A compromised dependency can reach much less, but this is no complete barrier: native add-ons, which the library
  needs, can get around the permission model [L], the network is not limited to one server [V], and the process can
  still stop other processes of the same user [V]. A separate user for the library is not planned.
- Changes that were not synced when a run stops can be missing in Actual until the next run.
- A server address that only works through a redirect, for example from http to https, has to be corrected in the
  config.
- An upgrade of Node.js or the library can break the limits; tests with a real process show it.

## Sources

- `data/facts.json` `actual.api.redirects`, `actual.api.sync_behaviour` and `actual.api.node_runtime` [V, checked
  2026-12-19 by reading source, not by running the library].
- `data/facts.json` `node.permission_model` and `node.system_ca` [V, checked 2026-12-20 by reading documentation and
  source]. Some behaviour was tried on Node.js 26.13.1 in the spec phases of T053 to T056 and in the implement phase of
  T054, without the library [L].
- `src/actual-sync/SPEC.md` §The client (T053, amended in T054 to T056), 2026-12-20; ADR 0014, ADR 0015 and ADR 0016.
