// The turn-budget hook: silent without FINANCE_MAX_TURNS; from max - turn_warn_margin on, every
// tool call adds a hand-off nudge (review phases: reply now).

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, test } from "node:test";
import { hookEnv, makeProject, ROLES_FILE, runHook } from "./helpers.mjs";

const margin = JSON.parse(readFileSync(ROLES_FILE, "utf8")).runner.turn_warn_margin;
let n = 0;
const sid = () => `turns-test-${process.pid}-${++n}`;
const call = (root, id, env) =>
  runHook(
    "turns.mjs",
    { hook_event_name: "PostToolUse", session_id: id, cwd: root, tool_name: "Read" },
    hookEnv({ CLAUDE_PROJECT_DIR: root, ...env }),
  );

describe("turn budget (PostToolUse)", () => {
  test("silent without FINANCE_MAX_TURNS", () => {
    const root = makeProject();
    const id = sid();
    for (let i = 0; i < margin + 5; i++) assert.equal(call(root, id, {}).stdout.trim(), "");
  });

  test("nudges from max - margin on; implement is told to hand off, review to reply", () => {
    for (const [phase, want] of [
      ["implement", /\/end-session/],
      ["review", /VERDICT/],
    ]) {
      const root = makeProject();
      const id = sid();
      const max = margin + 3;
      const env = { FINANCE_MAX_TURNS: String(max), FINANCE_PHASE: phase };
      const out = Array.from({ length: 5 }, () => call(root, id, env));
      assert.equal(out[0].stdout.trim(), "");
      assert.equal(out[1].stdout.trim(), "");
      for (const r of out.slice(2)) {
        assert.equal(r.status, 0);
        assert.equal(r.json?.hookSpecificOutput?.hookEventName, "PostToolUse");
        assert.match(r.json.hookSpecificOutput.additionalContext, want);
      }
    }
  });
});
