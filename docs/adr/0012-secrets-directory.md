# ADR 0012: Secrets as files in a private directory, resolved by entry points

- Status: accepted (2026-12-22, owner)
- Date: 2026-12-16

## Context

The instance config holds only `secret:<name>` references (ADR 0006). The first command that needs
the values behind them is the planner page (T032), and bank adapters and the Actual Budget sync will
follow. The values must stay out of the repository, logs and error messages. A compromised dependency
is the most likely risk in the threat model (research summary §6) [L]. Environment variables are
inherited by child processes and can end up in crash dumps [L]; a single secrets file gives every
command all secrets.

## Decision

- Each secret is one file. Its name is the name in the reference, and the directory comes from the
  environment variable `FINANCE_SECRETS_DIR`. There is no default and no other source.
- A new module, `src/secret-refs`, resolves references. Only entry points import it; they pass ready
  values to the other modules. (The name `secrets` is not used, because git ignores every directory
  with that name.)
- A secrets directory inside this public repository is refused, so a secret cannot be committed by
  mistake.
- It fails closed. Files that other users can access or the group can write are refused, as are
  symbolic links. Errors name the secret at most, never a value or a path.
- The app never creates or changes a secret. The store key is 64 hex digits that the user generates.

## Consequences

- Works with service managers and containers that provide secrets as files [L], and by hand.
- Each command reads only the secrets it needs.
- Anyone who can read files as the app's user can read the secrets. Encrypting them is left to the
  host.
- A lost store key makes the saved scenarios unreadable; backing it up is part of the private setup.

## Sources

- ADR 0006 and ADR 0011; `src/config/SPEC.md` § Instance config (`SecretRef`).
- `docs/research/public-summary.md` §6, threat model (checked 2026-12-05) [L].
- `src/secret-refs/SPEC.md` § Resolving references (T032, draft).
