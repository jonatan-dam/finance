// The unattended run of one task (pnpm task next --auto --id T###): the gates without questions,
// disputes, send-backs and what is reserved for the owner. The merge: auto-merge.test.mjs.
// Fake claude, gh, pnpm and bwrap; synthetic data only.

import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, test } from "node:test";
import { CHECKLISTS } from "../../scripts/gates.mjs";
import { approvals, branchWith, DONE, gateEntry, ghMerge, git, inboxLines } from "./helpers.mjs";
import { jsonResult, makeRunnerRepo, phaseEntry, pnpmDefault, runTask, state } from "./helpers.mjs";
import { taskText, verdictStream, writeState } from "./helpers.mjs";

const T = { id: "T001", slug: "money-helper", type: "feature", risk: "money" };
const BRANCH = "task/T001-money-helper";
const AUTO = ["next", "--auto", "--id", "T001"];
const ONCE = [...AUTO, "--once"];
const spec = { ...phaseEntry(T, "spec"), stdout: jsonResult(DONE) };
const all = ["tests", "plan", "implement", "review", "security", "status"].map((p) =>
  phaseEntry(T, p),
);
const gates = ["spec", "tests", "plan", "merge"].map((g) => gateEntry(T, g));
const names = (r) =>
  r.calls
    .filter((c) => c.bin === "claude")
    .map((c) => c.argv[c.argv.indexOf("-n") + 1].replace("T001-", ""));
const sessionsOf = (r, name) =>
  r.calls.filter((c) => c.bin === "claude" && c.argv.includes(`T001-${name}`));
const run = (dir, script, argv = AUTO) =>
  runTask(dir, argv, { script: { pnpm: pnpmDefault(), ...script } });
const ok = { approved_at: "2026-12-06T10:00:00.000Z" };

/** The task at a phase, with a branch that holds the given files, and the gates before it passed. */
function at(phase, files = {}, more = {}) {
  const { dir, origin } = makeRunnerRepo([T]);
  const head = branchWith(dir, BRANCH, {
    "src/core/SPEC.md": "# Spec\n\n## Acceptance criteria\n\n- [ ] x\n",
    "src/core/helper.test.ts": "// synthetic test\n",
    "docs/tasks/T001-plan.md": "# Plan\n\n## Steps\n1. a\n\n## Open questions\nnone\n",
    ...files,
  });
  const order = [
    "spec",
    "[spec]",
    "tests",
    "[tests]",
    "plan",
    "[plan]",
    "implement",
    "review",
    "security",
    "[merge]",
  ];
  const before = order.slice(0, order.indexOf(phase)).filter((s) => s.startsWith("["));
  const passed = Object.fromEntries(before.map((g) => [g.slice(1, -1), { ...ok, commit: head }]));
  writeState(dir, {
    T001: { phase, gates: passed, restarts: {}, proof: "Proof: synthetic", ...more },
  });
  return { dir, origin, head };
}

describe("unattended: a whole task", () => {
  test("spec to merge with no question; every session headless, every check in the box", async () => {
    const { dir, origin } = makeRunnerRepo([T]);
    const r = await run(dir, { claude: [spec, ...all, ...gates], gh: ghMerge() });
    assert.equal(r.code, 0, r.err);
    assert.deepEqual(r.asked, []);
    assert.equal(state(dir).T001.phase, "merged");
    assert.deepEqual(names(r), [
      "spec",
      "gate-spec",
      "tests",
      "gate-tests",
      "plan",
      "gate-plan",
      "implement",
      "review",
      "security",
      "status",
      "gate-merge",
    ]);
    for (const c of r.calls.filter((x) => x.bin === "claude")) {
      assert.ok(c.argv.includes("-p") && !c.argv.includes("--rc"), c.argv.join(" "));
      assert.equal(c.env.FINANCE_AUTO, "1");
    }
    const log = approvals(dir);
    assert.deepEqual(
      log.map((l) => l.split(" ").slice(2, 4).join(" ")),
      ["spec approved", "tests approved", "plan approved", "merge approved"],
    );
    for (const l of log) assert.match(l, / automatic: gate-reviewer, \d+ items, no blocking no$/);
    const gate = sessionsOf(r, "gate-tests")[0];
    assert.equal(gate.argv.at(-1), "/gate-check T001 tests");
    assert.match(gate.env.FINANCE_CHECKLIST, /^T1 \(blocking/);
    assert.match(gate.env.FINANCE_EVIDENCE, /Proof: 1 tests in 1 files/);
    // the merge reviewer gets the findings of the two reviews
    assert.match(
      sessionsOf(r, "gate-merge")[0].env.FINANCE_EVIDENCE,
      /the review session's reply[^]*- none/,
    );
    const boxed = r.calls
      .filter((c) => c.bin === "bwrap")
      .map((c) => c.argv.slice(c.argv.indexOf("--") + 2).join(" "));
    assert.ok(
      boxed.includes("-s test") &&
        boxed.includes("-s typecheck") &&
        boxed.includes("-s test:tools"),
    );
    assert.ok(!boxed.some((c) => /public:check|secrets:scan/.test(c)));
    // every pnpm command but those two comes straight from the box
    const order = r.calls.filter((c) => c.bin === "bwrap" || c.bin === "pnpm");
    for (const [i, c] of order.entries())
      if (c.bin === "pnpm" && !/public:check|secrets:scan/.test(c.argv.join(" ")))
        assert.equal(order[i - 1]?.bin, "bwrap", c.argv.join(" "));
    const pnpm = order.filter((c) => c.bin === "pnpm").map((c) => c.argv.join(" "));
    assert.ok(pnpm.includes("-s public:check") && pnpm.includes("-s secrets:scan"));
    assert.equal(
      pnpm.filter((c) => !boxed.includes(c) && !/public:check|secrets:scan/.test(c)).length,
      0,
    );
    const merge = r.calls.find((c) => c.bin === "gh" && c.argv[1] === "merge").argv;
    const pushed = git(origin, ["rev-parse", BRANCH]).trim();
    assert.deepEqual(merge.slice(-4), [
      "--squash",
      "--delete-branch",
      "--match-head-commit",
      pushed,
    ]);
  });

  test("--auto needs one task, a box that works, usable checklists, and no new dependency", async () => {
    const { dir } = makeRunnerRepo([T, { ...T, id: "T002", slug: "dep-helper", allowDeps: true }]);
    const none = await run(dir, {}, ["next", "--auto"]);
    assert.deepEqual([none.code, none.calls.length], [2, 0]);
    const dep = await run(dir, {}, ["next", "--auto", "--id", "T002"]);
    assert.equal(dep.code, 2);
    assert.match(dep.err, /allow_deps: true, which is reserved for you/);
    const box = await runTask(dir, AUTO, { env: { BWRAP_BIN: "/no/such/bwrap" } });
    assert.equal(box.code, 1);
    assert.match(box.err, /the box for checks does not work here/);
    const lists = JSON.parse(readFileSync(join(dir, CHECKLISTS), "utf8"));
    lists.plan.push(...["Q1", "Q2", "Q3"].map((id) => ({ ...lists.plan[0], id })));
    writeFileSync(join(dir, CHECKLISTS), JSON.stringify(lists));
    const wide = await run(dir, {});
    assert.equal(wide.code, 2);
    assert.match(wide.err, /plan checklist has 11 items \(at most 10\)/);
  });
});

test("pnpm task box: pnpm check in the box, step by step; a failing step is named", async () => {
  const { dir } = makeRunnerRepo([T]);
  const good = await runTask(dir, ["box"]);
  assert.equal(good.code, 0, good.err);
  assert.match(good.out, /pnpm check passed in the box/);
  assert.equal(good.calls.filter((c) => c.bin === "pnpm").length, 9);
  const bad = await runTask(dir, ["box"], {
    script: { pnpm: [{ match: "-s lint", exit: 1, stdout: "lint x" }] },
  });
  assert.equal(bad.code, 1);
  assert.match(bad.err, /lint x[^]*in the box: pnpm check failed/);
});

describe("unattended: gates", () => {
  test("a blocking no sends each phase back with the reason; the third time sets the task aside", async () => {
    for (const [gate, id] of [
      ["spec", "S4"],
      ["tests", "T1"],
      ["plan", "P1"],
    ]) {
      const { dir } = at(`[${gate}]`);
      const no = {
        ...gateEntry(T, gate, { [id]: "no | src/core/SPEC.md:5 lacks it" }),
        repeat: true,
      };
      const back = await run(dir, { claude: [no] }, ONCE);
      assert.equal(back.code, 0, back.err);
      const st = state(dir).T001;
      assert.deepEqual([st.phase, st.gates[gate]], [gate, undefined]);
      assert.match(
        st.why[gate],
        new RegExp(`the ${gate} gate said no \\(round 1\\).*${id}.*SPEC\\.md:5 lacks it`),
      );
      assert.match(
        approvals(dir).at(-1),
        new RegExp(`${gate} rejected \\w+ automatic: gate-reviewer, round 1: ${id}`),
      );

      writeState(dir, {
        T001: { ...st, phase: `[${gate}]`, auto: { rounds: { [`the ${gate} gate`]: 2 } } },
      });
      const aside = await run(dir, { claude: [no] }, ONCE);
      assert.equal(aside.code, 1);
      assert.match(state(dir).T001.blocked, /^waiting for you: the \w+ gate said no 3 times/);
      assert.match(inboxLines(dir).at(-1), /T001 question the \w+ gate said no 3 times/);
    }
  });

  test("the next session of the phase gets the reason", async () => {
    const { dir } = at("[tests]");
    const more = { ...phaseEntry(T, "tests"), match: "-n T001-tests" };
    more.actions = [
      { append: ["src/core/helper.test.ts", "// one more\n"] },
      ...more.actions.slice(1),
    ];
    const r = await run(
      dir,
      {
        claude: [
          gateEntry(T, "tests", { T1: "no | no test for the limit" }),
          more,
          gateEntry(T, "tests"),
        ],
      },
      AUTO,
    );
    assert.match(sessionsOf(r, "tests")[0].env.FINANCE_RESTART_WHY, /T1 .*no test for the limit/);
    assert.ok(state(dir).T001.gates.tests);
  });

  test("a yes without evidence blocks; a minor no passes and is listed in the inbox", async () => {
    const a = at("[plan]");
    await run(a.dir, { claude: [gateEntry(T, "plan", { P1: "yes | none" })] }, ONCE);
    assert.equal(state(a.dir).T001.phase, "plan");
    const b = at("[plan]");
    const r = await run(
      b.dir,
      { claude: [gateEntry(T, "plan", { P8: "no | step 3 says later" })] },
      ONCE,
    );
    assert.equal(r.code, 0, r.err);
    assert.equal(state(b.dir).T001.phase, "implement");
    assert.match(inboxLines(b.dir)[0], /T001 follow-up P8 .*step 3 says later/);
  });

  test("the plan gate can send the work back to the spec: every later gate is open again", async () => {
    const { dir } = at("[plan]");
    await run(
      dir,
      { claude: [gateEntry(T, "plan", { P5: "no:spec | rule 3 contradicts the plan" })] },
      ONCE,
    );
    const st = state(dir).T001;
    assert.deepEqual([st.phase, st.gates], ["spec", {}]);
  });

  test("open plan questions are answered as recommended, and listed as decided", async () => {
    const plan = "# Plan\n\n## Steps\n1. a\n\n## Open questions\n- Round up? Recommended: yes\n";
    const { dir } = at("[plan]", { "docs/tasks/T001-plan.md": plan });
    await run(dir, { claude: [gateEntry(T, "plan")] }, ONCE);
    assert.equal(state(dir).T001.phase, "implement");
    assert.match(inboxLines(dir)[0], /T001 decided plan questions: - Round up\? Recommended: yes/);
  });

  test("an answer that cannot be used is asked again once; the reviewer may change nothing", async () => {
    const { dir } = at("[plan]");
    const chat = { match: "gate-plan", stream: verdictStream("VERDICT: PASS\nLooks good to me.") };
    const second = await run(dir, { claude: [chat, gateEntry(T, "plan")] }, ONCE);
    assert.equal(second.code, 0, second.err);
    assert.equal(sessionsOf(second, "gate-plan").length, 2);
    const b = at("[plan]");
    const twice = await run(b.dir, { claude: [chat, chat] }, ONCE);
    assert.equal(twice.code, 1);
    assert.match(twice.err, /no usable answer twice/);
    assert.equal(state(b.dir).T001.phase, "[plan]");
    const c = at("[plan]");
    const wrote = { ...gateEntry(T, "plan"), actions: [{ write: ["src/core/x.ts", "x"] }] };
    const w = await run(c.dir, { claude: [wrote] }, ONCE);
    assert.match(w.err, /the gate reviewer left changes: src\/core\/x\.ts/);
  });

  test("criteria and tests that were removed go to the reviewer and to the inbox", async () => {
    const { dir } = makeRunnerRepo([T]);
    const old = "# Spec\n\n- [ ] keeps\n  its second line\n- [ ] refuses zero\n";
    writeFileSync(join(dir, "src/core/SPEC.md"), old);
    writeFileSync(
      join(dir, "src/core/old.test.ts"),
      'it("refuses zero", () => {});\nit("adds", () => {});\n',
    );
    git(dir, ["add", "-A"]);
    git(dir, ["commit", "-q", "-m", "approved before"]);
    git(dir, ["push", "-q", "origin", "main"]);
    const head = branchWith(dir, BRANCH, {
      "src/core/SPEC.md": old.replace("- [ ] refuses zero\n", ""),
      "src/core/old.test.ts": 'it("adds", () => {});\n',
    });
    writeState(dir, {
      T001: { phase: "[tests]", gates: { spec: { ...ok, commit: head } }, restarts: {} },
    });
    const r = await run(dir, { claude: [gateEntry(T, "tests")] }, ONCE);
    const told = sessionsOf(r, "gate-tests")[0].env.FINANCE_EVIDENCE;
    assert.match(told, /criterion gone or changed in src\/core\/SPEC\.md: refuses zero/);
    assert.doesNotMatch(told, /second line/);
    assert.match(told, /tests gone from src\/core\/old\.test\.ts: refuses zero/);
    const listed = () => inboxLines(dir).filter((l) => / loosened /.test(l)).length;
    assert.equal(listed(), 3);
    // the next gate tells its reviewer again, but the inbox has each line once; unblock keeps that
    const st = state(dir).T001;
    writeState(dir, {
      T001: { ...st, phase: "[tests]", gates: { spec: st.gates.spec }, blocked: "synthetic" },
    });
    assert.equal((await run(dir, {}, ["unblock", "T001"])).code, 0);
    const again = await run(dir, { claude: [gateEntry(T, "tests")] }, ONCE);
    assert.equal(again.code, 0, again.err);
    const facts = sessionsOf(again, "gate-tests")[0].env.FINANCE_EVIDENCE;
    assert.match(facts, /criterion gone or changed in src\/core\/SPEC\.md: refuses zero/);
    assert.equal(listed(), 3);
  });
});

describe("unattended: reserved for the owner", () => {
  test("an owner item: one question; after unblock the reviewer knows that it was answered", async () => {
    const { dir } = at("[plan]");
    const r = await run(
      dir,
      { claude: [gateEntry(T, "plan", { P4: "no | a new listening port" })] },
      ONCE,
    );
    assert.equal(r.code, 1);
    assert.match(r.err, /set aside: P4 .*a new listening port\nTo go on .*pnpm task unblock T001/);
    assert.match(inboxLines(dir)[0], /T001 question P4 /);
    const stays = await run(dir, {}, ONCE);
    assert.match(stays.err, /T001 is blocked: waiting for you/);
    await run(dir, {}, ["unblock", "T001"]);
    const on = await run(dir, { claude: [gateEntry(T, "plan")] }, ONCE);
    assert.equal(on.code, 0, on.err);
    assert.match(
      sessionsOf(on, "gate-plan")[0].env.FINANCE_EVIDENCE,
      /the owner has read this .*a new listening port/,
    );
  });

  test("an OWNER: line in the task file stops the run once, before any session", async () => {
    const text = taskText(T).replace("- none", "- OWNER: Use a new host? Recommended: no");
    const { dir } = at("plan", { "docs/tasks/T001-money-helper.md": text });
    const r = await run(dir, {}, ONCE);
    assert.equal(r.code, 1);
    assert.equal(names(r).length, 0);
    assert.match(state(dir).T001.blocked, /^waiting for you: Use a new host\? Recommended: no$/);
    await run(dir, {}, ["unblock", "T001"]);
    const on = await run(dir, { claude: [{ ...phaseEntry(T, "plan") }] }, ONCE);
    assert.deepEqual(names(on), ["plan"]);
  });

  test("check configuration, an accepted ADR and package.json scripts are found by the runner", async () => {
    const files = {
      "biome.json": "{}\n",
      "docs/adr/0001-x.md": "# X\n\nStatus: accepted\n\nNew text.\n",
    };
    const { dir } = makeRunnerRepo([T]);
    writeFileSync(join(dir, "package.json"), '{ "scripts": { "check": "x" } }\n');
    git(dir, ["add", "-A"]);
    branchWith(dir, "seed", { "docs/adr/0001-x.md": "# X\n\nStatus: accepted\n" });
    git(dir, ["merge", "-q", "seed"]);
    git(dir, ["push", "-q", "origin", "main"]);
    branchWith(dir, BRANCH, {
      ...files,
      "docs/adr/0002-y.md": "Status: accepted\n",
      "package.json": '{ "scripts": {} }\n',
    });
    writeState(dir, { T001: { phase: "spec", gates: {}, restarts: {} } });
    const r = await run(dir, {}, ONCE);
    assert.match(
      r.err,
      /Is the change to biome\.json \(\w+\), docs\/adr\/0001-x\.md \(\w+\), package\.json \(\w+\) right\?/,
    );
    assert.doesNotMatch(r.err, /0002-y/);
  });
});

describe("unattended: sessions", () => {
  test("a spec session without a SPEC runs again with the reason, then the run stops", async () => {
    const { dir } = makeRunnerRepo([T]);
    const empty = { match: "-n T001-spec", stdout: jsonResult(DONE), repeat: true };
    const r = await run(dir, { claude: [empty] });
    assert.equal(r.code, 1);
    assert.equal(sessionsOf(r, "spec").length, 2);
    assert.match(
      sessionsOf(r, "spec")[1].env.FINANCE_RESTART_WHY,
      /src\/core\/SPEC\.md did not change/,
    );
  });

  test("more than twelve criteria: the spec session has to split the task", async () => {
    const list = (n) => Array.from({ length: n }, (_, i) => `- [ ] criterion ${i}`).join("\n");
    const file = (n) =>
      taskText(T).replace("- [ ] the synthetic helper returns an integer", list(n));
    const big = {
      ...spec,
      actions: [{ write: ["docs/tasks/T001-money-helper.md", file(13)] }, ...spec.actions],
    };
    const small = {
      ...spec,
      actions: [{ write: ["docs/tasks/T001-money-helper.md", file(12)] }, { commit: "split" }],
    };
    const { dir } = makeRunnerRepo([T]);
    const r = await run(dir, { claude: [big, small] }, ONCE);
    assert.equal(r.code, 0, r.err);
    assert.match(
      sessionsOf(r, "spec")[1].env.FINANCE_RESTART_WHY,
      /13 acceptance criteria \(at most 12\)/,
    );
  });

  test("a tests session after a send-back may change nothing: the old proof still holds", async () => {
    const { dir } = at("tests");
    const r = await run(
      dir,
      { claude: [{ match: "-n T001-tests", stdout: jsonResult(DONE) }] },
      ONCE,
    );
    assert.equal(r.code, 0, r.err);
    assert.equal(state(dir).T001.phase, "[tests]");
  });
});

describe("unattended: disputes and reviews", () => {
  const LINE = "TEST-DISPUTE: src/core/helper.test.ts expects 3, the SPEC says 2";
  const dispute = {
    match: "-n T001-implement",
    stdout: jsonResult(`${LINE}\nSESSION-END: blocked - dispute\nHANDOFF-COMPLETE x`),
    actions: [{ write: ["src/core/helper.ts", "half done\n"] }],
  };

  test("upheld: the tests are corrected, the plan stays approved, coding goes on after the gate", async () => {
    const { dir } = at("implement");
    const r = await run(
      dir,
      { claude: [dispute, gateEntry(T, "dispute", { D1: "no | SPEC line 5 gives 2" })] },
      ONCE,
    );
    assert.equal(r.code, 0, r.err);
    assert.match(
      sessionsOf(r, "gate-dispute")[0].env.FINANCE_EVIDENCE,
      /expects 3, the SPEC says 2[^]*set aside in .*\.patch/,
    );
    const st = state(dir).T001;
    assert.equal(st.phase, "tests");
    assert.deepEqual(
      [Object.keys(st.gates), st.resume],
      [["spec", "plan"], { gate: "tests", phase: "implement" }],
    );
    assert.match(st.why.tests, /TEST-DISPUTE upheld.*SPEC line 5 gives 2/);
    assert.match(approvals(dir).at(-1), /tests rejected \w+ automatic: dispute upheld/);
    writeState(dir, { T001: { ...st, phase: "[tests]" } });
    await run(dir, { claude: [gateEntry(T, "tests")] }, ONCE);
    assert.equal(state(dir).T001.phase, "implement");
  });

  test("refused: coding goes on with the reason, and the same line is not judged twice", async () => {
    const { dir } = at("implement");
    const again = { ...phaseEntry(T, "implement"), stdout: jsonResult(`${LINE}\n${DONE}`) };
    const r = await run(dir, { claude: [dispute, gateEntry(T, "dispute")] }, ONCE);
    assert.equal(r.code, 0, r.err);
    const st = state(dir).T001;
    assert.deepEqual([st.phase, Boolean(st.gates.tests)], ["implement", true]);
    const on = await run(dir, { claude: [again] }, ONCE);
    assert.equal(on.code, 0, on.err);
    assert.match(
      sessionsOf(on, "implement")[0].env.FINANCE_RESTART_WHY,
      /the tests follow the SPEC/,
    );
    assert.equal(state(dir).T001.phase, "review");
    assert.match(inboxLines(dir)[0], /decided test dispute refused/);
  });

  test("a third dispute sets the task aside", async () => {
    const { dir } = at("implement", {}, { auto: { rounds: { "a test dispute": 2 } } });
    const r = await run(dir, { claude: [dispute] }, ONCE);
    assert.equal(r.code, 1);
    assert.match(state(dir).T001.blocked, /a test dispute said no 3 times/);
  });

  test("a review that needs tests or a spec sends the task there, once; an owner finding stops it", async () => {
    const block = (fixer) => ({
      match: "-n T001-review",
      stream: verdictStream(
        `VERDICT: BLOCK\n[blocking:${fixer}] src/core/helper.ts:1: synthetic problem.`,
      ),
    });
    for (const [fixer, left] of [
      ["tests", ["spec", "plan"]],
      ["spec", []],
    ]) {
      const { dir } = at("review");
      const r = await run(dir, { claude: [block(fixer)] }, ONCE);
      assert.equal(r.code, 0, r.err);
      const st = state(dir).T001;
      assert.deepEqual([st.phase, Object.keys(st.gates)], [fixer, left]);
      assert.match(st.why[fixer], /repair the \w+ findings in docs\/reviews\/T001\.md/);
      writeState(dir, {
        T001: { ...st, phase: "review", gates: { spec: ok, tests: ok, plan: ok } },
      });
      const again = await run(dir, { claude: [block(fixer)] }, ONCE);
      assert.equal(again.code, 1);
      assert.match(state(dir).T001.blocked, /a second time/);
    }
    const { dir } = at("review");
    const own = await run(dir, { claude: [block("owner")] }, ONCE);
    assert.equal(own.code, 1);
    assert.match(state(dir).T001.blocked, /only you can settle; read docs\/reviews\/T001\.md/);
    const c = at("review");
    const fix = await run(c.dir, { claude: [block("implement")] }, ONCE);
    assert.deepEqual([fix.code, state(c.dir).T001.phase], [0, "implement"]);
  });
});
