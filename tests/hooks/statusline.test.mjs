// A10: the status line renders the documented JSON shape and saves the state files that the
// Stop hook and the runner read.

import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { tempDir } from "../public-check/helpers.mjs";
import { hookEnv, runHook } from "./helpers.mjs";

// Shape of the example in the status line docs (values are illustrative).
const sample = (root) => ({
  cwd: root,
  session_id: "abc123",
  transcript_path: "/path/to/transcript.jsonl",
  model: { id: "claude-opus-5-5", display_name: "Opus" },
  workspace: { current_dir: root, project_dir: root, added_dirs: [] },
  version: "2.1.90",
  cost: { total_cost_usd: 0.01234, total_duration_ms: 45000 },
  context_window: {
    total_input_tokens: 15500,
    total_output_tokens: 1200,
    context_window_size: 200000,
    used_percentage: 8,
    remaining_percentage: 92,
    current_usage: {
      input_tokens: 8500,
      output_tokens: 1200,
      cache_creation_input_tokens: 5000,
      cache_read_input_tokens: 2000,
    },
  },
  rate_limits: {
    five_hour: { used_percentage: 23.5, resets_at: 1738425600 },
    seven_day: { used_percentage: 41.2, resets_at: 1738857600 },
  },
});

test("renders the line and writes session and usage state", () => {
  const root = tempDir("hk-sl-");
  const env = hookEnv({
    CLAUDE_PROJECT_DIR: root,
    FINANCE_TASK: "T012",
    FINANCE_PHASE: "implement",
  });
  const r = runHook("statusline.mjs", sample(root), env);
  assert.equal(r.status, 0);
  assert.equal(r.stdout, "Opus · ctx 16k/200k · 5h 24% · 7d 41% · T012/implement\n");
  const s = JSON.parse(readFileSync(join(root, ".claude/state/session-abc123.json"), "utf8"));
  assert.equal(s.tokens, 15500);
  assert.equal(s.window, 200000);
  assert.equal(s.used_percentage, 8);
  assert.ok(!Number.isNaN(Date.parse(s.ts)));
  const u = JSON.parse(readFileSync(join(root, ".claude/state/usage.json"), "utf8"));
  assert.deepEqual(u.five_hour, { used_percentage: 23.5, resets_at: 1738425600 });
  assert.deepEqual(u.seven_day, { used_percentage: 41.2, resets_at: 1738857600 });
});

test("uses workspace.project_dir when CLAUDE_PROJECT_DIR is unset", () => {
  const root = tempDir("hk-sl-");
  const r = runHook("statusline.mjs", sample(root), hookEnv());
  assert.match(r.stdout, /· -\/-\n$/);
  assert.ok(existsSync(join(root, ".claude/state/session-abc123.json")));
});

test("missing numbers print ?, and usage.json is kept when rate limits are absent", () => {
  const root = tempDir("hk-sl-");
  const env = hookEnv({ CLAUDE_PROJECT_DIR: root });
  runHook("statusline.mjs", sample(root), env);
  const before = readFileSync(join(root, ".claude/state/usage.json"), "utf8");
  const r = runHook(
    "statusline.mjs",
    { session_id: "abc123", model: { display_name: "Opus" } },
    env,
  );
  assert.equal(r.stdout, "Opus · ctx ?k/?k · 5h ?% · 7d ?% · -/-\n");
  assert.equal(readFileSync(join(root, ".claude/state/usage.json"), "utf8"), before);
});

test("never throws: garbage input still prints a line", () => {
  const r = runHook(
    "statusline.mjs",
    "not json",
    hookEnv({ CLAUDE_PROJECT_DIR: tempDir("hk-sl-") }),
  );
  assert.equal(r.status, 0);
  assert.equal(r.stdout, "? · ctx ?k/?k · 5h ?% · 7d ?% · -/-\n");
});
