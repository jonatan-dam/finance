# ADR 0021: Tasks run in a loop without a person at the gates

- Status: accepted (2026-12-26, owner)
- Date: 2026-12-26
- Replaces: the "Human gates" line of ADR 0004, for unattended runs only

## Context

In the first 291 gate decisions a person rejected 12. Nine of those were faulty tests that the person had
approved before and that the coding session found by itself. Most of a task's time was waiting for an answer.

## Decision

- `pnpm task auto` runs task after task: due facts, the task in progress or the next one, new tasks for the
  next goal of `docs/ROADMAP.md`. It never asks.
- At a gate, a read-only reviewer session answers a fixed checklist with evidence, and the runner decides from
  the answers. The deterministic checks, frozen tests and privacy scan of ADR 0004 stay as they are.
- Reserved for the owner: the roadmap, dependencies, the runner and its checks, new hosts or ports, how
  secrets are stored, deleting stored data, decisions in accepted ADRs, and anything that needs real data
  or a person's eyes. Such a task is set aside with one question; the others go on.
- An unattended run may add a few lines to an accepted ADR when the status, the decision and every existing line
  stay as they are. The runner checks that, and the inbox lists the lines.
- A changed fact needs two checks that do not see each other. When both are texts from a primary source with
  the same numbers in other words, a reviewer compares the meaning by a fixed checklist.
- The loop runs in a clone of its own, and one marker file on the machine names it. It never deploys.
- Without `auto` or `--auto` the gates of ADR 0004 are unchanged.

## Consequences

- The reviewer is also an AI and can share the author's blind spots. Every decision taken without the owner is
  listed in the inbox, and one task is one commit on `main`, so it can be reverted alone.
- Text becomes public without a person reading it first. The privacy scan knows patterns and listed terms only.
- Specs follow the recommended options where the owner has said nothing.

## Sources

- The runner's own logs, counted on 2026-12-24.
- Claude Code documentation (CLI reference, authentication, errors), checked 2026-12-26.
