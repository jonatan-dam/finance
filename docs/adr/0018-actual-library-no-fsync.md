# ADR 0018: The Actual library's process saves files without fsync

- Status: accepted (owner, 2026-12-21, in the T058 implement phase)
- Date: 2026-12-21

## Context

ADR 0017 runs the Actual library under Node's permission model and says the limits are not loosened silently if the
library does not work under them. With the permission model on, Node.js refuses every fsync call with
`ERR_ACCESS_DENIED` ("fsync API is disabled when Permission Model is enabled"), whatever paths are allowed [L, tried on
Node.js 26.13.1 on 2026-12-21]. The library saves its budget files (first `metadata.json`) through an atomic-write
helper that calls `fs.promises.writeFile` with `flush: true`, then `chmod` and `rename` [V, read in the dist code of
`@actual-app/api` 26.12.0 on 2026-12-21]. Every save fails; the library retries 20 times (about 9 s) and gives up, so
`open` gives `failed`. Without the permission model the same steps succeed [L, tried 2026-12-21]. Plain `writeFile`,
`chmod`, `rename`, `realpath`, `stat` and `mkdir` work under the limits [L, tried 2026-12-21].

## Decision

- All limits of ADR 0017 stay. The permission model is not turned off, and the library is not patched.
- Before the library loads, the program replaces `fs.promises.writeFile` in its own process with one that removes the
  `flush` option and passes everything else on unchanged. Nothing else in `fs` is changed.
- The replacement lives in one small module in `src/actual-sync` that the app's library program imports first. The
  test programs with the real library (B11, B14) import the same module, so the tests run the app's own fix. This
  changes approved tests; the owner approves that change in a tests phase.
- A test shows that `writeFile` with `flush: true` is refused under the limits, and one that the library saves its
  files with the replacement, so an upgrade of Node.js or the library that changes either shows up.

## Consequences

- The library works under the limits of ADR 0017.
- Files in the work folder are not flushed to disk. A power cut during a run can leave a broken budget copy. The copy
  is temporary, removed on `close` and downloaded again on the next run (ADR 0015), so nothing is lost [L].
- The fix depends on a library internal: if the library writes in another way (for example `fs.writeFileSync` with
  `flush`, or a `FileHandle.sync`), it breaks again. The tests with the real library show it.
- The SPEC (§ Library calls) and the B15 list of files change in a spec phase before the code.

## Sources

- `@actual-app/api` 26.12.0, `dist/index.js`, `atomicWriteFile` (from `loot-core/src/platform/server/fs/atomic-write.ts`),
  read 2026-12-21 [V].
- Node.js 26.13.1, run with `--permission` on 2026-12-21: fsync refused, other file calls allowed [L]; the Node.js
  permission documentation was not re-read for this ADR [U].
- ADR 0015, ADR 0016, ADR 0017; `src/actual-sync/SPEC.md` § The client.
