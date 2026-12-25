// A6: the Stop hook: per-role checks (fake pnpm on PATH), the context budget from the
// status-line state or the transcript, the hand-off marker, and the no-loop rules.

import assert from "node:assert/strict";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, test } from "node:test";
import { tempDir } from "../public-check/helpers.mjs";
import { fakePnpm, hookEnv, makeProject, put, runHook } from "./helpers.mjs";

let n = 0;
const sid = () => `stop-test-${process.pid}-${++n}`;
const FAIL = fakePnpm({
  exit: 1,
  lines: 200,
  extra: 'echo "Error: ENOENT: no such file or directory"\n',
});
const PASS = fakePnpm({ exit: 0 });

function stop({
  root,
  id,
  role,
  active = false,
  pnpm = PASS,
  transcript,
  last = "Done.",
  env: more,
}) {
  const log = join(tempDir("hk-pnpmlog-"), "log");
  writeFileSync(log, "");
  const env = hookEnv({
    CLAUDE_PROJECT_DIR: root,
    FINANCE_ROLE: role,
    PNPM_LOG: log,
    PATH: `${pnpm}:${process.env.PATH}`,
    ...more,
  });
  const input = {
    hook_event_name: "Stop",
    session_id: id,
    cwd: root,
    stop_hook_active: active,
    last_assistant_message: last,
  };
  if (transcript) input.transcript_path = transcript;
  const r = runHook("stop.mjs", input, env);
  return { ...r, pnpm: readFileSync(log, "utf8").trim() };
}
const setTokens = (root, id, tokens) =>
  put(
    root,
    `.claude/state/session-${id}.json`,
    JSON.stringify({ session_id: id, tokens, window: 200000 }),
  );
const isBlock = (r) => r.json?.decision === "block";
const quiet = (r) =>
  assert.ok(
    r.status === 0 && r.stdout.trim() === "",
    `expected no decision: ${r.stdout}${r.stderr}`,
  );

function transcript(entries) {
  const p = join(tempDir("hk-tr-"), "t.jsonl");
  writeFileSync(p, `${entries.map((e) => JSON.stringify(e)).join("\n")}\n`);
  return p;
}
const usage = (input, cacheRead, cacheCreate, extra = {}) => ({
  type: "assistant",
  ...extra,
  message: {
    role: "assistant",
    content: [{ type: "text", text: "working" }],
    usage: {
      input_tokens: input,
      cache_read_input_tokens: cacheRead,
      cache_creation_input_tokens: cacheCreate,
      output_tokens: 50,
    },
  },
});

describe("role checks", () => {
  test("implementer: failing check:fast -> exit 2 with at most 80 lines", () => {
    const r = stop({ root: makeProject(), id: sid(), role: "implementer", pnpm: FAIL });
    assert.equal(r.status, 2);
    assert.equal(r.pnpm, "-s check:fast");
    const lines = r.stderr.trimEnd().split("\n");
    assert.ok(lines.length <= 80, `${lines.length} lines`);
    assert.match(r.stderr, /check output line 1\n/);
    assert.match(r.stderr, /check output line 200/);
    assert.match(r.stderr, /lines omitted/);
    assert.ok(isBlock(r) && r.json.reason.split("\n").length <= 80);
  });
  test("mechanic runs check:fast; test-writer runs only the type check", () => {
    assert.equal(stop({ root: makeProject(), id: sid(), role: "mechanic", pnpm: FAIL }).status, 2);
    const tw = stop({ root: makeProject(), id: sid(), role: "test-writer", pnpm: FAIL });
    assert.equal(tw.status, 2);
    assert.equal(tw.pnpm, "-s typecheck");
  });
  test("passing checks, other roles and ad-hoc sessions stop quietly", () => {
    const ok = stop({ root: makeProject(), id: sid(), role: "implementer" });
    quiet(ok);
    assert.equal(ok.pnpm, "-s check:fast");
    for (const role of ["planner", "spec-writer", undefined]) {
      const r = stop({ root: makeProject(), id: sid(), role, pnpm: FAIL });
      quiet(r);
      assert.equal(r.pnpm, "");
    }
  });
});

describe("context budget", () => {
  test("soft limit from the status-line state: one nudge per session", () => {
    const root = makeProject();
    const id = sid();
    setTokens(root, id, 130_000);
    const r = stop({ root, id, role: "planner" });
    assert.equal(r.status, 0);
    assert.equal(r.json.hookSpecificOutput.hookEventName, "Stop");
    assert.match(
      r.json.hookSpecificOutput.additionalContext,
      /About 130k tokens: finish the step, run \/end-session, then stop\./,
    );
    quiet(stop({ root, id, role: "planner", active: true }));
    quiet(stop({ root, id, role: "planner" }));
  });
  test("soft limit from the transcript (latest main-conversation usage record)", () => {
    const root = makeProject();
    const t = transcript([
      usage(1000, 1000, 1000),
      usage(1000, 120_000, 4000),
      usage(1, 190_000, 1, { isSidechain: true }),
      { type: "user", message: { content: "x" } },
    ]);
    const r = stop({ root, id: sid(), transcript: t });
    assert.match(r.json?.hookSpecificOutput?.additionalContext ?? "", /About 125k tokens/);
  });
  test("hard limit blocks a role session until the hand-off marker, skipping checks", () => {
    const root = makeProject();
    const id = sid();
    setTokens(root, id, 170_000);
    const r = stop({ root, id, role: "implementer", pnpm: FAIL });
    assert.ok(isBlock(r));
    assert.match(r.json.reason, /Run \/end-session now/);
    assert.equal(r.pnpm, "");
    const done = stop({
      root,
      id,
      role: "implementer",
      active: true,
      last: `Hand-off written.\nHANDOFF-COMPLETE ${id}`,
    });
    quiet(done);
    assert.ok(existsSync(join(root, ".claude/state", `handoff-${id}`)));
    quiet(stop({ root, id, role: "implementer", last: "anything" }));
  });
  test("hand-off marker found in the transcript", () => {
    const root = makeProject();
    const id = sid();
    const t = transcript([
      usage(1000, 170_000, 0),
      {
        type: "assistant",
        message: { content: [{ type: "text", text: `HANDOFF-COMPLETE ${id}` }] },
      },
    ]);
    quiet(stop({ root, id, role: "planner", transcript: t, last: "" }));
    assert.ok(existsSync(join(root, ".claude/state", `handoff-${id}`)));
  });
  test("a marker for another session does not count", () => {
    const root = makeProject();
    const id = sid();
    setTokens(root, id, 170_000);
    assert.ok(
      isBlock(stop({ root, id, role: "planner", last: "HANDOFF-COMPLETE some-other-session" })),
    );
  });
  test("a gate session is never asked for a hand-off: its answers are its last message", () => {
    const root = makeProject();
    for (const tokens of [125_000, 170_000]) {
      const id = sid();
      setTokens(root, id, tokens);
      assert.ok(stop({ root, id }).json, "another session is asked");
      const gate = sid();
      setTokens(root, gate, tokens);
      quiet(stop({ root, id: gate, env: { FINANCE_PHASE: "gate" } }));
    }
  });
  test("ad-hoc session at the hard limit: blocked once, with /clear", () => {
    const root = makeProject();
    const id = sid();
    setTokens(root, id, 170_000);
    const r = stop({ root, id });
    assert.ok(isBlock(r));
    assert.match(r.json.reason, /Run \/end-session, then .*\/clear/);
    quiet(stop({ root, id, active: true }));
    quiet(stop({ root, id }));
  });
});

describe("never loops", () => {
  test("at most 2 blocks in a row; stop_hook_active false starts a new count", () => {
    const root = makeProject();
    const id = sid();
    setTokens(root, id, 170_000);
    assert.ok(isBlock(stop({ root, id, role: "implementer" })));
    assert.ok(isBlock(stop({ root, id, role: "implementer", active: true })));
    quiet(stop({ root, id, role: "implementer", active: true }));
    assert.ok(isBlock(stop({ root, id, role: "implementer", active: false })));
  });
  test("failing checks also stop blocking after 2 in a row", () => {
    const root = makeProject();
    const id = sid();
    assert.equal(stop({ root, id, role: "implementer", pnpm: FAIL }).status, 2);
    assert.equal(stop({ root, id, role: "implementer", pnpm: FAIL, active: true }).status, 2);
    quiet(stop({ root, id, role: "implementer", pnpm: FAIL, active: true }));
  });
});
