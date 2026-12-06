# ADR 0001: Stack

- Status: accepted
- Date: 2026-12-06

## Context

The app is a small, long-running service that handles money, tokens and tax rules. It must be easy to
check by deterministic tools, because most code is written by AI agents and reviewed by one human.
Strict typing, fast tests, property-based tests and schema validation at every boundary matter more
than raw speed. `@actual-app/api` is a JavaScript package, so a TypeScript service talks to Actual
without a bridge.

## Decision

- TypeScript 6.0.x on Node.js 26 LTS (pinned in `package.json` `engines`).
- pnpm 12 (pinned through `packageManager`).
- vitest for tests; fast-check for property-based tests (money, amortisation, tax).
- zod for runtime validation of config, facts and every external response.
- Biome for formatting only; ESLint with typescript-eslint `strict-type-checked` for linting.
- Exact versions are pinned and must be at least 7 days old when added (root `CLAUDE.md`).
  Exact package versions are recorded in `docs/tooling.md` when they are installed.

## Consequences

- One language for the service, the tests, the runner and the hooks.
- Two tools touch style (Biome formats, ESLint lints); their rule sets must not overlap.
- Type-checked lint is slower; `pnpm check:fast` limits it to changed files.
- Node 26 LTS support window bounds the upgrade schedule [L].

## Sources

- Node.js release schedule, nodejs.org (checked 2026-12-06; installed version and checksum in `docs/tooling.md`).
- pnpm release on the npm registry (checked 2026-12-06; see `docs/tooling.md`).
- TypeScript, vitest, fast-check, zod, Biome and typescript-eslint project documentation: exact versions
  to be checked and recorded when installed [?].
