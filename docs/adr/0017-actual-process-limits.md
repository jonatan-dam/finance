# ADR 0017: The Actual library's process has limited rights, refuses redirects and is ended without a shutdown

- Status: proposed (2026-12-19). Approving the T053 spec accepts it.
- Date: 2026-12-19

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
- `close` ends the process at once with SIGKILL and does not call the library's shutdown. Only a successful `sync`
  counts, and the next run adds what is missing (ADR 0014).
- Every redirect is refused, also one within the same server. The user sees it as the error kind `redirected`.
- The process also trusts the certificate authorities in the operating system's store. Certificate checks can never
  be turned off, and there is no config option for them.
- The process part is built and tested first, with stand-in programs. The calls to the library follow in a separate
  task. They are tested with a stand-in library and a small localhost server, plus one manual check with an invented
  budget before first use. Actual's server package does not become a dependency.

## Consequences

- A compromised dependency can reach much less, but this is no complete barrier: native add-ons, which the library
  needs, can get around the permission model, and the network is not limited to one server [L].
- Changes that were not synced when a run stops can be missing in Actual until the next run.
- A server address that only works through a redirect, for example from http to https, has to be corrected in the
  config.
- An upgrade of Node.js or the library can break the limits; tests with a real process show it.

## Sources

- `data/facts.json` `actual.api.redirects`, `actual.api.sync_behaviour` and `actual.api.node_runtime` [V, checked
  2026-12-19 by reading source, not by running the library].
- `data/facts.json` `node.permission_model` and `node.system_ca` [?], not checked yet. Some behaviour was tried on
  Node.js 26.13.1 in the T053 spec phase, without the library [L].
- `src/actual-sync/SPEC.md` §The client (T053), 2026-12-19; ADR 0014, ADR 0015 and ADR 0016.
