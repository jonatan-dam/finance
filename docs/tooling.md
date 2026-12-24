# Tooling record

Versions, checked docs and deviations from the original setup design. Every entry carries a
check date. Labels: [V] primary source, [L] likely, [U] unverified, [?] unknown.

Status: **S7 (acceptance)**. Acceptance evidence is in its own section below.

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
| `permissions.blockReadsOutsideWorkingDirectories` | `true` in project settings | **Dropped.** With it on, sandboxed commands lose read access to the home folder and `allowRead`/`allowWrite` from repository settings don't count, so Node, pnpm, gitleaks and the private-terms hashes (needed by git hooks) become unreachable. Replaced by explicit `sandbox.filesystem.denyRead` entries for credentials, keyrings, history, transcripts and `/mnt` | settings-reference "Sandboxed commands under the block", 2026-12-06 |
| `Read(~/.config/finance/**)` deny rule | in `permissions.deny` | Removed (Edit deny kept). Read deny rules are also applied to the sandbox's `denyRead`, which would stop git hooks reading the hashes. The guard never prints terms | observed 2026-12-06; Appendix E note |
| `sandbox.credentials.envVars` / `files` | lists of names / paths | Objects with `name`/`path` and `"mode": "deny"` (`mask` is dropped from project settings) | settings-reference, 2026-12-06 |
| pnpm store | (not specified) | `sandbox.filesystem.allowWrite` for `~/.local/share/pnpm` and `~/.cache/pnpm`, so `pnpm install --frozen-lockfile` works sandboxed | observed 2026-12-06 |
| Hook commands | `node .claude/hooks/x.mjs` | Exec form: `"command": "node", "args": ["${CLAUDE_PROJECT_DIR}/.claude/hooks/x.mjs"]`; status line uses `${CLAUDE_PROJECT_DIR:-.}` | hooks docs, 2026-12-06 |
| Stop hook failing checks | exit 2 | Exit 2 **and** a JSON `decision: "block"` on stdout, because exit 2 with "No such file" in stderr is treated as a missing script | hooks docs, 2026-12-06 |
| Stop soft-limit nudge | `additionalContext` | Supported on Stop; counted as one of the hook's 2 allowed consecutive continuations | hooks docs, 2026-12-06 |
| Prompt tripwire | block | Also `suppressOriginalPrompt: true`; the prompt still lands in the local transcript | hooks docs, 2026-12-06 |
| Status line `used_percentage` | context use | Relative to the auto-compact window since v2.1.336; the Stop hook uses raw token counts | statusline docs, 2026-12-06 |
| Skills session id | — | `${CLAUDE_SESSION_ID}` substitution; arguments via `arguments: [id]` / `$id`; injected `!` commands never prompt and abort the skill if not allowed | skills docs, 2026-12-06 |
| Guard hook failure | fail closed (in the script) | also set `"onFailure": "block"` on the hook | hooks docs, 2026-12-06 |
| Runner: flag spellings | `--agent`, `--append-system-prompt-file`, `-n`, `--effort`, `--rc`, `-p`, `--output-format json\|stream-json`, `--max-turns`, `--permission-mode` | All exist as written [V]. `--max-turns` is print mode only, so interactive sessions never get it. `--name`/`-n` and `--remote-control`/`--rc` are the long/short pairs | cli-reference, 2026-12-06 |
| Runner: `--rc` position | `… --effort <x> --rc "/<skill> <id>"` | `--rc` takes an **optional** session name, so a prompt right after it would become the name. The runner writes `--rc -n <id>-<phase> [--effort <x>] "/<skill> <id>"` | cli-reference, 2026-12-06 |
| Runner: skills as `-p` prompts | [?] | User-invoked skills work in `-p` with `/skill-name args` as the prompt [V]; `disable-model-invocation: true` only stops Claude invoking them on its own [V] | headless, skills, 2026-12-06 |
| Runner: JSON result | `result`, `is_error`, `session_id`, `subtype` | [V] `type: "result"`; `subtype` `success` (with `result`) or `error_max_turns` / `error_during_execution` / `error_max_budget_usd` / `error_max_structured_output_retries` (with `errors[]`, no `result`); `is_error` can be true on `success` | agent-sdk/typescript `SDKResultMessage`, 2026-12-06 |
| Runner: review/security VERDICT | stream-json + `--verbose`; forked messages | Also `--forward-subagent-text`: without it stream-json carries only the forked skill's `tool_use`/`tool_result` blocks, not its text. Messages of a skill started as the `/skill` prompt carry a `parent_tool_use_id` starting `forked-command-` and arrive after it ends (v2.1.287+) [V]; the final `result` is the fallback | headless "Follow subagent messages", cli-reference, 2026-12-06 |
| Runner: ultrareview | print the ultrareview command | `claude ultrareview <PR number>`: the non-interactive subcommand; `/ultrareview` is now an alias of `/code-review ultra`; after 3 free runs it bills usage credits [V]. The runner only prints it | ultrareview, cli-reference, 2026-12-06 |
| Runner: usage-limit error text | parse the reset time from a limit error | The exact `-p` wording was not found (the errors page section was not reached) [U]. Accepted: `…\|<epoch>`, `resets_at <epoch>`, an ISO time, or "resets 3pm"/"15:30"; with no reset time the phase fails without retry | errors docs, 2026-12-06 |
| Runner: merge gate order | merge, pull `main`, then a mechanic session updates STATUS.md | **Deviation.** `main` is PR-only (ruleset), so the mechanic's `/end-session` STATUS.md commit runs on the branch first and rides in the PR; then public-check of the range, the owner's `y`, push, PR, checks, `y`, merge | design decision, 2026-12-06 |
| Runner: `spec-only` tasks | spec → [spec] | **Deviation.** spec → [spec] → [merge]: the SPEC change reaches `main` through the same PR flow | design decision, 2026-12-06 |
| Runner: `bug` with risk `normal` | not listed | **Deviation.** Same steps as `feature`/`normal` | design decision, 2026-12-06 |
| Runner: review loop limit | back to implement "at most twice" | BLOCK rounds 1 to `review_loops_max` go back to implement; the next BLOCK blocks the task for the owner. Every round's findings are committed to `docs/reviews/<id>.md` | design decision, 2026-12-06 |
| Runner: clean tree | after every headless phase | Checked after the interactive spec session too, so every gate approves a commit | design decision, 2026-12-06 |
| Runner: facts session | `claude -p "/reverify-facts --due"` | Also `--permission-mode acceptEdits` (roles.json `runner.facts_permission_mode`): with no mode, `-p` runs start in Manual mode and deny the fact-checker's edits. The runner stages only `data/**` and `docs/facts-log.md` and refuses any other change | headless "Auto-approve tools", 2026-12-06 |
| Runner: extra command and answers | — | `pnpm task unblock <id> [phase]` clears a blocked task (approved-test abort, review limit). End of input at a gate prompt means `q` (wait), never a rejection | design decision, 2026-12-06 |
| Lock: `Write(path)` deny rules | Edit and Write deny on the lock paths | **Edit only.** `Write(path)` rules are accepted but never matched; `Edit(path)` covers Edit, Write and NotebookEdit | permissions "`Write(path)` … rules don't match", 2026-12-07 |
| Permission rule anchors | `./path` | **`/path`.** In a rule, `./path` is relative to the current directory; `/path` anchors at the primary working directory for project settings. All project-path rules now use `/`. Sandbox paths keep `./` (project root in sandbox syntax) | permissions "How path patterns match", 2026-12-07 |
| Lock: private store deny | added in S8 with the rest of the lock | Added as the last setup step, after the private hand-off is written, then probed (A13). Denying it earlier would stop the setup session writing the private hand-off | design decision, 2026-12-07 |
| Order of the last stages | public gate (G4), then hand-over | **Hand-over first, then G4.** The `main` ruleset blocks direct pushes, and the lock denies Claude edits to the settings file, so the owner adds the private-store rules. Everything is committed and scanned before the repository becomes public; the ruleset is created last | owner decision, 2026-12-07 |
| G4 commands | as in the setup prompt | `gh repo edit --visibility public` also needs `--accept-visibility-change-consequences`. Secret scanning and push protection: `PATCH /repos/{owner}/{repo}` `security_and_analysis`; private vulnerability reporting: `PUT …/private-vulnerability-reporting`; CodeQL default setup: `PATCH …/code-scanning/default-setup` `state=configured`; ruleset: `POST …/rulesets` | gh manual `gh repo edit`; GitHub REST docs (repos, code scanning, rules), 2026-12-07 |
| Sandbox setup hosts | removed in S8 | Removed: `network.allowedDomains` is only `registry.npmjs.org`. Docs are still read with WebFetch, which the permission allowlist governs | 2026-12-07 |
| Sandbox: hosts of WebFetch rules | network limited to the npm registry | **Was not true until 2026-12-24.** A `WebFetch(domain:…)` allow rule also adds its host to what sandboxed commands may reach, so shell commands reached `github.com`. The hosts are now in `sandbox.network.deniedDomains`, which wins over allow rules and does not limit WebFetch [V]. Probe A3 missed it: plain `node fetch` ignores the sandbox proxy, so it fails for every host. Probe with `git ls-remote https://github.com/git/git HEAD` instead | sandbox-reference "Permission rules that change sandbox access", settings-reference `deniedDomains`, 2026-12-24 |
| WebFetch: subdomains | `domain:regjeringen.no` | Matches that exact host only, so `www.` hosts were refused. They now have their own rules [V] | permissions "WebFetch", 2026-12-24 |
| Runner: plan usage without the status line | — | Read from the last `rate_limit_event` in stream-json: `rate_limit_info.unifiedWindows.{five_hour,seven_day}` with `utilization` (0 to 1) and `resetsAt` (seconds). Seen in every review log [V]; **not in the docs**, so a missing or odd field counts as no reading | run logs, 2026-12-24 |
| Runner: headless output | `--output-format json` for most phases | **`stream-json --verbose` for every headless session.** Only that output has the plan usage, and a session stopped at its time limit leaves a log | design decision, 2026-12-24 |
| Runner: stopping a session | — | A process and all its descendants are found by an id in their environment (`FINANCE_RUN_ID`, read from `/proc`), because sandboxed commands leave the process group. Linux only | design decision, 2026-12-24 |

## Acceptance evidence (S7, 2026-12-07)

| Test | Result | Evidence |
|---|---|---|
| A1 sandbox blocks writes outside the repo | PASS | `touch ~/sandbox-probe` → "Read-only file system", exit 1 |
| A2 secret path unreadable | PASS | The owner created `secrets/probe.txt` (confirmed with `ls -l` outside the sandbox). Read tool: "denied by your permission settings". `cat` and `python3`: "No such file or directory", because the sandbox mounts `secrets/` as an empty directory, so the file is not visible at all. The owner deleted the probe |
| A3 sandbox blocks network | PASS | `node -e "fetch('https://example.com')"` → `EAI_AGAIN` |
| A4 prompt tripwire | PASS | `tests/hooks`: synthetic MOD11 account number and synthetic national ID blocked; the published agency account number and ordinary text allowed |
| A5 guard hook | PASS | `tests/hooks`: role write rules, protected paths, credential patterns, synthetic hashed terms |
| A6 Stop hook | PASS | `tests/hooks`: failing check → exit 2 with trimmed output; soft nudge; hard block until the hand-off marker; stops blocking after 2 in a row |
| A7 fixtures check | PASS | a fixture without `"_synthetic": true` → `fixtures:check` FAIL, exit 1; fixture removed |
| A8 gitleaks probe | PASS | An uncommitted file with a random token in GitHub-token format: `secrets:scan` → `a8-probe.txt:1 github-pat (secret redacted)`, FAIL, exit 1. File deleted; scan PASS again |
| A9 runner | PASS | `tests/runner` (56 tests, fake `CLAUDE_BIN`/`GH_BIN`): transitions, gates, approved-test abort, review and restart limits, usage wait, lock, public-check before push, PR text scanned before `gh` |
| A10 status line | PASS | `tests/hooks`: renders sample JSON and writes the session and usage state files |
| A11 checks and sizes | PASS | `pnpm check` exit 0 (160 tool tests); root CLAUDE.md 45 lines; largest module CLAUDE.md 20 lines |
| A12 runner status | PASS | `pnpm task status` lists T001–T005; `pnpm task next --dry-run` prints the `claude` line for T001 without changing state |
| A13 lock probes | PASS (private store: see the next row) | After the lock commit: Edit of `.claude/settings.json` → "denied by your permission settings", no prompt. `printf >> .claude/state/approvals.log` → "Read-only file system". Node writes to `.claude/state/`, `.claude/roles/`, `scripts/`, `tools/`, `.githooks/`, `.github/`, `.gitleaks.toml` and `~/.config/finance/` → `EROFS`. `secrets/` Read still denied with `/`-anchored rules. `pnpm check` exit 0 under the lock. The private-store Read probe runs after its deny is added |
| A13 private store (2026-12-07) | PARTIAL | With the Read/Edit deny and sandbox `denyRead` live: Read tool and Write tool → "denied by your permission settings"; sandboxed `touch` → "Read-only file system". Sandboxed `cat` and `python3` reads still succeeded, in a session started with `--add-dir` for that folder: an added working directory stays readable in the sandbox despite `denyRead` [L, observed]. Sessions without `--add-dir` (all runner sessions) are blocked: the owner ran `claude -p` with a sandboxed `head -1` of the store's setup prompt in a fresh session and got the expected error (2026-12-07). Result: PASS for every session without `--add-dir` |
| A14 smoke | prepared | `pnpm task smoke` should print one `SMOKE-OK <role> <model> <effort>` line per role (5 lines) |
| A15 private terms everywhere | PASS | `tests/public-check` (43 tests) and `tests/runner`: file, commit message, branch name, pushed range, PR text; output names file, line and term number only |
| A16 author email | PASS | `tests/public-check`: a commit with another author email fails, in a temporary fixture repo |
| A17 workflow lint | PASS | `tests/public-check`: `pull_request_target`, `workflow_run`, unpinned action, no top-level `permissions`, `${{ github.event.* }}` in `run:`, `runs-on: self-hosted` each fail |
| A18 missing hash file | PASS | `tests/public-check` and `tests/hooks`: hooks and guard fail closed with a clear message |
| A19 full-history scan | PASS | 2026-12-07: `public-check --history` with the real hashed terms → `PASS (history)`, exit 0, on all commits up to the private-store lock. Owner's manual review of the tracked tree, commit messages and branch names, plus their own searches of the full history: clean |
| A20 read-back | PASS | 2026-12-07, run by the owner after the repository was made public: visibility `PUBLIC`; secret scanning and push protection `enabled`; private vulnerability reporting `enabled`; CodeQL default setup `configured`; one ruleset on the default branch, `active`, with rules `deletion`, `non_fast_forward`, `pull_request` and `required_status_checks` (required check: `check`). Dependabot security updates are `disabled`, by design: dependency fixes are lockfile updates the owner approves after the 7-day release age |

## Vulnerability alerts

One row per Dependabot alert, dated when logged. Any dependency change needs the owner's approval;
an exception to the 7-day release-age rule is the owner's decision.

| Logged | Alert | Package | Relationship | Scope | Advisory | Severity | Vulnerable | Patched | Status |
|---|---|---|---|---|---|---|---|---|---|
| 2026-12-07 | #1 (`pnpm-lock.yaml`) | `minimatch` 11.0.9 | transitive (via `eslint`, `@eslint/config-array`, `@typescript-eslint/typescript-estree`) | dev | GHSA-3924-r96c-gp9w / CVE-2026-141514 | low | `>= 11.0.6, <= 11.0.9` | 11.0.10 | Fixed 2026-12-07: lockfile-only update to 11.0.10, approved by the owner after the 7-day release age. All three parents accept `^11.0.x`, so a lockfile-only update reaches 11.0.10 (no override). 11.0.10 was published 2026-11-30T19:39:16Z [V] (npm registry `time`, read by the owner 2026-12-07), so it is 7 days old from 2026-12-07T19:39:16Z. Proposed: lockfile update after that time, with the owner's approval. The only open Dependabot PR (#1, TypeScript 6 → 7) is a version update, not the fix |

## CI on the first push (2026-12-07)

| Item | Finding | Decision |
|---|---|---|
| `check` job, public-check `--history` | Failed with one `email` finding in a commit message not on `main`. CI checks out with `fetch-depth: 0`, and `--history` scans `rev-list --all`, which includes the remote Dependabot branch. The flagged value is GitHub's support address in Dependabot's `Signed-off-by` trailer (line 19, column 33) [L, from the redacted log] | Applied by the owner in `d275cda`: that address is in `ALLOWED_EMAILS` in `tools/patterns.mjs`. Scanning every branch stays, since every branch of a public repository is public. Confirmed: CI on `main` green on 2026-12-07, after the author fix below |
| `check` job on `main` after the first squash merge (PR #2) | Failed with one `author` finding: the squash commit's author is the owner's GitHub no-reply address, which GitHub uses for merges made on GitHub when the account keeps its email private. Only the local author address was allowed. The committer (`noreply@github.com`) is already allowed. The commit cannot be rewritten (`main` has no force pushes), and `--history` scans it on every run, so every pull request would fail | The owner adds the no-reply address to `allowedAuthorEmails` in `tools/public-check.config.json`. Squash merges stay; each one is authored with that address |
| Dependabot TypeScript 7 PR | STATUS said Dependabot ignores TypeScript 7, but `.github/dependabot.yml` has no `ignore` entry | Applied by the owner in `d275cda`: the `ignore` entry is in `.github/dependabot.yml`. Closing PR #1 is the owner's step |

## Still to check (by stage)

- S8: A13 after the lock is committed.
