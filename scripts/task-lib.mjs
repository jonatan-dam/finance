// Helpers for the task runner (scripts/task.mjs). First pure functions: task parsing, phase
// planning, claude command building, VERDICT and result parsing, plan-usage decisions and
// plan-step counting. Then the primitives task.mjs builds on: processes (git, gh, pnpm,
// public-check), runner state and lock, and terminal I/O. Every number comes from
// .claude/roles.json ("runner"); ctx is {io, opts, root, roles, runner, bins} (see task.mjs).

import { spawnSync } from "node:child_process";
import { appendFileSync, closeSync, existsSync, mkdirSync, openSync } from "node:fs";
import { readdirSync, readFileSync } from "node:fs";
import { renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { frontmatter, loadRoles, matchList } from "../.claude/hooks/lib.mjs";
import { boxed } from "./box.mjs";
import { runLimited, runSession, TIMED_OUT } from "./limits.mjs";

const SCRIPTS = dirname(fileURLToPath(import.meta.url));

// ---- tasks and phases -------------------------------------------------------------------

/** Body of the first "## <prefix>..." section, without the heading ("" if absent). */
export function section(text, prefix) {
  const lines = (text ?? "").split(/\r?\n/);
  const start = lines.findIndex((l) => l.startsWith(`## ${prefix}`));
  if (start < 0) return "";
  const rest = lines.slice(start + 1);
  const end = rest.findIndex((l) => /^## /.test(l));
  return (end < 0 ? rest : rest.slice(0, end)).join("\n").trim();
}

/** A task from its file name (T001-slug.md) and text. */
export function parseTask(name, text) {
  const fm = frontmatter(text);
  const id = /^(T\d+)-/.exec(name)?.[1] ?? fm.id;
  return {
    id,
    file: `docs/tasks/${name}`,
    branch: `task/${name.replace(/\.md$/, "")}`,
    title: fm.title ?? "",
    module: fm.module ?? "",
    type: fm.type ?? "",
    risk: fm.risk ?? "",
    spec: fm.spec ?? "",
    effort: typeof fm.effort === "string" && fm.effort ? fm.effort : null,
    allowDeps: fm.allow_deps === "true",
    dependsOn: [fm.depends_on ?? []].flat().filter(Boolean),
    source: fm.source ?? "",
    goal: section(text, "Goal"),
    acceptance: section(text, "Acceptance criteria"),
    progress: section(text, "Progress"),
  };
}

/** The ids in the task's depends_on: that are not merged yet. state: all of tasks.json. */
export const waitsFor = (task, state) =>
  task.dependsOn.filter((id) => state[id]?.phase !== "merged");

/**
 * What a task file says about its own access and checks. The runner stores it when it starts the
 * task (state "scope"); from then on the runner and the guard use the stored values.
 */
export function taskScope(text) {
  const fm = frontmatter(text);
  return {
    type: fm.type ?? "",
    risk: fm.risk ?? "",
    paths: Array.isArray(fm.paths) ? fm.paths : [],
    allow_deps: fm.allow_deps === "true",
  };
}

/** "risk: money -> normal; ..." for each value that differs, or null. */
export function scopeChange(was, now) {
  const show = (v) => (Array.isArray(v) ? `[${v.join(", ")}]` : String(v));
  const keys = Object.keys(now).filter((k) => show(was[k]) !== show(now[k]));
  return keys.map((k) => `${k}: ${show(was[k])} -> ${show(now[k])}`).join("; ") || null;
}

/** "[spec]" -> "spec"; a phase -> null. */
export const gateName = (step) => /^\[([\w-]+)\]$/.exec(step ?? "")?.[1] ?? null;

/** The steps (phases and "[gate]"s) for a task, from runner.phases. Throws if none match. */
export function planSteps(runner, task) {
  const steps = runner.phases[`${task.type}:${task.risk}`] ?? runner.phases[`${task.type}:*`];
  if (!steps) throw new Error(`${task.id}: no phases for type "${task.type}", risk "${task.risk}"`);
  return steps;
}

/** The step after `step`, or "merged" after the last. */
export function nextStep(steps, step) {
  const i = steps.indexOf(step);
  return i >= 0 && i + 1 < steps.length ? steps[i + 1] : "merged";
}

/** The phase that fixes review findings: implement, tests (a tests-only task), or null. */
export const workPhase = (steps) => ["implement", "tests"].find((p) => steps.includes(p)) ?? null;

/** Where a rejection at a gate sends the task: the work phase for merge, else the phase before it. */
export function rejectTarget(steps, gate) {
  if (gate === "merge" && workPhase(steps)) return workPhase(steps);
  const i = steps.indexOf(`[${gate}]`);
  for (let j = i - 1; j >= 0; j--) if (!gateName(steps[j])) return steps[j];
  return steps[0];
}

/** The gate a TEST-DISPUTE reopens: tests, else the last gate before implement (plan). */
export function disputeGate(steps) {
  if (steps.includes("[tests]")) return "tests";
  const i = steps.indexOf("implement");
  for (let j = i - 1; j >= 0; j--) if (gateName(steps[j])) return gateName(steps[j]);
  return null;
}

/** Gates before `phase` in steps that have no approval; null if `phase` is not a step. */
export function missingGates(steps, phase, gates = {}) {
  const i = steps.indexOf(phase);
  if (i < 0) return null;
  return steps
    .slice(0, i)
    .map(gateName)
    .filter((g) => g && !gates[g]);
}

/** A source file that is implementation: not a test, an interface stub (index.ts, types.ts) or a doc. */
export const isImplementation = (f) =>
  /^src\/.+\.[cm]?[jt]s$/.test(f) &&
  !/\.test\.[cm]?[jt]s$/.test(f) &&
  !/\/(index|types)\.ts$/.test(f);

const FIXERS = ["implement", "tests", "spec", "owner"];
/**
 * Who can fix each blocking finding, from "[blocking:<fixer>]" at the start of a line. Untagged
 * means implement (the old format); an unknown tag means owner (fail closed).
 */
export function blockingFixers(review) {
  return [...String(review ?? "").matchAll(/^\[blocking(?::([\w-]+))?\]/gm)].map((m) =>
    m[1] === undefined ? "implement" : FIXERS.includes(m[1]) ? m[1] : "owner",
  );
}

/** text with the repository root taken out of absolute paths: "<root>/src/x.ts" -> "src/x.ts". */
export function relativizePaths(text, root) {
  const r = String(root).replace(/\/+$/, "");
  return String(text ?? "")
    .split(`${r}/`)
    .join("")
    .split(r)
    .join(".");
}

/** An absolute path into a home directory (Linux, macOS, Windows): a detail of the owner's machine. */
export const HOME_PATH =
  /(?:^|[\s`'"(:=])(?:\/home\/|\/Users\/|\/root\/|[A-Za-z]:[\\/]Users[\\/])/m;

/** Numbered items under "## Steps" in a plan file; items nested under a step (3 spaces or more) do not count. */
export function planStepCount(text) {
  return section(text, "Steps")
    .split("\n")
    .filter((l) => /^ {0,2}\d+[.)]\s+\S/.test(l)).length;
}

/** True if the plan has an "## Open questions" section that says "none" and nothing else. */
export const noOpenQuestions = (plan) =>
  /^(?:[-*]\s+)?none\.?$/i.test(section(plan, "Open questions"));

/** An open dispute: the tag at the start of a line, after an optional list bullet. */
export const hasDispute = (text) => /^\s*(?:[-*]\s+)?TEST-DISPUTE:/m.test(text ?? "");

/**
 * How a session says it ended, from its last "SESSION-END: done|partial|blocked [- <reason>]" line
 * (written by /end-session): {state, note}; null without such a line.
 */
export function sessionEnd(text) {
  const all = [...String(text ?? "").matchAll(/^SESSION-END: (done|partial|blocked)\b(.*)$/gm)];
  const m = all.at(-1);
  return m ? { state: m[1], note: oneLine(m[2].replace(/^\s*[-:\u2013\u2014]\s*/, "")) } : null;
}

/** text on one line, at most max characters. */
export function oneLine(text, max = 500) {
  const t = String(text ?? "")
    .replace(/\s+/g, " ")
    .trim();
  return t.length > max ? `${t.slice(0, max - 1)}\u2026` : t;
}

const LIFECYCLE = /^(?:pre|post|install$|prepare|dependencies$)/;
/**
 * Why a package.json change is more than new scripts, or null. Existing scripts are the project's
 * checks, so a role session may add a script but never change or remove one.
 */
export function packageProblem(before, after) {
  const keys = uniq([...Object.keys(before), ...Object.keys(after)]);
  const changed = (a, b) => JSON.stringify(a) !== JSON.stringify(b);
  const other = keys.filter((k) => k !== "scripts" && changed(before[k], after[k]));
  if (other.length) return `package.json changed outside scripts: ${other.join(", ")}`;
  const [was, now] = [before.scripts ?? {}, after.scripts ?? {}];
  const edited = Object.keys(was).filter((k) => changed(was[k], now[k]));
  if (edited.length) return `existing package.json scripts changed: ${edited.join(", ")}`;
  const auto = Object.keys(now).filter((k) => !Object.hasOwn(was, k) && LIFECYCLE.test(k));
  if (auto.length) return `package.json scripts that run by themselves: ${auto.join(", ")}`;
  return null;
}

// ---- command building -------------------------------------------------------------------

const FORBIDDEN_FLAGS = ["--dangerously-skip-permissions", "--allow-dangerously-skip-permissions"];
const FORBIDDEN_MODES = ["bypassPermissions", "auto"];

/** Throws if argv would weaken permissions or skip hooks (bypass, auto mode, --bare). */
export function assertSafeArgs(args) {
  for (let i = 0; i < args.length; i++) {
    const a = String(args[i]);
    if (FORBIDDEN_FLAGS.includes(a) || a === "--bare" || a.startsWith("--bare="))
      throw new Error(`refusing to pass ${a}`);
    const mode = a === "--permission-mode" ? args[i + 1] : /^--permission-mode=(.*)$/.exec(a)?.[1];
    if (mode !== undefined && FORBIDDEN_MODES.includes(String(mode)))
      throw new Error(`refusing permission mode ${mode}`);
  }
  return args;
}

/**
 * claude argv. Flag spellings verified 2026-12-06 against cli-reference (Claude Code 2.1.337):
 * --agent, --append-system-prompt-file, -n/--name, --effort, --rc/--remote-control (takes an
 * OPTIONAL name, so it is never placed directly before the prompt), -p, --output-format
 * stream-json (+ --verbose), --forward-subagent-text (forked-skill text in stream-json),
 * --max-turns (print mode only), --permission-mode. A /skill prompt runs in -p mode (headless docs).
 * Every headless session streams: only that output has the plan usage, and a session that is
 * stopped at its time limit leaves what it did so far in the log.
 */
export function claudeArgs(o) {
  const a = [];
  if (o.agent) a.push("--agent", o.agent);
  if (o.roleFile) a.push("--append-system-prompt-file", o.roleFile);
  if (o.rc) a.push("--rc");
  if (o.name) a.push("-n", o.name);
  if (o.effort) a.push("--effort", o.effort);
  if (o.headless) {
    a.push("-p", "--output-format", "stream-json", "--verbose");
    if (o.stream) a.push("--forward-subagent-text");
    if (o.maxTurns != null) a.push("--max-turns", String(o.maxTurns));
    if (o.permissionMode) a.push("--permission-mode", o.permissionMode);
    if (o.unattended) a.push("--permission-prompts", "none"); // refused at once, nobody can answer
  }
  if (o.prompt) a.push(o.prompt);
  return assertSafeArgs(a);
}

/**
 * The session for one phase of a task: {role, mode, args, env, stream}.
 * roles: the whole roles.json; phase: a key of runner.sessions. o.auto: nobody is there, so an
 * interactive role runs headless; o.gate: the checklist that the "gate" session answers.
 */
export function phaseSession(roles, task, phase, { auto = false, gate = null } = {}) {
  const runner = roles.runner;
  const s = runner.sessions[phase];
  if (!s) throw new Error(`no session for phase ${phase}`);
  const role = task.type === "chore" && s.chore_role ? s.chore_role : s.role;
  const cfg = role ? roles.roles[role] : null;
  if (role && !cfg) throw new Error(`role ${role} missing from roles.json`);
  const alone = auto && cfg?.mode === "interactive";
  const mode = alone ? "headless" : (cfg?.mode ?? "headless");
  const stream = ["review", "security", "gate", "fact"].includes(phase);
  const maxTurns = alone
    ? runner.auto.spec_max_turns
    : phase === "status"
      ? runner.status_max_turns
      : (cfg?.maxTurns ?? runner.review_max_turns);
  const args = claudeArgs({
    agent: cfg?.agent,
    roleFile: role ? `.claude/roles/${role}.md` : null,
    rc: mode === "interactive",
    name: `${task.id}-${gate ? `gate-${gate}` : phase}`,
    effort: task.effort ?? cfg?.effort,
    headless: mode === "headless",
    unattended: auto,
    stream,
    maxTurns,
    permissionMode: alone ? "acceptEdits" : (s.permissionMode ?? cfg?.permissionMode ?? "default"),
    prompt: `/${s.skill} ${task.id}${gate ? ` ${gate}` : ""}`,
  });
  const env = {
    FINANCE_TASK: task.id,
    FINANCE_PHASE: phase,
    FINANCE_ROLE: role ?? "",
    ...(auto ? { FINANCE_AUTO: "1" } : {}),
  };
  return { role, mode, args, env, stream };
}

/** POSIX shell quoting for display. */
export const shellQuote = (s) =>
  /^[\w@%+=:,./-]+$/.test(String(s)) ? String(s) : `'${String(s).replace(/'/g, `'\\''`)}'`;

/** "A=1 B=2 bin arg ..." as a copy-pasteable line. */
export function formatCommand(env, bin, args) {
  const vars = Object.entries(env).map(([k, v]) => `${k}=${shellQuote(v)}`);
  return [...vars, shellQuote(bin), ...args.map(shellQuote)].join(" ");
}

// ---- results and verdicts ---------------------------------------------------------------

/** {text, isError, subtype} from a -p --output-format json result (or raw text). */
export function parseJsonResult(stdout) {
  try {
    const r = JSON.parse(stdout);
    const text = typeof r.result === "string" ? r.result : (r.errors ?? []).join("\n");
    const failed = r.is_error === true || (r.subtype !== undefined && r.subtype !== "success");
    return { text, isError: failed, subtype: r.subtype ?? null };
  } catch {
    return { text: String(stdout ?? ""), isError: true, subtype: null };
  }
}

/** Text blocks of an assistant/user message. */
const textBlocks = (m) => {
  const c = m?.message?.content;
  if (typeof c === "string") return [c];
  return Array.isArray(c) ? c.filter((b) => b?.type === "text").map((b) => b.text ?? "") : [];
};

/** {msgs, rest}: the JSON lines of stream-json output, and the lines that are not JSON. */
function streamLines(stdout) {
  const msgs = [];
  const rest = [];
  for (const l of String(stdout ?? "").split("\n")) {
    if (!l.trim()) continue;
    try {
      const m = JSON.parse(l);
      if (m && typeof m === "object") msgs.push(m);
    } catch {
      rest.push(l);
    }
  }
  return { msgs, rest };
}

/** {text, isError, subtype, verdict, review} from stream-json output; verdict: review and security. */
export function parseStream(stdout) {
  const { msgs, rest } = streamLines(stdout);
  const res = msgs.filter((m) => m.type === "result").at(-1);
  const out = res
    ? parseJsonResult(JSON.stringify(res))
    : { text: rest.join("\n"), isError: true, subtype: null };
  const forked = msgs
    .filter((m) => String(m.parent_tool_use_id ?? "").startsWith("forked-command-"))
    .flatMap(textBlocks);
  return { ...out, ...extractVerdict(forked, out.text) };
}

const VERDICT = /^VERDICT: (PASS|BLOCK)\b/m;

/** The last forked text block starting with a VERDICT line, else the final result's. */
export function extractVerdict(forkedTexts, finalText) {
  const block = forkedTexts
    .map((t) => t.trim())
    .filter((t) => /^VERDICT: (PASS|BLOCK)\b/.test(t))
    .at(-1);
  if (block) return { verdict: VERDICT.exec(block)[1], review: block };
  const m = VERDICT.exec(finalText ?? "");
  if (!m) return { verdict: null, review: "" };
  return { verdict: m[1], review: finalText.slice(m.index).trim() };
}

// ---- plan usage -------------------------------------------------------------------------

const WINDOWS = ["five_hour", "seven_day"];
const isWindow = (w) => Number.isFinite(w?.used_percentage) && Number.isFinite(w?.resets_at);

/**
 * Plan usage from the last rate_limit_event of stream-json output, in the shape of usage.json, or
 * null. rate_limit_info.unifiedWindows (utilization 0 to 1, resetsAt in seconds) is not in the
 * docs, so anything unexpected counts as "no reading".
 */
export function streamUsage(stdout) {
  const events = streamLines(stdout).msgs.filter((m) => m.type === "rate_limit_event");
  const seen = events.at(-1)?.rate_limit_info?.unifiedWindows;
  const read = (w) =>
    Number.isFinite(w?.utilization) && w.utilization >= 0 && Number.isFinite(w?.resetsAt)
      ? { used_percentage: Math.round(w.utilization * 1000) / 10, resets_at: w.resetsAt }
      : null;
  const out = Object.fromEntries(WINDOWS.map((k) => [k, read(seen?.[k])]));
  return WINDOWS.some((k) => out[k]) ? out : null;
}

/**
 * Two usage readings as one. The window with the later reset is the newer one; in the same window
 * usage only grows, so the higher number is the newer one (an idle status line repeats old ones).
 */
export function newestUsage(a, b) {
  const pick = (x, y) => {
    if (!isWindow(x) || !isWindow(y)) return isWindow(x) ? x : isWindow(y) ? y : null;
    if (x.resets_at !== y.resets_at) return x.resets_at > y.resets_at ? x : y;
    return x.used_percentage >= y.used_percentage ? x : y;
  };
  return Object.fromEntries(WINDOWS.map((k) => [k, pick(a?.[k], b?.[k])]));
}

/**
 * Whether to wait before a session. usage: newestUsage() of the status line and the headless
 * sessions; limits: runner.usage. Returns {wait, until (ms), which, pct}; a window whose reset is
 * past is ignored.
 */
export function usageDecision(usage, limits, nowMs) {
  let best = { wait: false, until: nowMs, which: null, pct: null };
  for (const [which, max] of [
    ["five_hour", limits.five_hour_max_pct],
    ["seven_day", limits.seven_day_max_pct],
  ]) {
    const w = usage?.[which];
    const pct = typeof w?.used_percentage === "number" ? w.used_percentage : null;
    const reset = typeof w?.resets_at === "number" ? w.resets_at * 1000 : null;
    if (pct === null || reset === null || pct < max || reset <= nowMs) continue;
    const until = reset + limits.reset_margin_s * 1000;
    if (until > best.until) best = { wait: true, until, which, pct };
  }
  return best;
}

/**
 * If an error text is a usage or rate limit: {until (ms) | null}; else null. Reset formats
 * accepted [U]: "...|<epoch s>", "resets_at <epoch s>", an ISO time, "resets [at] 3pm" / "15:30".
 */
export function limitReset(text, nowMs, marginS) {
  const t = String(text ?? "");
  if (!/usage limit|rate limit|session limit|weekly limit|hit your .{0,20}limit|\b429\b/i.test(t))
    return null;
  const pad = marginS * 1000;
  const epoch = /(?:\||resets?_?(?:at)?\D{0,3})(\d{10})\b/i.exec(t);
  if (epoch) return { until: Number(epoch[1]) * 1000 + pad };
  const iso = /\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})/.exec(t);
  if (iso && !Number.isNaN(Date.parse(iso[0]))) return { until: Date.parse(iso[0]) + pad };
  const clock = /resets?\s+(?:at\s+)?(\d{1,2})(?::(\d{2}))?\s*(am|pm)?/i.exec(t);
  if (clock && (clock[2] || clock[3])) {
    let h = Number(clock[1]) % (clock[3] ? 12 : 24);
    if (clock[3]?.toLowerCase() === "pm") h += 12;
    const d = new Date(nowMs);
    d.setHours(h, Number(clock[2] ?? 0), 0, 0);
    if (d.getTime() <= nowMs) d.setDate(d.getDate() + 1);
    return { until: d.getTime() + pad };
  }
  return { until: null };
}

// ---- control flow ------------------------------------------------------------------------

/** Ends the command with an exit code and an optional message. */
export class Stop extends Error {
  constructor(code, message = "") {
    super(message);
    this.code = code;
  }
}
export const fail = (msg) => {
  throw new Stop(1, msg);
};
export const iso = (ms) => new Date(ms).toISOString();
export const uniq = (a) => [...new Set(a)];

// ---- processes ----------------------------------------------------------------------------

/** A runner.time_limits value (minutes, or grace_s) in milliseconds. */
export const limitMs = (ctx, name) =>
  ctx.runner.time_limits[name] * (name.endsWith("_s") ? 1000 : 60_000);

/** Run a command with a time limit (default command_min); stopped at the limit: status 124. */
export function run(ctx, bin, args, o = {}) {
  const { input, stdio, env = ctx.io.env, limit = limitMs(ctx, "command_min") } = o;
  const r = runLimited(bin, args, {
    cwd: ctx.root,
    env,
    input,
    encoding: "utf8",
    maxBuffer: 1 << 30,
    stdio: stdio ?? "pipe",
    limitMs: limit,
    graceMs: limitMs(ctx, "grace_s"),
  });
  const stdout = r.stdout ?? "";
  if (r.timedOut) {
    const why = `${bin} ${args[0] ?? ""} was stopped after ${minutes(limit)}`;
    return { status: TIMED_OUT, stdout, stderr: `${r.stderr ?? ""}\n${why}` };
  }
  if (r.error) return { status: 127, stdout: "", stderr: `${bin}: ${r.error.code ?? r.error}` };
  return { status: r.status ?? 1, stdout, stderr: r.stderr ?? "" };
}
/** 5400000 -> "90 minutes". */
export const minutes = (ms) => `${Math.round(ms / 600) / 100} minutes`;
export const git = (ctx, args, opts) => run(ctx, "git", args, opts);
/** git stdout (trimmed unless raw); fails the command on a non-zero exit. */
export function gitOut(ctx, args, raw = false) {
  const r = git(ctx, args);
  if (r.status !== 0) fail(`git ${args.join(" ")} failed: ${r.stderr.trim()}`);
  return raw ? r.stdout : r.stdout.trim();
}
export const gh = (ctx, args, opts) => run(ctx, ctx.bins.gh, args, opts);
/** The end of a failed command's output, as printed and as given to the next session. */
const tail = (r) => `${r.stdout}${r.stderr}`.trim().split("\n").slice(-30).join("\n");
export function pnpm(ctx, args) {
  for (const s of checkSteps(ctx, args)) {
    const c = s.box ? boxed(ctx.box, ctx.bins.pnpm, s.args) : { bin: ctx.bins.pnpm, args: s.args };
    const r = run(ctx, c.bin, c.args, { limit: limitMs(ctx, "check_min"), env: c.env });
    if (r.status === 0) continue;
    ctx.io.err(tail(r));
    ctx.failed = `${s.args.join(" ")}: ${tail(r)}`;
    return r.status;
  }
  return 0;
}
/**
 * The pnpm commands behind `pnpm <args>`: {args, box}. Without a box (an attended run) that is the
 * command itself. With one, `pnpm check` runs step by step: the steps that run code of a session in
 * the box, and those that need the private terms or a scanner outside it. Anything unknown is boxed.
 */
function checkSteps(ctx, args) {
  if (!ctx.box) return [{ args, box: false }];
  const { box_checks: inside, host_checks: outside } = ctx.runner.auto;
  if (args.at(-1) !== "check") return [{ args, box: !outside.includes(args.at(-1)) }];
  return [
    ...inside.map((s) => ({ args: ["-s", s], box: true })),
    ...outside.map((s) => ({ args: ["-s", s], box: false })),
  ];
}
/** Why `pnpm <args>` did not pass, or null. */
export function pnpmProblem(ctx, args, name) {
  const status = pnpm(ctx, args);
  if (status === 0) return null;
  return status === TIMED_OUT
    ? `${name} was stopped after ${minutes(limitMs(ctx, "check_min"))}`
    : `${name} failed`;
}

/** public-check (this checkout's scanner, run in the repository); prints findings on failure. */
export function publicCheck(ctx, args, input) {
  const r = run(ctx, process.execPath, [join(SCRIPTS, "public-check.mjs"), ...args], { input });
  if (r.status !== 0) ctx.io.err(`${r.stdout}${r.stderr}`.trim());
  return r.status === 0;
}

export const nul = (s) => s.split("\0").filter(Boolean);
/** Changed, staged and untracked files; a renamed file gives both its paths. */
export const dirtyFiles = (ctx) =>
  nul(gitOut(ctx, ["status", "--porcelain", "-z", "-uall", "--no-renames"], true)).map((l) =>
    l.slice(3),
  );
/** Changed files; a renamed file gives both its paths, so moving a file never hides its removal. */
export const diffNames = (ctx, ...revs) =>
  nul(gitOut(ctx, ["diff", "--name-only", "--no-renames", "-z", ...revs], true));
export function branchHead(ctx, branch) {
  const r = git(ctx, ["rev-parse", "--verify", "--quiet", `refs/heads/${branch}`]);
  return r.status === 0 ? r.stdout.trim() : null;
}
/** origin's main, fetched now: a session can move local branches, but not that one. */
export function fetchMain(ctx) {
  gitOut(ctx, ["fetch", "-q", "origin", "main"]);
  return gitOut(ctx, ["rev-parse", "FETCH_HEAD"]);
}

/**
 * Files (that pass `keep`) that this branch itself changed after commit `rev`. What came in by
 * merging main is not a change of the branch: HEAD is compared with a clean merge of `rev` and the
 * main that HEAD contains. A file set back to main's version, and a merge conflict, still count.
 */
export function ownChanges(ctx, rev, keep) {
  const since = (r) => diffNames(ctx, r, "HEAD").filter(keep);
  const changed = since(rev);
  if (!changed.length) return changed;
  const merged = gitOut(ctx, ["merge-base", "HEAD", fetchMain(ctx)]);
  const r = git(ctx, ["merge-tree", "--write-tree", "--no-messages", rev, merged]);
  if (r.status !== 0 && r.status !== 1) fail(`git merge-tree failed: ${r.stderr.trim()}`);
  return since(r.stdout.split("\n")[0]); // status 1: conflicts, left as markers in the tree
}
/** Frozen test files that this branch changed after the gate commit. */
export const frozenChanges = (ctx, gate) =>
  ownChanges(ctx, gate, (f) => matchList(f, ctx.runner.frozen_test_globs));

/**
 * Keep every commit on record in approvals.log: a squash merge leaves it on no branch, and git
 * deletes such commits after a while. Local refs only; they are never pushed. Returns
 * {kept, gone}: refs added now, and commits that no longer exist.
 */
export function keepGates(ctx) {
  let log = "";
  try {
    log = readFileSync(statePath(ctx, "approvals.log"), "utf8");
  } catch {
    return { kept: 0, gone: 0 };
  }
  const refs = new Map(
    [...log.matchAll(/^\S+ (T\d+) ([a-z]+) (?:approved|rejected) ([0-9a-f]{40})\b/gm)].map((m) => [
      `refs/gates/${m[1]}/${m[2]}/${m[3]}`,
      m[3],
    ]),
  );
  const have = new Set(
    gitOut(ctx, ["for-each-ref", "--format=%(refname)", "refs/gates/"]).split("\n"),
  );
  const add = [...refs].filter(([ref]) => !have.has(ref));
  if (!add.length) return { kept: 0, gone: 0 };
  const input = add.map(([, c]) => `${c}\n`).join("");
  const found = git(ctx, ["cat-file", "--batch-check=%(objecttype)"], { input }).stdout.split("\n");
  const there = add.filter((_, i) => found[i] === "commit");
  const r = git(ctx, ["update-ref", "--stdin"], {
    input: there.map(([ref, c]) => `create ${ref} ${c}\n`).join(""),
  });
  if (r.status !== 0) fail(`git update-ref failed: ${r.stderr.trim()}`);
  return { kept: there.length, gone: add.length - there.length };
}

// ---- state --------------------------------------------------------------------------------

export const statePath = (ctx, name) => join(ctx.root, ".claude", "state", name);
export function readJson(p, fallback) {
  try {
    return JSON.parse(readFileSync(p, "utf8"));
  } catch {
    return fallback;
  }
}
export const loadState = (ctx) => readJson(statePath(ctx, "tasks.json"), {});
export const steps = (ctx, task) => planSteps(ctx.runner, task);
export const fresh = (ctx, task) => ({ phase: steps(ctx, task)[0], gates: {}, restarts: {} });
/** The task's state (defaults if none); read fresh each time, since approve may run alongside. */
export const taskState = (ctx, task) => ({ ...fresh(ctx, task), ...loadState(ctx)[task.id] });
/** Read-modify-write one task's state; fn mutates the object. */
export function update(ctx, task, fn) {
  const p = statePath(ctx, "tasks.json");
  mkdirSync(dirname(p), { recursive: true });
  const all = loadState(ctx);
  const t = { ...fresh(ctx, task), ...all[task.id] };
  fn(t);
  all[task.id] = t;
  writeFileSync(`${p}.tmp`, `${JSON.stringify(all, null, 2)}\n`);
  renameSync(`${p}.tmp`, p);
  return t;
}
/** One line per restart and stop, appended to stops.log: time, task, phase, kind, reason. */
export function logStop(ctx, task, phase, kind, reason) {
  mkdirSync(dirname(statePath(ctx, "x")), { recursive: true });
  const line = [iso(ctx.io.now()), task.id, phase, kind, oneLine(reason, 1000)].join(" ");
  appendFileSync(statePath(ctx, "stops.log"), `${line}\n`);
}
/**
 * One line for the owner in inbox.log: time, task, kind (question, decided, follow-up, loosened,
 * by-hand), text.
 */
export function inbox(ctx, task, kind, text) {
  mkdirSync(dirname(statePath(ctx, "x")), { recursive: true });
  const line = [iso(ctx.io.now()), task.id, kind, oneLine(text, 2000)].join(" ");
  appendFileSync(statePath(ctx, "inbox.log"), `${line}\n`);
}
export const lastRun = (ctx, task, phase, outcome, log) =>
  update(ctx, task, (t) => {
    t.last_run = { phase, at: iso(ctx.io.now()), outcome, ...(log ? { log } : {}) };
  });

export function alive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return e.code === "EPERM";
  }
}
/** Take .claude/state/runner.lock (a dead holder's lock is taken over); returns release(). */
export function lock(ctx) {
  if (ctx.locked) return () => {}; // the loop holds it for all its rounds
  const p = statePath(ctx, "runner.lock");
  mkdirSync(dirname(p), { recursive: true });
  const body = `${JSON.stringify({ pid: process.pid, start: iso(ctx.io.now()) })}\n`;
  for (let i = 0; i < 2; i++) {
    try {
      writeFileSync(p, body, { flag: "wx" });
      return () => {
        if (readJson(p, {}).pid === process.pid) rmSync(p, { force: true });
      };
    } catch (e) {
      if (e.code !== "EEXIST") throw e;
      const held = readJson(p, {});
      if (alive(held.pid) && held.pid !== process.pid)
        fail(
          `another runner holds .claude/state/runner.lock (pid ${held.pid} since ${held.start})`,
        );
      ctx.io.err(`warning: taking over a stale runner lock (pid ${held.pid} is not running)`);
      rmSync(p, { force: true });
    }
  }
  return fail("could not take the runner lock");
}

/** Lines from stdin, read lazily; paused while an interactive claude owns the terminal. */
export function lineReader() {
  const rl = createInterface({ input: process.stdin });
  const lines = [];
  const waiting = [];
  let closed = false;
  rl.on("line", (l) => (waiting.length ? waiting.shift()(l) : lines.push(l)));
  rl.on("close", () => {
    closed = true;
    while (waiting.length) waiting.shift()(null);
  });
  return {
    next() {
      if (!closed) rl.resume(); // the input may end while a session runs; its lines are kept
      if (lines.length) return Promise.resolve(lines.shift());
      return closed ? Promise.resolve(null) : new Promise((r) => waiting.push(r));
    },
    pause: () => closed || rl.pause(),
  };
}

export function realIO() {
  let reader = null;
  return {
    cwd: process.cwd(),
    env: process.env,
    now: () => Date.now(),
    sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
    out: (s) => process.stdout.write(`${s}\n`),
    err: (s) => process.stderr.write(`${s}\n`),
    ask: (q) => {
      process.stdout.write(q);
      reader ??= lineReader();
      return reader.next();
    },
    pauseInput: () => reader?.pause(),
    stdio: "inherit",
    childStderr: "inherit",
  };
}

// ---- tasks, preflight, usage, sessions, prompts, arguments ----------------------------------

export const USAGE =
  "usage: pnpm task [auto [--check] [--max <n>] | inbox [--all] | answer <T###|facts|plan|loop> <ok|text> | stop | " +
  "next [--id T###] [--auto] [--once] [--dry-run] [--no-wait] | status | " +
  'approve <id> <gate> | reject <id> <gate> "<reason>" | unblock <id> [phase] | new "<title>" | ' +
  "role <role> | keep-gates | plan [--auto] | facts [--auto] [--no-wait] [<fact-id>... | data/tax/<year>.json] | smoke [--no-wait] | box | approve-skill <name>]";

/** All tasks; type, risk and allow_deps are the stored ones once the runner has them. */
export function tasks(ctx) {
  const dir = join(ctx.root, "docs", "tasks");
  const state = loadState(ctx);
  return readdirSync(dir)
    .filter((n) => /^T\d+-.+\.md$/.test(n) && !n.endsWith("-plan.md"))
    .sort()
    .map((n) => parseTask(n, readFileSync(join(dir, n), "utf8")))
    .map((t) => {
      const s = state[t.id]?.scope;
      return s ? { ...t, type: s.type, risk: s.risk, allowDeps: s.allow_deps } : t;
    });
}

/** The committed task file: on the task's branch if there is one, else on main, else on disk. */
function committedTask(ctx, task, revs = [`refs/heads/${task.branch}`, "refs/heads/main"]) {
  for (const rev of revs) {
    const r = git(ctx, ["show", `${rev}:${task.file}`]);
    if (r.status === 0) return r.stdout;
  }
  return readFileSync(join(ctx.root, task.file), "utf8");
}

/**
 * Store the task's scope from main when the task starts; later, block the task if its file says
 * something else, because a session may write its own task file.
 */
export function checkScope(ctx, task) {
  const stored = taskState(ctx, task).scope;
  const scope = stored ?? taskScope(committedTask(ctx, task, ["refs/heads/main"]));
  if (!stored)
    update(ctx, task, (t) => {
      t.scope = scope;
    });
  const change = scopeChange(scope, taskScope(committedTask(ctx, task)));
  if (!change) return;
  const why = `the task file changes its own settings: ${change}`;
  update(ctx, task, (t) => {
    t.blocked = why;
  });
  fail(
    `${task.id}: ${why}. Nothing uses the new values yet. Change the file back and commit, or ` +
      `leave it to accept them; then: pnpm task unblock ${task.id}`,
  );
}

/** Store the scope the task file has now (the owner's unblock); returns what changed, or null. */
export function acceptScope(ctx, task) {
  const was = taskState(ctx, task).scope;
  if (!was) return null; // stored when the task starts
  const now = taskScope(committedTask(ctx, task));
  update(ctx, task, (t) => {
    t.scope = now;
  });
  return scopeChange(was, now);
}
export const reload = (ctx, task) => tasks(ctx).find((t) => t.id === task.id) ?? task;
/** Clean tree, branch name passes public-check, branch exists (from main) and is checked out. */
export function preflight(ctx, branch) {
  const dirty = dirtyFiles(ctx);
  if (dirty.length)
    fail(`the working tree is not clean; commit or stash first: ${dirty.join(", ")}`);
  if (!publicCheck(ctx, ["--stdin", "--label", "branch-name"], branch))
    fail("the branch name failed public-check; rename the task file generically");
  if (gitOut(ctx, ["branch", "--show-current"]) === branch) return;
  const args = branchHead(ctx, branch) ? [branch] : ["-b", branch, "main"];
  gitOut(ctx, ["checkout", "-q", ...args]);
}
export async function pause(ctx, until, msg) {
  if (ctx.opts.noWait) throw new Stop(3, `${msg}; not waiting (--no-wait)`);
  ctx.io.out(`${msg}; waiting until ${iso(until)}`);
  await wait(ctx, Math.max(0, until - ctx.io.now()));
}

/** Written by `pnpm task stop`; the loop ends at its next look. */
export const STOP_FILE = "stop";
export function stopIfAsked(ctx) {
  if (ctx.loop && existsSync(statePath(ctx, STOP_FILE))) throw new Stop(0, "stopped, as you asked");
}
/** Sleep; in the loop in steps of loop.idle_min, so that a stop request is seen. */
export async function wait(ctx, ms) {
  if (!ctx.loop) return ctx.io.sleep(ms);
  const end = ctx.io.now() + ms;
  for (;;) {
    stopIfAsked(ctx);
    const left = end - ctx.io.now();
    if (left <= 0) return;
    await ctx.io.sleep(Math.min(left, ctx.runner.loop.idle_min * 60_000));
  }
}
/** Wait number n (from 0) for a service that is down: runner.auto.outage_waits_min, last repeats. */
export async function outageWait(ctx, n, why) {
  const waits = ctx.runner.auto.outage_waits_min;
  const min = waits[Math.min(n, waits.length - 1)];
  ctx.io.out(`${oneLine(why, 300)}; trying again in ${min} minutes`);
  await wait(ctx, min * 60_000);
}

/** Error texts of claude (docs, errors page, 2026-12-26): the service or the network is down. */
const OUTAGE =
  /API Error: (?:5\d\d\b|Repeated 529|No response|Connection|Stream idle)|\b529\b.{0,20}overloaded|experiencing high load|Unable to connect to|Can't reach the API server|No internet route|Couldn't connect through|Connection (?:refused|dropped|lost|closed)|Request timed out|Socket is closed|mid-response|mid-stream|stopped arriving|empty or malformed response/i;
const LOGIN_ENDED =
  /please run \/login|login (?:has )?expired|login reached its time limit|not logged in|sign in again to continue|OAuth token revoked|401 Invalid authentication|invalid api key/i;
export const isOutage = (text) => OUTAGE.test(text ?? "") && !LOGIN_ENDED.test(text ?? "");
export const isLoginEnd = (text) => LOGIN_ENDED.test(text ?? "");
/** The exit code when a login has ended: no task can go on, so the loop stops. */
export const NO_LOGIN = 4;
/** Plan usage: usage.json (status line) and usage-headless.json (session() below) as one. */
export const planUsage = (ctx) =>
  newestUsage(
    readJson(statePath(ctx, "usage.json"), null),
    readJson(statePath(ctx, "usage-headless.json"), null),
  );
/** Wait while plan usage is at or over the runner.usage limits. */
export async function usageOk(ctx) {
  const d = usageDecision(planUsage(ctx), ctx.runner.usage, ctx.io.now());
  if (d.wait) await pause(ctx, d.until, `plan usage ${d.which} is at ${d.pct}%`);
}
/**
 * Run claude (oneSession). In an unattended run an outage is no result: what the session left is
 * saved as a patch, and after a wait it starts again. Not when the tree had changes before it (a
 * merge conflict), because those would be lost.
 */
export async function session(ctx, s) {
  const again = ctx.opts.auto && s.mode !== "interactive" && !dirtyFiles(ctx).length;
  for (let n = 0; ; n++) {
    const r = await oneSession(ctx, s);
    if (!ctx.opts.auto || !r.isError || r.timedOut) return r;
    if (isLoginEnd(r.text))
      throw new Stop(NO_LOGIN, `the Claude login has ended (${r.log}); run: claude auth login`);
    if (!again || !isOutage(r.text)) return r;
    saveLeftovers(ctx, r.log);
    await outageWait(ctx, n, `Claude cannot be reached (${r.log})`);
  }
}
/**
 * A headless session has a time limit (timedOut: true when it was stopped); its output
 * goes straight to .claude/runs/, and the plan usage in it to .claude/state/usage-headless.json.
 */
async function oneSession(ctx, { args, env, mode, label }) {
  const opts = { cwd: ctx.root, env: { ...ctx.io.env, ...env } };
  if (mode === "interactive") {
    ctx.io.pauseInput?.();
    const r = spawnSync(ctx.bins.claude, args, { ...opts, stdio: ctx.io.stdio ?? "inherit" });
    return { code: r.error ? 127 : (r.status ?? 1), text: "", isError: false, mode };
  }
  mkdirSync(join(ctx.root, ".claude", "runs"), { recursive: true });
  const log = `.claude/runs/${label}-${iso(ctx.io.now()).replace(/[:.]/g, "-")}.json`;
  const fd = openSync(join(ctx.root, log), "w");
  const { code, timedOut } = await runSession(ctx.bins.claude, args, {
    ...opts,
    stdio: ["ignore", fd, ctx.io.childStderr ?? "inherit"],
    limitMs: limitMs(ctx, "session_min"),
    graceMs: limitMs(ctx, "grace_s"),
  });
  closeSync(fd);
  const stdout = readFileSync(join(ctx.root, log), "utf8");
  const usage = streamUsage(stdout);
  if (usage) {
    mkdirSync(dirname(statePath(ctx, "x")), { recursive: true });
    const u = { ...usage, ts: iso(ctx.io.now()) };
    writeFileSync(statePath(ctx, "usage-headless.json"), `${JSON.stringify(u)}\n`);
  }
  const p = parseStream(stdout);
  const subtype = timedOut ? `stopped after ${minutes(limitMs(ctx, "session_min"))}` : p.subtype;
  return { ...p, subtype, code, log, mode, timedOut, isError: p.isError || timedOut || code !== 0 };
}
/**
 * Move a stopped session's uncommitted changes out of the tree, into a patch next to its log.
 * Returns the patch's path, or null if there was nothing.
 */
export function saveLeftovers(ctx, log) {
  if (!dirtyFiles(ctx).length) return null;
  gitOut(ctx, ["add", "-A"]);
  const patch = log.replace(/\.json$/, ".patch");
  writeFileSync(join(ctx.root, patch), gitOut(ctx, ["diff", "--cached", "--binary", "HEAD"], true));
  gitOut(ctx, ["reset", "-q", "--hard", "HEAD"]);
  return patch;
}
export function summary(ctx, label, gate, branch) {
  const log = git(ctx, ["log", "--oneline", `main..${branch}`]).stdout.trim();
  const stat = git(ctx, ["diff", "--stat", `main...${branch}`]).stdout.trim();
  ctx.io.out(
    `\n== ${label}: gate ${gate} (branch ${branch})\nCommits:\n${log || "(none)"}\n${stat}`,
  );
}
/** {answer: y|n|q, reason}; d shows the full diff; end of input means q; other text asks again. */
export async function askGate(ctx, label, gate, branch) {
  summary(ctx, label, gate, branch);
  for (;;) {
    const a = await ctx.io.ask(`Approve ${gate} for ${label}? [y/N/d(iff)/q] `);
    const v = a === null ? "q" : a.trim().toLowerCase();
    if (v === "d" || v === "diff") ctx.io.out(git(ctx, ["diff", `main...${branch}`]).stdout);
    else if (v === "y" || v === "yes" || v === "q") return { answer: v[0] };
    else if (v === "" || v === "n" || v === "no")
      return { answer: "n", reason: ((await ctx.io.ask("Reason (optional): ")) ?? "").trim() };
    else
      ctx.io.out(
        `"${v}" is not an answer: y approves, n or Enter rejects, d shows the diff, q waits`,
      );
  }
}
export function parseArgs(argv) {
  const opts = { once: false, dryRun: false, noWait: false, auto: false, id: null };
  opts.check = false;
  opts.all = false;
  const pos = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--once") opts.once = true;
    else if (a === "--dry-run") opts.dryRun = true;
    else if (a === "--no-wait") opts.noWait = true;
    else if (a === "--auto") opts.auto = true;
    else if (a === "--check") opts.check = true;
    else if (a === "--all") opts.all = true;
    else if (a === "--max" && /^[1-9]\d?$/.test(argv[i + 1] ?? "")) opts.max = Number(argv[++i]);
    else if (a === "--id" && /^T\d+$/.test(argv[i + 1] ?? "")) opts.id = argv[++i];
    else if (a.startsWith("-")) throw new Stop(2, `unknown option ${a}\n${USAGE}`);
    else pos.push(a);
  }
  return { cmd: pos.shift() ?? "next", pos, opts };
}
export function context(io, opts) {
  const top = spawnSync("git", ["rev-parse", "--show-toplevel"], {
    cwd: io.cwd,
    env: io.env,
    encoding: "utf8",
  });
  if (top.status !== 0) throw new Stop(2, "run pnpm task inside the repository");
  const root = top.stdout.trim();
  const roles = loadRoles(root);
  if (!roles.runner) throw new Stop(2, ".claude/roles.json has no runner section");
  for (const k of ["session_min", "check_min", "ci_min", "command_min", "grace_s"])
    if (!(roles.runner.time_limits?.[k] > 0))
      throw new Stop(2, `.claude/roles.json: runner.time_limits.${k} must be a number above 0`);
  const bins = {
    claude: io.env.CLAUDE_BIN || "claude",
    gh: io.env.GH_BIN || "gh",
    pnpm: io.env.PNPM_BIN || "pnpm",
    bwrap: io.env.BWRAP_BIN || "bwrap",
  };
  return { io, opts, root, roles, runner: roles.runner, bins };
}
