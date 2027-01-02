# Secret references: specification

Labels: [V] primary source, [L] likely, [U] unverified, [?] unknown.

## Purpose

Turns the `secret:<name>` references of the instance config into values (ADR 0012). Each value is one
small file in a private directory outside this repository. Only entry points (composition roots, such
as planner-web's `run.ts`) import this module. Every other module receives values that are ready to use
and never sees a reference's file. The module only reads, never logs, and fails closed: a problem gives
an error with the secret's name at most, never its value or a path.

## Public API (TypeScript signatures)

All exports go through `src/secret-refs/index.ts`.

<a id="resolving"></a>

### Resolving references

```ts
import type { MoneyResult } from "../core/index.js";

/** Name of the environment variable that holds the secrets directory; read only by entry points. */
export const SECRETS_DIR_ENV: "FINANCE_SECRETS_DIR";

/** Why the secrets directory cannot be used. Carries no path. */
export type SecretsDirError = {
  readonly kind:
    | "not-configured" | "dir-invalid" | "dir-not-found" | "dir-unreadable" | "dir-in-repository"
    | "dir-permissions";
};

/** Why one secret cannot be used. `name` comes from a valid reference; it is never the value. */
export type SecretError =
  | { readonly kind: "invalid-ref" }
  | {
      readonly kind:
        | "missing" | "unreadable" | "permissions" | "too-large" | "invalid-text" | "empty"
        | "invalid-path" | "invalid-key";
      readonly name: string;
    };

/** Reads secrets from one directory. Every call reads the file again; nothing is cached. */
export type Secrets = {
  /** The secret as text, without one trailing line break. */
  text(ref: string): MoneyResult<string, SecretError>;
  /** A secret that is an absolute path with no `..` segment. */
  path(ref: string): MoneyResult<string, SecretError>;
  /** A secret that is a key of exactly `bytes` bytes, written as hex digits. */
  key(ref: string, bytes: number): MoneyResult<Uint8Array, SecretError>;
};

/**
 * Opens the directory named by FINANCE_SECRETS_DIR. No default directory, no fallback. `repoDir` is the
 * absolute path of this repository; a directory inside it is refused.
 */
export function openSecrets(
  env: Readonly<Record<string, string | undefined>>,
  repoDir: string,
): MoneyResult<Secrets, SecretsDirError>;

/** One line for an error: the rule that failed, and the secret's name when there is one. */
export function formatSecretError(error: SecretsDirError | SecretError): string;
```

#### Rules

**Directory** (`openSecrets`), in this order:
1. `FINANCE_SECRETS_DIR` unset or empty: `not-configured`.
2. Not an absolute path, or with a `..` segment: `dir-invalid`.
3. The path does not exist: `dir-not-found`. It is not a directory, or cannot be inspected:
   `dir-unreadable`. A symbolic link to a directory is followed.
4. It is the repository's directory or lies anywhere below it: `dir-in-repository`. This keeps secrets
   out of reach of `git add`, whatever the directory is called. Both paths are compared after symbolic
   links are resolved (`realpath`) and by whole path segments. If either path cannot be resolved, the
   result is `dir-unreadable`.
5. The group or other users can write to it (`mode & 0o022` is not 0): `dir-permissions`. Others may
   be able to list it, since the names are not secret.

**Secret file** (`text`, and first in `path` and `key`), in this order:
1. The reference must match config's form, `^secret:[a-z0-9][a-z0-9-]*$`, else `invalid-ref`. This
   error carries no name, because a wrong reference could be a secret pasted by mistake. A valid name
   has no `/` or `.`, so it cannot lead out of the directory.
2. The file `<directory>/<name>` is opened with `O_RDONLY | O_NOFOLLOW | O_NONBLOCK`. `ENOENT` gives
   `missing`. Any other error gives `unreadable`, a symbolic link as the last path component included.
3. `fstat` of the open file: anything but a regular file gives `unreadable` (a named pipe never blocks).
   `mode & 0o027` not 0 gives `permissions`: other users have some access, or the group can write.
   Reading by the group is allowed, since some service managers provide secret files that way [U].
4. More than `MAX_SECRET_BYTES` bytes gives `too-large`. The read stops after `MAX_SECRET_BYTES + 1`
   bytes, so a file that grows is caught too. The file is always closed.
5. The bytes must be valid UTF-8 with no byte-order mark and no NUL character, else `invalid-text`.
6. One trailing `\n` or `\r\n` is removed, and nothing else: other spaces and line breaks are part of
   the value. If nothing is left, the result is `empty`.

**Typed values**:
- `path`: the text is absolute (`node:path` `isAbsolute`), has no `..` segment and no control character
  (U+0000–U+001F, U+007F), else `invalid-path`. Whether the path exists is not checked.
- `key`: the text is exactly `2 × bytes` hex digits in upper or lower case, else `invalid-key`.
  `bytes` is a positive safe integer; otherwise the call throws `RangeError` (a programmer error). Each
  call returns a fresh array, which the caller may overwrite after use.

**Messages** (`formatSecretError`): fixed text per kind, `secret "<name>": <rule>` or
`secrets directory: <rule>`. For `not-configured` the rule is `FINANCE_SECRETS_DIR is not set`, and
for `invalid-ref` the whole line is `invalid secret reference`. A message never holds a value, a part
of a value, its length, a path or a library message.

`MAX_SECRET_BYTES` is 65 536, a named constant in the module (a technical limit, not a financial
value) [U: decision].

## Acceptance criteria

### Resolving references (T032)

Tests use temporary directories and invented secrets only.

- [ ] SR1 `src/secret-refs/index.ts` exports exactly the names above. The module imports only
      `src/core/index.ts`, `src/config/index.ts`, `node:fs` and `node:path`, calls no function that
      writes, has no network access and no `console` call. Among the non-test files in `src`, only
      `src/planner-web/run.ts` and `src/push-command/command.ts` (T061) import it. Amended by T070: also the files of
      `src/consent-command` that T074 builds for §Start of a command; the test-writer of T074 updates the test. The files of
      T073 do not import it. For the test (T074): at least one non-test file of `src/consent-command` imports it, and none of
      `aggregator-options.ts`, `index.ts`, `read-bank-consent.ts`, `stored-document.ts` and `types.ts`, the files of T073.
      Amended by T079: also `src/import-command/start.ts`, the only file of that module that does. The test-writer of T080
      adds it to the list in the test. Amended by T090: also `src/check-command/start.ts`, the only file of that module that
      does. The test-writer of the task that builds the function (`src/check-command/SPEC.md` CK1) adds it to the list in the
      test. Amended by T118: also `src/backup-command/start.ts`, the only file of that module that does. The test-writer of T119
      (`src/backup-command/SPEC.md` BC1) adds it to the list in the test. Amended by T144: also `src/loan-command/start.ts`, the only
      file of that module that does. The test-writer of the task that builds the function (`src/loan-command/SPEC.md` LC1) adds it to
      the list in the test. Amended by T191: also `src/alert-command/start.ts`, the only file of that module that does. The
      test-writer of T192 (`src/alert-command/SPEC.md` AC1) adds it to the list in the test. Amended by T211: also
      `src/tax-command/start.ts`, the only file of that module that does. The test-writer of the task that builds the function
      (`src/tax-command/SPEC.md` TX1) adds it to the list in the test.
- [ ] SR2 `openSecrets`: an unset and an empty variable give `not-configured`; a relative path and a path
      with `..` give `dir-invalid`; a missing directory gives `dir-not-found`; a regular file gives
      `dir-unreadable`; modes `0o770` and `0o702` give `dir-permissions`; `0o700`, `0o750` and `0o755` pass.
- [ ] SR3 `text` returns the file's content. One trailing `\n` or `\r\n` is removed, a second one
      stays, and leading and trailing spaces stay.
- [ ] SR4 File modes `0o600`, `0o400`, `0o440` and `0o640` pass. `0o644`, `0o604`, `0o601`, `0o620` and
      `0o660` give `permissions`.
- [ ] SR5 A missing file gives `missing`. A directory, a symbolic link to a valid file, and a named
      pipe each give `unreadable`, and the call returns without blocking.
- [ ] SR6 A file of exactly 65 536 bytes passes and one of 65 537 gives `too-large`. Invalid UTF-8, a
      byte-order mark and a NUL each give `invalid-text`. An empty file and a file with only `\n`
      give `empty`.
- [ ] SR7 `"abc123token"`, `"secret:"`, `"secret:Upper"`, `"secret:../x"`, `"secret:a/b"` and `""` each
      give `{ kind: "invalid-ref" }` with no other field, and no file is opened.
- [ ] SR8 `path` accepts an absolute path that does not exist. It gives `invalid-path` for a relative
      path, a path with `..` and a text of two lines.
- [ ] SR9 `key(ref, 32)` returns the 32 bytes for 64 hex digits in lower, upper and mixed case. It gives
      `invalid-key` for 62, 63 and 65 digits, a non-hex character, a `0x` prefix and a space. Two calls
      return different arrays with equal content. `bytes` 0, -1 and 1.5 throw `RangeError`.
- [ ] SR10 `formatSecretError` gives one line for every kind. With distinctive values in the file, the
      directory path and an invalid reference, neither the error objects nor the messages contain any
      of them.
- [ ] SR11 A changed file gives the new value on the next call (no cache). No call changes a file's
      content, mode or modification time.
- [ ] SR12 Every synthetic example below passes as a test.
- [ ] SR13 With a temporary directory `R` as `repoDir`, each of these gives `dir-in-repository`: `R`
      itself, `R/keys`, `R/a/b`, and a symbolic link outside `R` that leads to `R/keys`. The same holds
      when `repoDir` is a symbolic link to `R`. A sibling whose name starts with `R`'s name (`R-keys`)
      and the parent of `R` pass this check. A `repoDir` that does not exist gives `dir-unreadable`.
      No error or message contains either path.

## Invariants

Property tests over generated synthetic names, contents, modes and references:

- No call throws for any string reference (only a wrong `bytes` argument throws).
- For any reference, every file opened is a direct child of the secrets directory.
- No directory at or below `repoDir` is ever opened as a secrets directory.
- A file with any of the mode bits `0o027` never gives a value.
- For any bytes `b` of length `n ≥ 1` with `2n ≤ MAX_SECRET_BYTES`, `key(ref, n)` of a file with the
  hex form of `b` returns `b`.
- No error object and no message contains a distinctive marker placed in a secret's value.
- The module never writes to disk, never logs and never uses the network.
- No real data or credentials. Every fixture carries `"_synthetic": true`.

## Synthetic examples

A temporary directory with mode `0o700`; files have mode `0o600` unless stated. `R` is another temporary
directory that stands for the repository.

| # | File and content | Call | Result |
|---|---|---|---|
| S1 | `example-text`: `synthetic value\n` | `text("secret:example-text")` | ok, `"synthetic value"` |
| S2 | `store-path`: `/var/lib/example-app/store/app.db\n` | `path("secret:store-path")` | ok, that path |
| S3 | `store-key`: `07` repeated 32 times | `key("secret:store-key", 32)` | ok, 32 bytes with the value 7 |
| S4 | `store-key`: `07` repeated 31 times | `key("secret:store-key", 32)` | `{ kind: "invalid-key", name: "store-key" }` |
| S5 | no file `store-key` | `key("secret:store-key", 32)` | `{ kind: "missing", name: "store-key" }` |
| S6 | `store-path` with mode `0o644` | `path("secret:store-path")` | `{ kind: "permissions", name: "store-path" }` |
| S7 | `store-path`: `store/app.db` | `path("secret:store-path")` | `{ kind: "invalid-path", name: "store-path" }` |
| S8 | any | `text("not-a-reference")` | `{ kind: "invalid-ref" }` |
| S9 | `FINANCE_SECRETS_DIR` unset | `openSecrets({}, R)` | `{ kind: "not-configured" }` |
| S10 | `FINANCE_SECRETS_DIR` is `R/keys`, an existing directory | `openSecrets(env, R)` | `{ kind: "dir-in-repository" }` |

## Config options

No option in the instance config. One environment variable, next to `FINANCE_CONFIG`:

| Name | Type | Default | Description | Synthetic example |
|---|---|---|---|---|
| `FINANCE_SECRETS_DIR` | absolute path | required, no default | Private directory, outside this repository, with one file per secret. The file name is the name in `secret:<name>` | `"/etc/example-app/credentials"` |

## Out of scope

- Creating, generating, rotating or encrypting secrets. The user of the app makes the files.
- Other sources: environment variables, a single secrets file (both decided against at the T032
  interview), a password manager, a command or a network secret store.
- Checking who owns a file or directory, access-control lists, or the modes of parent directories.
- Checking every reference in the config. An entry point resolves only the references it needs.
- Resolving the references of banks and Actual Budget; later entry points do that with this module.
- Clearing values from memory. A caller may overwrite a key array; strings cannot be overwritten.
- Detecting a secrets directory inside another git repository or a synchronised folder.
- Windows (the app runs on Linux).

## Open questions

- Whether the secret files of common service managers and containers pass the mode rule as they are
  [U]. If not, the user copies them or adjusts their mode in the private setup. Not blocking.
- Whether binary secrets are needed later, for example a key file that is not text [?]. `text` covers
  PEM keys.
