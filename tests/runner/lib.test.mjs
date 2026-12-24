// Pure parts of the runner: phase planning, command building (no forbidden flags, ever),
// result and VERDICT parsing, plan-usage decisions, limit-error reset times, plan-step counts.

import assert from "node:assert/strict";
import { describe, test } from "node:test";
import * as task from "../../scripts/task.mjs";
import { ROLES, T0, taskText, verdictStream } from "./helpers.mjs";

const runner = ROLES.runner;
const mk = (type, risk, effort) =>
  task.parseTask(
    `T009-synthetic-${type}.md`,
    taskText({ id: "T009", slug: `synthetic-${type}`, type, risk, effort }),
  );

describe("phase planning (Appendix F)", () => {
  test("steps per type and risk", () => {
    const s = (type, risk) => task.planSteps(runner, mk(type, risk)).join(" ");
    const full = "spec [spec] tests [tests] plan [plan] implement review security [merge]";
    for (const [type, risk] of [
      ["feature", "money"],
      ["feature", "security"],
      ["bug", "money"],
      ["bug", "security"],
    ])
      assert.equal(s(type, risk), full);
    assert.equal(
      s("feature", "normal"),
      "spec [spec] tests [tests] plan [plan] implement review [merge]",
    );
    assert.equal(
      s("bug", "normal"),
      "spec [spec] tests [tests] plan [plan] implement review [merge]",
    );
    assert.equal(s("chore", "normal"), "plan [plan] implement review [merge]");
    assert.equal(s("chore", "money"), "plan [plan] implement review [merge]");
    assert.equal(s("spec-only", "security"), "spec [spec] [merge]");
    assert.throws(() => task.planSteps(runner, mk("unknown", "normal")), /no phases/);
  });

  test("next step, reject target and dispute gate", () => {
    const steps = task.planSteps(runner, mk("feature", "money"));
    assert.equal(task.nextStep(steps, "spec"), "[spec]");
    assert.equal(task.nextStep(steps, "[merge]"), "merged");
    assert.equal(task.rejectTarget(steps, "spec"), "spec");
    assert.equal(task.rejectTarget(steps, "tests"), "tests");
    assert.equal(task.rejectTarget(steps, "merge"), "implement");
    assert.equal(task.disputeGate(steps), "tests");
    assert.equal(task.disputeGate(task.planSteps(runner, mk("chore", "normal"))), "plan");
    assert.equal(task.gateName("[plan]"), "plan");
    assert.equal(task.gateName("plan"), null);
  });

  test("task parsing: branch, sections, effort, allow_deps", () => {
    const t = mk("feature", "money", "high");
    assert.equal(t.branch, "task/T009-synthetic-feature");
    assert.equal(t.effort, "high");
    assert.equal(t.allowDeps, false);
    assert.match(t.goal, /synthetic helper/);
    assert.match(t.acceptance, /returns an integer/);
    assert.equal(mk("feature", "money").effort, null);
  });

  test("plan step count reads only numbered items under ## Steps", () => {
    const text =
      "# Plan\n\n## Steps (at most 7)\n1. a\n2) b\n   3. c\n- d\n\n## Risks\n4. not a step\n";
    assert.equal(task.planStepCount(text), 2, "a nested number is not a step");
    assert.equal(task.planStepCount("# Plan\n"), 0);
  });
});

describe("session endings, disputes and package.json", () => {
  test("planStepCount ignores nested numbers (T009, T034)", () => {
    const nested = "## Steps\n1. a\n   1. detail\n   2. detail\n2. b\n   - 3 x\n";
    assert.equal(task.planStepCount(nested), 2);
    assert.equal(task.planStepCount("## Steps\n 1. a\n 2. b\n"), 2);
    assert.equal(task.planStepCount("## Steps\nnone\n"), 0);
  });

  test("noOpenQuestions: only a section that says none", () => {
    for (const t of ["None", "none.", "- None"])
      assert.ok(task.noOpenQuestions(`## Open questions\n${t}\n\n## Risks\n- x\n`), t);
    for (const t of ["", "None, but see Risks", "- None\n- one?", "Which unit?"])
      assert.ok(!task.noOpenQuestions(`## Open questions\n${t}\n`), t);
    assert.ok(!task.noOpenQuestions("## Steps\n1. a\n"), "no section");
  });

  test("sessionEnd: the last line wins; the reason is one line", () => {
    assert.deepEqual(task.sessionEnd("x\nSESSION-END: done\nHANDOFF-COMPLETE s"), {
      state: "done",
      note: "",
    });
    assert.deepEqual(
      task.sessionEnd("SESSION-END: done\nSESSION-END: partial - table P  is left"),
      {
        state: "partial",
        note: "table P is left",
      },
    );
    assert.equal(task.sessionEnd("SESSION-END: blocked: no fact")?.note, "no fact");
    for (const t of [null, "", "done", "I print SESSION-END: done", "SESSION-END: maybe"])
      assert.equal(task.sessionEnd(t), null, String(t));
  });

  test("hasDispute: only a tag at the start of a line (T017, T034)", () => {
    assert.ok(task.hasDispute("a\nTEST-DISPUTE: f > t: why"));
    assert.ok(task.hasDispute("- TEST-DISPUTE: f > t: why"));
    assert.ok(!task.hasDispute("- No open `TEST-DISPUTE:`, `SPEC-QUESTION:` or `SCOPE:` lines."));
    assert.ok(!task.hasDispute("No TEST-DISPUTE: here"));
  });

  test("packageProblem: new scripts only", () => {
    const was = { name: "x", scripts: { check: "a" }, dependencies: { zod: "1" } };
    const add = (s) => ({ ...was, scripts: { ...was.scripts, ...s } });
    assert.equal(task.packageProblem(was, add({ demo: "node d.ts" })), null);
    assert.match(task.packageProblem(was, add({ check: "true" })), /existing.*check/);
    assert.match(task.packageProblem(was, { ...was, scripts: {} }), /existing.*check/);
    assert.match(task.packageProblem(was, add({ precheck: "x" })), /by themselves: precheck/);
    assert.match(task.packageProblem(was, { ...was, dependencies: {} }), /outside scripts: dep/);
  });

  test("a tests-only task has the tests phase as its work phase", () => {
    const steps = task.planSteps(ROLES.runner, { id: "T1", type: "tests-only", risk: "money" });
    assert.deepEqual(steps, ["tests", "[tests]", "review", "security", "[merge]"]);
    assert.equal(task.rejectTarget(steps, "merge"), "tests");
  });
});

describe("command building", () => {
  test("A12: the spec phase of an effort-high money task", () => {
    const s = task.phaseSession(ROLES, mk("feature", "money", "high"), "spec");
    assert.equal(
      task.formatCommand(s.env, "claude", s.args),
      "FINANCE_TASK=T009 FINANCE_PHASE=spec FINANCE_ROLE=spec-writer claude --agent spec-writer " +
        "--append-system-prompt-file .claude/roles/spec-writer.md --rc -n T009-spec --effort high '/spec-task T009'",
    );
    assert.equal(s.mode, "interactive");
  });

  test("--rc never sits directly before the prompt (it takes an optional name)", () => {
    for (const phase of Object.keys(runner.sessions)) {
      const { args } = task.phaseSession(ROLES, mk("feature", "money", "high"), phase);
      const i = args.indexOf("--rc");
      if (i >= 0) assert.ok(args[i + 1].startsWith("-"), `${phase}: ${args.join(" ")}`);
    }
  });

  test("headless phases: -p, stream-json, max turns and permission mode from roles.json", () => {
    const t = mk("feature", "money");
    const s = task.phaseSession(ROLES, t, "tests");
    assert.deepEqual(s.args, [
      "--agent",
      "test-writer",
      "--append-system-prompt-file",
      ".claude/roles/test-writer.md",
      "-n",
      "T009-tests",
      "--effort",
      "high",
      "-p",
      "--output-format",
      "stream-json",
      "--verbose",
      "--max-turns",
      "90",
      "--permission-mode",
      "acceptEdits",
      "/write-tests T009",
    ]);
    assert.deepEqual(s.env, {
      FINANCE_TASK: "T009",
      FINANCE_PHASE: "tests",
      FINANCE_ROLE: "test-writer",
    });
  });

  test("review and security: no --agent, stream-json with subagent text, default mode", () => {
    for (const [phase, skill] of [
      ["review", "review-task"],
      ["security", "security-pass"],
    ]) {
      const s = task.phaseSession(ROLES, mk("feature", "money"), phase);
      assert.ok(!s.args.includes("--agent"));
      assert.ok(!s.args.includes("--append-system-prompt-file"));
      assert.equal(s.env.FINANCE_ROLE, "");
      const a = s.args.join(" ");
      assert.match(a, /-p --output-format stream-json --verbose --forward-subagent-text/);
      assert.match(
        a,
        new RegExp(
          `--max-turns ${runner.review_max_turns} --permission-mode default /${skill} T009$`,
        ),
      );
    }
  });

  test("implement: implementer, or the mechanic for chores", () => {
    assert.equal(
      task.phaseSession(ROLES, mk("feature", "normal"), "implement").role,
      "implementer",
    );
    const c = task.phaseSession(ROLES, mk("chore", "normal"), "implement");
    assert.equal(c.role, "mechanic");
    assert.equal(c.args[1], "mechanic");
  });

  test("no built command ever bypasses permissions, uses auto mode or --bare", () => {
    const bad = (args) =>
      args.some(
        (a, i) =>
          [
            "--dangerously-skip-permissions",
            "--allow-dangerously-skip-permissions",
            "--bare",
          ].includes(a) ||
          (a === "--permission-mode" && ["bypassPermissions", "auto"].includes(args[i + 1])),
      );
    const all = [];
    for (const [type, risk] of [
      ["feature", "money"],
      ["feature", "normal"],
      ["chore", "normal"],
      ["spec-only", "normal"],
      ["bug", "security"],
    ])
      for (const phase of Object.keys(runner.sessions))
        all.push(task.phaseSession(ROLES, mk(type, risk, "max"), phase).args);
    for (const [role, cfg] of Object.entries(ROLES.roles)) {
      all.push(
        task.claudeArgs({
          agent: cfg.agent,
          roleFile: `.claude/roles/${role}.md`,
          rc: true,
          name: role,
        }),
      );
      all.push(
        task.claudeArgs({
          agent: cfg.agent,
          headless: true,
          maxTurns: runner.smoke_max_turns,
          prompt: "/smoke",
        }),
      );
      all.push(
        task.claudeArgs({
          agent: cfg.agent,
          headless: true,
          permissionMode: cfg.permissionMode,
          prompt: "/x",
        }),
      );
    }
    all.push(
      task.claudeArgs({
        headless: true,
        permissionMode: runner.facts_permission_mode,
        prompt: "/reverify-facts --due",
      }),
    );
    all.push(task.claudeArgs({ rc: true, name: "new-task", prompt: "/new-task synthetic" }));
    for (const args of all) assert.ok(!bad(args), args.join(" "));
    assert.ok(all.length > 40);
  });

  test("the builder refuses forbidden modes even if roles.json asked for them", () => {
    for (const mode of ["bypassPermissions", "auto"]) {
      assert.throws(() => task.claudeArgs({ headless: true, permissionMode: mode }), /refusing/);
      const roles = structuredClone(ROLES);
      roles.roles.implementer.permissionMode = mode;
      assert.throws(
        () => task.phaseSession(roles, mk("feature", "money"), "implement"),
        /refusing/,
      );
    }
    assert.throws(() => task.assertSafeArgs(["--bare", "-p"]), /refusing/);
    assert.throws(() => task.assertSafeArgs(["--dangerously-skip-permissions"]), /refusing/);
    assert.throws(() => task.assertSafeArgs(["--permission-mode=auto"]), /refusing/);
  });

  test("shell quoting", () => {
    assert.equal(task.shellQuote("plain-1.md"), "plain-1.md");
    assert.equal(task.shellQuote("a b"), "'a b'");
    assert.equal(task.shellQuote("it's"), `'it'\\''s'`);
    assert.equal(task.formatCommand({ A: "" }, "c", ["x"]), "A='' c x");
  });
});

describe("results and VERDICT parsing", () => {
  test("json result: success, error arm, non-JSON", () => {
    assert.deepEqual(
      task.parseJsonResult(JSON.stringify({ subtype: "success", is_error: false, result: "hi" })),
      {
        text: "hi",
        isError: false,
        subtype: "success",
      },
    );
    const e = task.parseJsonResult(
      JSON.stringify({ subtype: "error_max_turns", is_error: true, errors: ["a", "b"] }),
    );
    assert.equal(e.text, "a\nb");
    assert.equal(e.isError, true);
    assert.equal(task.parseJsonResult("not json").isError, true);
  });

  test("VERDICT from the forked skill's messages (forked-command- parent)", () => {
    const lines = verdictStream(
      "VERDICT: BLOCK\n[blocking] src/x.ts:1: synthetic. Why. Fix.",
      "Summary: PASS",
    );
    const r = task.parseStream(lines.map((m) => JSON.stringify(m)).join("\n"));
    assert.equal(r.verdict, "BLOCK");
    assert.match(r.review, /^VERDICT: BLOCK\n\[blocking\]/);
    assert.equal(r.isError, false);
  });

  test("the last forked VERDICT block wins; main-conversation text is ignored", () => {
    const msgs = [
      {
        type: "assistant",
        parent_tool_use_id: null,
        message: { content: [{ type: "text", text: "VERDICT: BLOCK\nnot mine" }] },
      },
      {
        type: "assistant",
        parent_tool_use_id: "forked-command-a",
        message: { content: [{ type: "text", text: "VERDICT: BLOCK\nfirst" }] },
      },
      {
        type: "assistant",
        parent_tool_use_id: "forked-command-b",
        message: { content: [{ type: "text", text: "VERDICT: PASS\nsecond" }] },
      },
      { type: "result", subtype: "success", is_error: false, result: "done" },
    ];
    const r = task.parseStream(msgs.map((m) => JSON.stringify(m)).join("\n"));
    assert.equal(r.verdict, "PASS");
    assert.equal(r.review, "VERDICT: PASS\nsecond");
  });

  test("falls back to the final result; no VERDICT means none", () => {
    const res = (result) =>
      JSON.stringify({ type: "result", subtype: "success", is_error: false, result });
    assert.equal(task.parseStream(res("Intro\nVERDICT: PASS\n- ok")).verdict, "PASS");
    const none = task.parseStream(res("I could not review this."));
    assert.equal(none.verdict, null);
    assert.equal(task.parseStream("").isError, true);
  });
});

describe("plan usage", () => {
  const limits = runner.usage;
  const at = (s) => T0 / 1000 + s;

  test("below the limits, or with a past reset: no wait", () => {
    assert.equal(task.usageDecision(null, limits, T0).wait, false);
    const low = {
      five_hour: { used_percentage: limits.five_hour_max_pct - 1, resets_at: at(100) },
    };
    assert.equal(task.usageDecision(low, limits, T0).wait, false);
    const past = { five_hour: { used_percentage: 100, resets_at: at(-1) } };
    assert.equal(task.usageDecision(past, limits, T0).wait, false);
  });

  test("at a limit: wait until the reset plus the margin; the later window wins", () => {
    const u = {
      five_hour: { used_percentage: limits.five_hour_max_pct, resets_at: at(100) },
      seven_day: { used_percentage: limits.seven_day_max_pct - 1, resets_at: at(5000) },
    };
    const d = task.usageDecision(u, limits, T0);
    assert.deepEqual(d, {
      wait: true,
      until: (at(100) + limits.reset_margin_s) * 1000,
      which: "five_hour",
      pct: limits.five_hour_max_pct,
    });
    u.seven_day.used_percentage = 100;
    assert.equal(task.usageDecision(u, limits, T0).which, "seven_day");
  });

  test("limit errors: reset time from epoch, ISO or clock text; other errors are not limits", () => {
    const m = limits.reset_margin_s * 1000;
    assert.equal(
      task.limitReset("Claude AI usage limit reached|1765000000", T0, limits.reset_margin_s).until,
      1765000000000 + m,
    );
    assert.equal(
      task.limitReset("rate limit; resets_at: 1765000000", T0, 60).until,
      1765000000000 + 60000,
    );
    const iso = "2026-12-06T15:00:00Z";
    assert.equal(
      task.limitReset(`You've hit your session limit, resets ${iso}`, T0, 0).until,
      Date.parse(iso),
    );
    const clock = task.limitReset("You've hit your weekly limit · resets 3pm", T0, 0);
    assert.ok(clock.until > T0 && clock.until <= T0 + 24 * 3600 * 1000);
    assert.equal(new Date(clock.until).getHours(), 15);
    assert.deepEqual(task.limitReset("You've hit your session limit", T0, 0), { until: null });
    assert.equal(task.limitReset("TypeError: something else", T0, 0), null);
  });
});

describe("helpers from the first two tasks", () => {
  test("missingGates: gates before the phase without approval; null for an unknown phase", () => {
    const steps = task.planSteps(runner, mk("feature", "normal"));
    const ok = { approved_at: "x", commit: "c" };
    assert.deepEqual(task.missingGates(steps, "spec", {}), []);
    assert.deepEqual(task.missingGates(steps, "implement", { spec: ok, plan: ok }), ["tests"]);
    assert.deepEqual(task.missingGates(steps, "[merge]", { spec: ok, tests: ok, plan: ok }), []);
    assert.equal(task.missingGates(steps, "security", {}), null);
  });

  test("blockingFixers: one per blocking line; untagged is implement, unknown is owner", () => {
    const text = [
      "VERDICT: BLOCK",
      "[blocking] a.ts:1: x.",
      "[blocking:tests] b.ts:2: y.",
      "[blocking:spec] S.md:3: z.",
      "[blocking:owner] r.md:1: w.",
      "[blocking:later] c.ts:1: v.",
      "[should] d.ts:1: u.",
      "  [blocking:implement] not at the start of a line",
    ].join("\n");
    assert.deepEqual(task.blockingFixers(text), ["implement", "tests", "spec", "owner", "owner"]);
    assert.deepEqual(task.blockingFixers("VERDICT: PASS\nNo findings."), []);
  });

  test("relativizePaths and HOME_PATH", () => {
    const root = "/srv/synthetic/repo";
    assert.equal(task.relativizePaths(`${root}/src/x.ts:1 and ${root}`, root), "src/x.ts:1 and .");
    assert.ok(task.HOME_PATH.test("see /home/someone/x.ts:1"));
    assert.ok(task.HOME_PATH.test("`/Users/someone/x`"));
    assert.ok(task.HOME_PATH.test("C:\\Users\\someone\\x"));
    assert.ok(!task.HOME_PATH.test("src/root/x.ts:1 and docs/home/y.md"));
  });

  test("isImplementation: source files only, not tests, stubs or docs", () => {
    assert.ok(task.isImplementation("src/config/load.ts"));
    for (const f of [
      "src/config/x.test.ts",
      "src/config/index.ts",
      "src/config/types.ts",
      "src/config/SPEC.md",
      "docs/a.ts",
    ])
      assert.ok(!task.isImplementation(f), f);
  });
});
