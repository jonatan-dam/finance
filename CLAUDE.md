# Finance

A self-hosted personal-finance overview for Norway: an ingestion service, Actual Budget,
and loan and tax modules. Priorities: privacy and security, then accuracy, then convenience.

## Hard rules
- This repository is PUBLIC. Files, commit messages, branch names and PR text are published
  permanently. Never write anything about the owner: which banks or loans they have, income,
  balances, personal dates, employer, municipality, hosts, IPs, account, client or app IDs, or emails.
  Write about "the user of the app". Owner-specific settings are instance config, outside this repo.
- If a guard blocks a write, rephrase generically. Never work around a guard.
- Never ask for, handle or test with real credentials, BankID, account numbers or real financial data.
  Synthetic data only; every fixture carries "_synthetic": true.
- This machine is for development only. Never contact production, never ssh, never deploy.
- Money is integer øre. Never use floating point for money.
- No rate, limit or tax value as a literal in code. Read it from data/ by fact id.
- Labels: [V] primary source, [L] likely, [U] unverified, [?] unknown. Never upgrade a label
  without a dated primary source. Write "unknown" rather than guess.
- No new dependency unless the task allows it; versions must be at least 7 days old.
- Never edit approved tests during implementation. If a test looks wrong, stop and say so.
- Never push or merge, and never edit .claude/settings*.json, .claude/hooks/, .claude/agents/,
  .claude/skills/, .claude/state/, scripts/, .githooks/ or .github/.

## Commands
- pnpm check:fast        type check + tests for changed files (the Stop hook runs this)
- pnpm check             everything: types, lint, all tests, golden, fixtures, secrets, public:check
- pnpm test -- <file>    one test file
- pnpm facts:due         facts whose check date has passed

## Where things are
- Your task and phase are injected at session start; task files are in docs/tasks/.
- Module rules: src/<module>/CLAUDE.md. Spec: src/<module>/SPEC.md. Read it before changing behaviour.
- Decisions: docs/adr/. Project state: docs/STATUS.md.
- Background facts: docs/research/INDEX.md. Read only the section you need.
- Facts: data/facts.json. Tax rules: data/tax/<year>.json. Example config: config/example.json.

## Working style
- One task phase per session. End with /end-session.
- At the context limit the Stop hook asks you to hand off; do so. A fresh session continues.
- Unsure about a fact: /reverify-facts in a session with web access; in a runner role session, ask
  the owner to run `pnpm task facts <fact-id>`. Unsure about intent: ask.
- A procedure repeated twice: /propose-skill.

# Compact instructions
Keep: task id, phase, spec section, decisions with labels, failing checks, files changed, next step.
Drop: exploration output and superseded attempts.
