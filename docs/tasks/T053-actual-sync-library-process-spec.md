---
id: T053
title: "Actual sync: library client in its own process (spec)"
module: actual-sync
type: spec-only
risk: security
spec: src/actual-sync/SPEC.md#the-client
allow_deps: false
paths: []
created: 2026-12-19
---
## Goal
Write the spec for the library client: the implementation of the client interface in § Connection with
`@actual-app/api`, which runs in a child process of its own, one per run. Turn "Requirements for the library client"
in `src/actual-sync/SPEC.md` into testable criteria: the life of the process, how each call maps to the library,
error kinds, time limits, `close` at any time, and where the API key and the encryption password may go. Decide how
the key is protected when a server answers with a redirect, and how the client is tested without a real server. No code.

Not in this task:
- Code: a follow-up implementation task, which adds `@actual-app/api` to `package.json` (`allow_deps: true`).
- The work folder, which is implemented (T052). The client uses `openWorkFolder` as it is.
- The config fields in the SPEC's § Config options: a follow-up config task.
- Storing the `pushed` list, resolving the secrets, handling stop signals, and wiring fetch, store and push together.

## Acceptance criteria (copied from the approved SPEC section)
(filled at the spec gate)

## Progress / hand-off (written by /end-session)
- **Phase and state:** spec, in progress. The first interview round was asked and not answered yet.
- **Done:** read the SPEC, the ADRs and the facts; tried some Node.js behaviour in memory (see "Tried in the spec
  phase" below); prepared the interview. Nothing is written in the SPEC yet.
- **Next step:** ask the owner the five questions under "Interview round 1" again, or use the answers if they come
  with the first message. Then write the SPEC section, the criteria here, the open questions and the placeholder facts.
- **Failing checks:** none known; no check was run, because only documents changed.
- **Files changed:** `docs/tasks/T053-actual-sync-library-process-spec.md`, `docs/STATUS.md`.

### Interview round 1 (not answered; option a is the spec-writer's recommendation each time)
1. Split the task? About 25 criteria are expected. a) Split: this task keeps the process (start, messages, time
   limits, `close`, crash, where the secrets go), which can be built with a stand-in for the library and without the
   dependency. A follow-up spec task covers the calls to the library (mapping, error kinds, encryption, redirects,
   certificates), and the answers to 2 to 5 are recorded for it. b) One section for everything.
2. How a refused redirect is shown: a) a new error kind `redirected`; b) the existing `unreachable`.
3. Certificates from a private authority: a) also trust the operating system's store, without a config option;
   b) a config option with the path of a certificate file; c) public authorities only. Checks can never be turned off.
4. Node's permission model for the library's process: a) required: it reads only the program files and the work folder,
   writes only in the work folder and starts no process; if the library does not work so, the implementation stops and
   asks; b) not used.
5. Tests of the part that uses the library: a) a stand-in library for mapping and errors, a few tests of the real
   library against a small localhost server (refused key, redirect, no contact), and one manual check with an invented
   budget before first use, also for long `imported_id`s and encryption; b) Actual's server package as a development
   dependency, for full round trips on localhost.

Also told to the owner, as a default unless they object: `close` ends the process at once and does not call the
library's own shutdown, because that syncs first and hides a failure.

## Decisions and assumptions (with labels)
Tried in the spec phase on Node.js 26.13.1, in memory, with invented keys and localhost servers. The library itself was
not run, so what this means for the library is [L]:
- A plain `fetch` repeats a POST with its key header at another origin after a 307. A replacement that refuses every
  other origin and sets `redirect: "error"` stops it: the second server got no request.
- Under `--permission` with `--allow-net` and `--allow-addons`, reading a file, starting a process and starting a
  worker thread were refused, and `fetch` worked. Node.js warns that add-ons can get around the model and that
  `--allow-net` is experimental. `--allow-net` was used without a host, so it does not limit the network to one server.
  Limits on writing were not tried.
- A child process with an empty environment gets messages from the app, and can end itself on the `disconnect` event.
  Tried with a normal disconnect, not with a killed parent process.
- `tls.setDefaultCACertificates` and the flag `--use-system-ca` exist; neither was tried with a certificate.

Ideas for the SPEC, not decided [U]:
- `open` also calls `sync()` after the download, so that the budget is as the server has it now and a failure shows
  before anything is written.
- If the process is not gone within the time limit, `close` gives `cleanup-failed` and keeps the folder and the lock.
- Calls before `open`, after `close`, after a time-out, or during another call give `failed`.
- Facts still missing: the fields and options of the library's account and transaction methods (date range, split
  entries), and its other dependencies. Add placeholders for these when the SPEC is written. [?]

Assumptions made when the task was created:
- Risk is `security`: the task covers the API key, the encryption password, network access, a child process, a new
  dependency and an unencrypted budget copy on disk. Amounts pass through unchanged. [U]
- `allow_deps: false`: this task writes no code. The implementation task needs `allow_deps: true`, with a version
  that is at least 7 days old. [L]
- ADR 0015, ADR 0016 and the requirements in "The client" are the starting point and are not reopened, unless a
  checked fact contradicts them. [U]

Fact checked since T051: `actual.api.redirects` [V]. The library follows redirects, also to another host or from
https to http, and then still sends the API key. This conflicts with the requirement that the key goes only to the
configured server, unless the client prevents it. The SPEC's open questions still show the fact as [?] and should be
updated.

Questions for the spec phase:
- How a redirect is refused or made harmless, so that the key never leaves the configured server. [?]
- Whether the library works on the Node.js version in `package.json`, and what its indirect dependencies are. [?]
- Whether the library works under Node's permission model, which could limit its process to the work folder. [?]
- How a server certificate from a private authority is accepted, when the process inherits no environment. [?]
- How the child process notices that the app's process is gone, and how `close` makes sure that it has ended before
  the work folder is removed. [?]
- How messages from the child process are checked before the app uses them. [?]
- How the parts that use the library are tested without a real server or real credentials. [?]
- Very long record ids as `imported_id` are untested. If they do not fit, a shorter form is needed, which also
  changes § Push. [?]
- Whether the task should be split, for example into the process and the calls to the library. T051 was split for
  its size. [U]
