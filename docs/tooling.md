# Tooling record

Versions, checked docs and deviations from the original setup design. Every entry carries a
check date. Labels: [V] primary source, [L] likely, [U] unverified, [?] unknown.

Status: **draft (S0)**. Acceptance evidence (A1–A20) is added in S7.

## Installed toolchain (dev machine: WSL2 Ubuntu)

| Tool | Version | How verified | Checked |
|---|---|---|---|
| Claude Code | 2.1.337 | `claude --version` | 2026-12-06 |
| Node.js | 26.13.1 (LTS "Lithium", security release of 2026-11-10) | SHA-256 from `SHASUMS256.txt`; that file's GPG signature checked against nodejs/release-keys (active keys): good signature | 2026-12-06 |
| npm (bundled with Node) | 11.20.0 | ships with Node | 2026-12-06 |
| pnpm | 12.24.0 (published 2026-11-26) | npm registry sha512 integrity; installed with `--ignore-scripts` | 2026-12-06 |
| git | 2.53.0 | `git --version` | 2026-12-06 |
| gh | 2.106.1 | `gh --version` | 2026-12-06 |
| gitleaks | 8.30.1 (latest release, 2026-03-21), in `~/.local/bin` | SHA-256 matches `gitleaks_8.30.1_checksums.txt` and the GitHub release asset digest | 2026-12-06 |

Why not the newest versions: the dependency-age rule (at least 7 days) is applied to the toolchain
too. Node 26.14.0 (2026-11-30, not a security release) and pnpm 12.25.x–12.27.0 were younger
than 7 days on 2026-12-06. Revisit after 2026-12-07.

## Dependency versions chosen (newest release at least 7 days old on 2026-12-06, npm registry)

| Package | Version | Note |
|---|---|---|
| typescript | 6.0.3 | 7.0.2 is latest, but typescript-eslint 8.74 needs `>=4.8.4 <6.1.0` [V, npm metadata] |
| typescript-eslint | 8.74.0 | peer eslint `^8.57.0 \|\| ^9.0.0 \|\| ^10.0.0` [V]: ESLint 10 is supported (was [?]) |
| eslint | 10.16.0 | — |
| vitest | 5.1.2 | — |
| fast-check | 4.11.0 | — |
| zod | 4.6.7 | — |
| @biomejs/biome | 2.6.9 | 2.6.10 was younger than 7 days |
| @types/node | 26.6.11 | not in the original dependency list; needs the owner's approval |

`@eslint/js` is not used: typescript-eslint's own configs suffice, and its 10.x line was younger than 7 days.

## Docs checked

Claude Code docs, fetched as `https://code.claude.com/docs/en/<page>.md` on 2026-12-06 (Claude Code
2.1.337): memory, context-window, best-practices, costs, sub-agents, skills, hooks, hooks-guide,
statusline, settings, settings-reference, permissions, permission-modes, sandboxing, cli-reference,
headless, commands, remote-control, model-config, data-usage, env-vars, plugins/security.

| Claim the design relies on | Result | Source |
|---|---|---|
| A non-empty agent body replaces the default system prompt | [V] | sub-agents |
| `--append-system-prompt-file` appends to the default prompt | [V] | cli-reference |
| SessionStart accepts `additionalContext` and `sessionTitle` | [V] | hooks |
| Stop hooks: after 8 consecutive continuations Claude Code ends the turn | [V] | hooks |
| Hook input carries `agent_type`, including the `--agent` main session | [V] | hooks |
| Hooks can fail closed with `"onFailure": "block"` (v2.1.295+) | [V] new, adopted for the guard hook | hooks |
| Skills: `context: fork`, `agent`, `background: false`, `effort`, `disable-model-invocation`, `` !`cmd` `` injection | [V] | skills |
| Agent frontmatter: `model`, `effort`, `disallowedTools`, `omitClaudeMd` | [V] | sub-agents |
| Status line JSON has `rate_limits.five_hour/seven_day.used_percentage` and `resets_at` | [V] | statusline |
| `--remote-control` / `--rc` | [V] | cli-reference |
| `effortLevel` is ignored in user settings for Opus 5.5 and newer, honoured in project settings | [V] | settings-reference |
| Every settings key in the design exists: `availableModels`, `effortLevel`, `ultracode`, `autoMemoryEnabled`, `disableClaudeAiConnectors`, `cleanupPeriodDays`, `permissions.blockReadsOutsideWorkingDirectories`, `permissions.disableBypassPermissionsMode`, `permissions.disableAutoMode`, `sandbox.failIfUnavailable`, `sandbox.allowUnsandboxedCommands`, `sandbox.autoAllowBashIfSandboxed`, `sandbox.network.allowedDomains`, `sandbox.filesystem.denyRead/denyWrite`, `sandbox.credentials.envVars/files`, `statusLine.refreshInterval` | [V] | settings-reference |
| Sandbox paths: `~/` is home, `./` or no prefix is the project root (project settings); differs from permission-rule syntax (`//abs`, `/project-relative`) | [V] | settings-reference |

Other tools, checked 2026-12-06:

| Claim | Result | Source |
|---|---|---|
| pnpm 12 supply-chain settings `minimumReleaseAge`, `trustPolicy`, `blockExoticSubdeps` | [V] exist | pnpm.io/settings |
| pnpm 12 install-script allowlist | [V] `allowBuilds` (with `strictDepBuilds`); was [?] | pnpm.io/settings |
| Dependabot `cooldown` | [V] exists, version updates only; default cooldown 3 days even when unset; was [?] | docs.github.com dependabot-options-reference |
| gitleaks: `detect`/`protect` deprecated since v8.19.0; modes `git`, `dir`, `stdin`; `--redact`, `--no-banner`, `--log-opts`; `git --staged`/`--pre-commit` exist | [V] | gitleaks README at tag v8.30.1; `gitleaks git --help` |
| gitleaks honours inline `gitleaks:allow` comments unless `--ignore-gitleaks-allow` is passed | [V]; we always pass it, so an inline comment cannot silence a finding | gitleaks README v8.30.1 |

## Differences from the setup design

| Item | Design said | Docs say / decision | Source, date |
|---|---|---|---|
| Install-script allowlist | pnpm 12 setting [?] | `allowBuilds` | pnpm.io/settings, 2026-12-06 |
| Dependabot cooldown | [?] | supported; use `cooldown.default-days: 7` | docs.github.com, 2026-12-06 |
| Pre-commit secret scan | (not specified) | staged blobs are copied to a temp dir and scanned with `gitleaks dir`, so the scan sees exactly what is committed | design choice, 2026-12-06 |
| Guard hook failure | fail closed (in the script) | also set `"onFailure": "block"` on the hook | hooks docs, 2026-12-06 |

## Still to check (by stage)

- S6: GitHub docs listed in the design (Actions secure use, repo Actions settings, rulesets,
  disabling pull requests, push protection, private vulnerability reporting, commit email);
  `gh repo create` / `gh repo edit` manual pages.
