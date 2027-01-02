# src/secret-refs

Purpose: Resolves the config's `secret:<name>` references to values, one file per secret in a private directory (ADR 0012).
Read SPEC.md first. Public API: `src/secret-refs/index.ts` (nothing else is imported from outside).

## Invariants
- Fails closed: no default directory, no fallback source, no partial value.
- Errors and messages carry the secret's name at most, never a value, a part or length of it, or a path.
  An invalid reference is not repeated: it could be a pasted secret.
- A secrets directory inside this repository is refused, also through a symbolic link.
- A file that other users can access, or the group can write, is refused. So is a symbolic link.
- Read only: never creates, changes or deletes a file. Never logs, never uses the network, never caches.
- No real credentials. Tests use invented secrets in temporary directories; fixtures carry "_synthetic": true.

## Imports
- May import: `src/core/index.ts`, `src/config/index.ts`; `node:fs`, `node:path`.
- Must not import any other module, nor another module's internal files.
- Imported only by entry points (composition roots): `src/planner-web/run.ts`, `src/push-command` (T061),
  the files of `src/consent-command` that T074 builds, not those of T073, `src/import-command/start.ts` (T080),
  `src/check-command/start.ts` (T093), `src/backup-command/start.ts` (T119), `src/loan-command/start.ts` (T146),
  `src/alert-command/start.ts` (T192), and `src/tax-command/start.ts` once it is built (specified by T211) (SR1).
  Other modules get ready values as arguments.

Test only this module: `pnpm test -- src/secret-refs`
