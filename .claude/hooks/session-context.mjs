#!/usr/bin/env node
// SessionStart (startup|resume|clear|compact): adds the session's working context for Claude:
// role and write scope, the public-repository rule, the session id and context limits, the
// current task file, the top of docs/STATUS.md and recent commits. Sets the session title to
// <task>-<phase> when both are known and no custom title exists. Stays under 10,000 chars.

import { spawnSync } from "node:child_process";
import { join } from "node:path";
import {
  emit,
  HARD,
  loadRoles,
  readInput,
  readText,
  relPath,
  repoRoot,
  sessionRole,
  SOFT,
  taskFile,
  taskId,
} from "./lib.mjs";

const MAX = 9500; // Claude Code's cap for additionalContext is 10,000 characters

const input = readInput();
const root = repoRoot(input);
const task = taskId();
const phase = process.env.FINANCE_PHASE || null;
let roles = null;
try {
  roles = loadRoles(root);
} catch {}
const role = sessionRole(input, roles);

const roleText = role
  ? `Role: ${role.name}${task ? `, task ${task}` : ""}${phase ? `, phase ${phase}` : ""}. ` +
    `This role writes only: ${role.cfg?.write_from_conflicts ? "the conflicting files" : [...(role.cfg?.write ?? []), ...(role.cfg?.write_from_task_paths ? ["the task's paths:"] : []), ...(roles?.common_write ?? []), "its own task file"].join(", ")}. ` +
    "The guard hook denies other writes and protected paths. " +
    "Never change type, risk, paths or allow_deps in the task file: the runner then blocks the task. " +
    "If one is wrong, say so in Progress and end as blocked."
  : "No role is set: this is an ad-hoc session. One task phase per session; end with /end-session.";

// Set by the runner when it starts a phase again: why the last session was not accepted.
const restartWhy = (process.env.FINANCE_RESTART_WHY ?? "").replace(/\s+/g, " ").trim();

// Set by the runner in an unattended run (pnpm task next --auto).
const unattended =
  process.env.FINANCE_AUTO === "1"
    ? "This run is unattended: nobody reads along or answers, and a fixed checklist takes the place of " +
      "the owner at the gates. Do not ask or wait. Where a skill says to ask the owner, take the option you " +
      "would recommend and record it in the task's Decisions with the label [U]. Open questions in an " +
      "approved plan: use the recommended answer of each. Reserved for the owner are: a new or updated " +
      "dependency; the runner, hooks, settings, CI, scanners, check configuration and existing package.json " +
      "scripts; a new outside host or listening port; how secrets or keys are stored; deleting or rewriting " +
      "stored data; changing what an accepted ADR decides (you may add a few lines to one, outside its status " +
      "and decision, when no existing line changes) or weakening a hard rule; anything that needs real credentials, " +
      "real data or a person's eyes. If you meet one, or are in doubt, write a line \"OWNER: <question> " +
      "Recommended: <your answer>\" in the task's Decisions, commit it, and end as blocked. Checks by hand " +
      'do not stop the work: list them in the task file under "Before first use".'
    : null;

const fixed = [
  "# Session context (from the SessionStart hook)",
  roleText,
  ...(restartWhy
    ? [
        `This phase runs again. The runner did not accept the last session: ${restartWhy.slice(0, 1000)}. ` +
          "Deal with that first. If you cannot, end as blocked and say why; the same reason twice stops the run.",
      ]
    : []),
  ...(unattended ? [unattended] : []),
  "This repository is PUBLIC. Files, commit messages, branch names and PR text are published " +
    "permanently. Nothing about the owner goes into them: no banks or loans they have, income, " +
    "balances, personal dates, employer, municipality, hosts, IPs, account, client or app IDs, or " +
    'emails. Text refers to "the user of the app". When a guard blocks a write, the fix is to ' +
    "rephrase generically, never to work around the guard.",
  `Session id: ${input.session_id ?? "unknown"} (the hand-off marker printed by /end-session uses it).`,
  `Context limits: soft ${SOFT / 1000}k tokens, hard ${HARD / 1000}k tokens. At the soft limit ` +
    "finish the step and run /end-session. At the hard limit the Stop hook blocks stopping until " +
    "/end-session has printed the hand-off marker; a fresh session then continues.",
].join("\n\n");

const tf = taskFile(root, task);
const taskText = tf ? readText(tf) : null;
const status = readText(join(root, "docs", "STATUS.md"));
const log = spawnSync("git", ["log", "--oneline", "-15"], { cwd: root, encoding: "utf8" });

const clip = (s, n) => (s.length <= n ? s : `${s.slice(0, Math.max(0, n - 20))}\n…[truncated]`);
let budget = MAX - fixed.length;
/** Section text clipped to a share of the remaining budget (priority order: task, status, log). */
const section = (title, body, share) => {
  if (!body || budget < 200) return null;
  const text = clip(`## ${title}\n${body.trimEnd()}`, Math.floor(budget * share));
  budget -= text.length + 2;
  return text;
};
const taskPart = task
  ? section(
      tf ? `Task file ${relPath(root, tf)}` : `Task ${task}`,
      taskText ?? "(no task file in docs/tasks/)",
      0.6,
    )
  : null;
const statusPart = section(
  "docs/STATUS.md (first 60 lines)",
  status?.split("\n").slice(0, 60).join("\n"),
  0.75,
);
const logPart = section(
  "Recent commits (git log --oneline -15)",
  log.status === 0 ? log.stdout : "",
  1,
);
const ordered = [fixed, taskPart, statusPart, logPart].filter(Boolean);

const out = { hookEventName: "SessionStart", additionalContext: ordered.join("\n\n") };
if (task && phase && !input.session_title) out.sessionTitle = `${task}-${phase}`;
emit({ hookSpecificOutput: out });
