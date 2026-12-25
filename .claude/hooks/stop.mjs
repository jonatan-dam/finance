#!/usr/bin/env node
// Stop: per-role "done" checks and the context budget.
//  - implementer, mechanic: `pnpm -s check:fast`; test-writer: `pnpm -s typecheck`. On failure
//    Claude continues with at most 80 lines of output (exit 2, with the same text as a JSON
//    block on stdout, so a "No such file" line in the output can't be read as a missing hook).
//  - Budget: tokens from the status-line state, else the transcript's latest usage record.
//    Soft limit: one nudge (additionalContext). Hard limit: block until this session's hand-off
//    marker is seen; ad-hoc sessions are blocked once only. A gate session is never asked: it cannot
//    write a hand-off, and a second reply would replace its answers.
//  - Never loops: at most 2 blocks in a row (stop_hook_active false resets the count).

import { spawnSync } from "node:child_process";
import { closeSync, existsSync, fstatSync, openSync, readSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { emit, HARD, loadRoles, readInput, readText, repoRoot } from "./lib.mjs";
import { safeId, sessionRole, SOFT, stateDir } from "./lib.mjs";

const MAX_LINES = 80;
const input = readInput();
const root = repoRoot(input);
const sid = safeId(input.session_id) ? input.session_id : null;
let roles = null;
try {
  roles = loadRoles(root);
} catch {}
const role = sessionRole(input, roles)?.name ?? null;
const dir = stateDir(root);
const stateFile = sid ? join(dir, `stop-${sid}.json`) : null;
const state = { consecutive: 0, nudged: false, adhocBlocked: false };
try {
  Object.assign(state, JSON.parse(readText(stateFile) ?? "{}"));
} catch {}
if (!input.stop_hook_active) state.consecutive = 0;
if (!sid && input.stop_hook_active) process.exit(0); // no id, no counter: never block twice

const save = () => stateFile && writeFileSync(stateFile, `${JSON.stringify(state)}\n`);
const allow = (extra) => {
  if (!extra) state.consecutive = 0;
  save();
  if (extra) emit(extra);
  process.exit(0);
};
const block = (reason, code = 0) => {
  state.consecutive += 1;
  save();
  emit({ decision: "block", reason });
  if (code) process.stderr.write(`${reason}\n`);
  process.exit(code);
};

/** Assistant entries (main conversation only) from the last 4 MB of the transcript, newest first. */
function assistantEntries() {
  const p = input.transcript_path;
  if (typeof p !== "string" || !p) return [];
  let text = "";
  try {
    const fd = openSync(p, "r");
    const size = fstatSync(fd).size;
    const len = Math.min(size, 4 * 1024 * 1024);
    const buf = Buffer.alloc(len);
    readSync(fd, buf, 0, len, size - len);
    closeSync(fd);
    text = buf.toString("utf8");
  } catch {
    return [];
  }
  const out = [];
  for (const line of text.split("\n").reverse()) {
    try {
      const e = JSON.parse(line);
      if (e?.type === "assistant" && !e.isSidechain && e.message) out.push(e.message);
    } catch {}
  }
  return out;
}
const texts = (m) =>
  typeof m.content === "string"
    ? [m.content]
    : (m.content ?? []).filter((c) => c?.type === "text").map((c) => c.text ?? "");

// ---- hand-off --------------------------------------------------------------------------------
const handoffFile = sid ? join(dir, `handoff-${sid}`) : null;
let handedOff = Boolean(handoffFile && existsSync(handoffFile));
if (!handedOff && sid) {
  const marker = `HANDOFF-COMPLETE ${sid}`;
  const said = String(input.last_assistant_message ?? "").includes(marker);
  if (said || assistantEntries().some((m) => texts(m).some((t) => t.includes(marker)))) {
    writeFileSync(handoffFile, `${new Date().toISOString()}\n`);
    handedOff = true;
  }
}
if (handedOff || state.consecutive >= 2 || process.env.FINANCE_PHASE === "gate") allow();

// ---- context budget ---------------------------------------------------------------------------
function tokensUsed() {
  try {
    const s = JSON.parse(readText(join(dir, `session-${sid}.json`)) ?? "null");
    if (typeof s?.tokens === "number") return s.tokens;
  } catch {}
  const u = assistantEntries().find((m) => m.usage)?.usage;
  if (!u) return null;
  return (
    (u.input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0)
  );
}
const tokens = sid ? tokensUsed() : null;
const k = tokens === null ? 0 : Math.round(tokens / 1000);

if (tokens !== null && tokens >= HARD) {
  if (role)
    block(`Context is at about ${k}k tokens (hard limit ${HARD / 1000}k). Run /end-session now.`);
  if (!state.adhocBlocked) {
    state.adhocBlocked = true;
    block(
      `Context is at about ${k}k tokens (hard limit ${HARD / 1000}k). Run /end-session, then ask the user to type /clear.`,
    );
  }
  allow();
}

// ---- role checks -----------------------------------------------------------------------------
const CHECKS = { implementer: "check:fast", mechanic: "check:fast", "test-writer": "typecheck" };
const script = role && Object.hasOwn(CHECKS, role) ? CHECKS[role] : null;
const opts = { cwd: root, encoding: "utf8", maxBuffer: 64 << 20, timeout: 280_000 };
const r = script ? spawnSync("pnpm", ["-s", script], opts) : { status: 0 };
if (r.status !== 0) {
  const all = `${r.stdout ?? ""}${r.stderr ?? ""}\n${r.error?.message ?? ""}`.trimEnd().split("\n");
  // Header + at most 79 lines: the first 39, a marker, the last 39.
  const cut = [...all.slice(0, 39), `… ${all.length - 78} lines omitted …`, ...all.slice(-39)];
  const body = all.length <= MAX_LINES - 1 ? all : cut;
  block([`pnpm -s ${script} failed. Fix it before stopping:`, ...body].join("\n"), 2);
}

if (tokens !== null && tokens >= SOFT && !state.nudged) {
  state.nudged = true;
  state.consecutive += 1;
  allow({
    hookSpecificOutput: {
      hookEventName: "Stop",
      additionalContext: `About ${k}k tokens: finish the step, run /end-session, then stop.`,
    },
  });
}
allow();
