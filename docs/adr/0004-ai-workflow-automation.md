# ADR 0004: AI workflow automation

- Status: accepted
- Date: 2026-12-06
- Changed by: ADR 0021, which replaces the human gates in unattended runs (2026-12-26)

## Context

The code is written by AI agents and checked by one human. Long sessions lose context, agents drift
from specs, and a public repository makes any leak permanent. The workflow must make the right step
the easy one and stop at the points where a human must decide.

## Decision

- A runner (`pnpm task <id>`) starts a fresh Claude Code session for each task phase
  (spec, tests, plan, implement, review), with the matching role agent and skills.
- Human gates: spec, tests, plan and merge. Approved tests are not edited during implementation.
- Hooks inject the task and phase at session start, block writes that break the hard rules, and run
  `pnpm check:fast` when a session stops.
- Deterministic checks (types, lint, tests, golden tests, fixture flags, gitleaks, public-check) decide
  pass or fail; an agent's opinion never does.
- Each session ends with a hand-off in the task file; `docs/STATUS.md` holds project state.
- Details: `docs/ai-workflow.md`.

## Consequences

- More ceremony per task, in exchange for small reviewable steps.
- Runner, hooks and agent definitions are protected paths that agents may not edit.
- Human gates are the bottleneck by design.

## Sources

- Claude Code documentation (sub-agents, skills, hooks, settings, CLI reference), checked 2026-12-06;
  claims and results in `docs/tooling.md`.
