// SessionStart context, PreCompact instructions, SessionEnd log line, and the formatter hook.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { hookEnv, makeProject, put, runHook, taskFile } from "./helpers.mjs";

const start = (root, extra = {}, env = {}) =>
  runHook(
    "session-context.mjs",
    {
      hook_event_name: "SessionStart",
      session_id: "sess-1",
      cwd: root,
      source: "startup",
      ...extra,
    },
    hookEnv({ CLAUDE_PROJECT_DIR: root, ...env }),
  );

test("session-context: role, public rule, limits, task, STATUS and git log", () => {
  const root = makeProject({ gitRepo: true });
  taskFile(root, "T900", { body: "## Goal\nSynthetic goal text.\n" });
  const r = start(
    root,
    {},
    { FINANCE_TASK: "T900", FINANCE_PHASE: "implement", FINANCE_ROLE: "implementer" },
  );
  assert.equal(r.status, 0, r.stderr);
  const out = r.json.hookSpecificOutput;
  assert.equal(out.hookEventName, "SessionStart");
  assert.equal(out.sessionTitle, "T900-implement");
  const c = out.additionalContext;
  for (const re of [
    /Role: implementer, task T900, phase implement/,
    /src\/\*\*/,
    /PUBLIC/,
    /Session id: sess-1/,
    /soft 120k/,
    /hard 160k/,
    /\/end-session/,
    /Synthetic goal text/,
    /Synthetic status line/,
    /Initial synthetic commit/,
  ])
    assert.match(c, re);
});

test("session-context: agent_type sets the role; no title without task and phase or with a custom title", () => {
  const root = makeProject();
  const a = start(root, { agent_type: "planner" });
  assert.match(a.json.hookSpecificOutput.additionalContext, /Role: planner/);
  assert.equal(a.json.hookSpecificOutput.sessionTitle, undefined);
  const b = start(
    root,
    { session_title: "custom" },
    { FINANCE_TASK: "T900", FINANCE_PHASE: "plan" },
  );
  assert.equal(b.json.hookSpecificOutput.sessionTitle, undefined);
  assert.match(start(root).json.hookSpecificOutput.additionalContext, /ad-hoc session/);
});

test("session-context: stays under the 10,000-character cap", () => {
  const root = makeProject({ gitRepo: true });
  taskFile(root, "T900", { body: `${"Synthetic task line.\n".repeat(3000)}` });
  put(root, "docs/STATUS.md", `${"x".repeat(500)}\n`.repeat(200));
  const r = start(
    root,
    {},
    { FINANCE_TASK: "T900", FINANCE_PHASE: "implement", FINANCE_ROLE: "implementer" },
  );
  const c = r.json.hookSpecificOutput.additionalContext;
  assert.ok(c.length <= 10_000, `${c.length} chars`);
  assert.match(c, /PUBLIC/);
  assert.match(c, /truncated/);
  assert.match(c, /Initial synthetic commit/);
});

test("precompact: prints what the summary must keep, never blocks", () => {
  const r = runHook(
    "precompact.mjs",
    { hook_event_name: "PreCompact", trigger: "auto", custom_instructions: null },
    hookEnv({ FINANCE_TASK: "T900", FINANCE_PHASE: "tests" }),
  );
  assert.equal(r.status, 0);
  assert.equal(r.json, null);
  for (const re of [
    /T900/,
    /tests/,
    /spec section/,
    /decision/,
    /failing checks/,
    /files changed/,
    /next step/,
  ])
    assert.match(r.stdout, re);
  assert.ok(r.stdout.length < 10_000);
});

test("session-end: one tab-separated line per session, no content", () => {
  const root = makeProject();
  const env = hookEnv({
    CLAUDE_PROJECT_DIR: root,
    FINANCE_TASK: "T900",
    FINANCE_PHASE: "implement",
    FINANCE_ROLE: "implementer",
  });
  runHook(
    "session-end.mjs",
    { hook_event_name: "SessionEnd", session_id: "sess-1", reason: "other" },
    env,
  );
  runHook(
    "session-end.mjs",
    {
      hook_event_name: "SessionEnd",
      session_id: "sess-2",
      agent_type: "planner",
      reason: "prompt_input_exit",
    },
    hookEnv({ CLAUDE_PROJECT_DIR: root }),
  );
  const lines = readFileSync(join(root, ".claude/state/runs.log"), "utf8").trimEnd().split("\n");
  assert.equal(lines.length, 2);
  assert.match(
    lines[0],
    /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z\tsess-1\timplementer\tT900\timplement\tother$/,
  );
  assert.match(lines[1], /\tsess-2\tplanner\t-\t-\tprompt_input_exit$/);
});

test("format: never blocks, also for files outside the repository or without Biome", () => {
  const root = makeProject();
  const f = put(root, "src/a.ts", "export const a=1\n");
  for (const file_path of [f, "/nonexistent/x.ts", join(root, "README.md")]) {
    const r = runHook(
      "format.mjs",
      { hook_event_name: "PostToolUse", tool_name: "Write", tool_input: { file_path } },
      hookEnv({ CLAUDE_PROJECT_DIR: root }),
    );
    assert.equal(r.status, 0);
    assert.equal(r.stdout, "");
  }
});

test("an unattended run: do not ask, record choices, stop for what is reserved for the owner", () => {
  const root = makeProject();
  const env = { FINANCE_TASK: "T001", FINANCE_PHASE: "spec", FINANCE_ROLE: "spec-writer" };
  const context = (extra) =>
    start(root, {}, { ...env, ...extra }).json.hookSpecificOutput.additionalContext;
  const text = context({ FINANCE_AUTO: "1" });
  assert.match(text, /This run is unattended:.*Do not ask or wait\..*a new or updated dependency/);
  assert.match(text, /"OWNER: <question> Recommended: <your answer>"/);
  assert.ok(text.length < 10_000);
  assert.ok(!context({}).includes("unattended"));
});
test("a restarted phase is told why the last session was not accepted", () => {
  const root = makeProject();
  const env = { FINANCE_TASK: "T001", FINANCE_PHASE: "tests", FINANCE_ROLE: "test-writer" };
  const context = (extra) =>
    start(root, {}, { ...env, ...extra }).json.hookSpecificOutput.additionalContext;
  const why = "partial: table P\nis not covered";
  assert.match(
    context({ FINANCE_RESTART_WHY: why }),
    /This phase runs again\..*: partial: table P is not covered\. Deal with that first/,
  );
  assert.ok(!context({}).includes("This phase runs again"));
});
