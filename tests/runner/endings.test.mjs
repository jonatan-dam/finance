// How phases end: done, partial or blocked, the reason told to a restart, the stop log, the
// automatic plan gate, unknown gate answers, dispute lines, package.json scripts, scratch area.

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, test } from "node:test";
import { REPO } from "../public-check/helpers.mjs";
import { approvals, branchWith, DONE, git, jsonResult, makeRunnerRepo } from "./helpers.mjs";
import { PARTIAL, phaseEntry, pnpmDefault, runTask, state, writeState } from "./helpers.mjs";

const MONEY = { id: "T001", slug: "money-helper", type: "feature", risk: "money" };
const CHORE = { id: "T003", slug: "tidy-helper", type: "chore", risk: "normal" };
const BRANCH = "task/T001-money-helper";
const claude = (r) => r.calls.filter((c) => c.bin === "claude");
const stops = (dir) =>
  readFileSync(join(dir, ".claude/state/stops.log"), "utf8")
    .trim()
    .split("\n")
    .map((l) => l.replace(/^\S+ /, ""));
/** A money task at `phase` with all earlier gates approved at the branch head. */
function at(phase, files = { "src/core/SPEC.md": "## Acceptance criteria\n" }) {
  const { dir } = makeRunnerRepo([MONEY]);
  const commit = branchWith(dir, BRANCH, files);
  const g = { approved_at: "2026-12-06T00:00:00.000Z", commit };
  const gates = { spec: g, tests: g, plan: g };
  const names = { tests: ["spec"], plan: ["spec", "tests"], implement: ["spec", "tests", "plan"] };
  writeState(dir, {
    T001: {
      phase,
      gates: Object.fromEntries(names[phase].map((n) => [n, gates[n]])),
      restarts: {},
    },
  });
  return dir;
}

describe("session endings", () => {
  test("a partial tests phase never reaches the gate, and the next session is told why", async () => {
    const dir = at("tests");
    const full = phaseEntry(MONEY, "tests");
    const first = { ...full, stdout: jsonResult(PARTIAL("table P is not covered")) };
    const second = { match: full.match, stdout: jsonResult() }; // adds nothing to the first
    const r = await runTask(dir, ["next"], {
      script: { claude: [first, second], pnpm: pnpmDefault() },
    });
    assert.equal(r.code, 0, r.err);
    const [a, b] = claude(r).map((c) => c.env);
    assert.equal(a.FINANCE_RESTART_WHY, undefined);
    assert.equal(b.FINANCE_RESTART_WHY, "partial: table P is not covered");
    assert.ok(a.FINANCE_TESTS_BASE);
    assert.equal(b.FINANCE_TESTS_BASE, a.FINANCE_TESTS_BASE);
    assert.equal(r.asked.length, 1, "one gate question, after the finished session");
    assert.match(r.out, /Proof: 1 tests in 1 files pass with the throwaway implementation/);
    const st = state(dir).T001;
    assert.equal(st.phase, "[tests]");
    assert.equal(st.why?.tests, undefined);
    assert.deepEqual(stops(dir), [
      "T001 tests restart-1 partial: table P is not covered",
      "T001 [tests] waiting T001: waiting at the tests gate (pnpm task approve T001 tests)",
    ]);
  });

  test("the same reason twice stops the run", async () => {
    const { dir } = makeRunnerRepo([CHORE]);
    const same = { match: "-n T003-plan", repeat: true, stdout: jsonResult() };
    const r = await runTask(dir, ["next"], { script: { claude: [same] } });
    assert.equal(r.code, 1);
    assert.equal(claude(r).length, 2);
    assert.match(r.err, /T003-plan\.md is missing \(the same reason twice in a row/);
    assert.equal(stops(dir).length, 2);
    assert.match(stops(dir)[1], /^T003 plan stopped T003: plan failed: .*is missing/);
  });

  test("blocked stops at once, with the reason; unblock clears it", async () => {
    const { dir } = makeRunnerRepo([CHORE]);
    const text = "SESSION-END: blocked - a fact is unknown\nHANDOFF-COMPLETE s";
    const entry = { ...phaseEntry(CHORE, "plan"), stdout: jsonResult(text) };
    const r = await runTask(dir, ["next"], { script: { claude: [entry] } });
    assert.equal(r.code, 1);
    assert.equal(claude(r).length, 1);
    assert.match(r.err, /plan session is blocked: a fact is unknown/);
    assert.equal(state(dir).T003.blocked, "plan: a fact is unknown");
    assert.equal(state(dir).T003.phase, "plan");
    assert.equal((await runTask(dir, ["unblock", "T003"])).code, 0);
    assert.equal(state(dir).T003.blocked, undefined);
  });

  test("a reply without a SESSION-END line is not accepted as done", async () => {
    const { dir } = makeRunnerRepo([CHORE]);
    const entry = { ...phaseEntry(CHORE, "plan"), stdout: jsonResult("HANDOFF-COMPLETE s") };
    const again = { match: "-n T003-plan", stdout: jsonResult(DONE) };
    const r = await runTask(dir, ["next", "--once"], { script: { claude: [entry, again] } });
    assert.equal(r.code, 0, r.err);
    assert.match(claude(r)[1].env.FINANCE_RESTART_WHY, /no SESSION-END line/);
    assert.equal(state(dir).T003.phase, "[plan]");
  });

  test("a later run of the runner keeps the phase's start and its reason", async () => {
    const dir = at("tests");
    const full = phaseEntry(MONEY, "tests");
    const part = { ...full, stdout: jsonResult("SESSION-END: partial - out of turns") };
    const none = { match: full.match, exit: 1, stdout: "" };
    const r = await runTask(dir, ["next"], { script: { claude: [part, none] } });
    assert.equal(r.code, 1);
    const later = { match: full.match, stdout: jsonResult() }; // changes no test file itself
    const s = await runTask(dir, ["next", "--once"], {
      script: { claude: [later], pnpm: pnpmDefault() },
    });
    assert.equal(s.code, 0, s.err);
    assert.match(claude(s)[0].env.FINANCE_RESTART_WHY, /ended with an error/);
    assert.equal(state(dir).T001.phase, "[tests]");
  });
});

describe("gates", () => {
  const plan = (questions) => ({
    match: "-n T001-plan",
    stdout: jsonResult(),
    actions: [
      {
        write: [
          "docs/tasks/T001-plan.md",
          `# Plan\n\n## Steps\n1. a\n   1. detail\n\n## Open questions\n${questions}\n`,
        ],
      },
      { commit: "T001: plan" },
    ],
  });

  test("the plan gate passes by itself without open questions, and the log says so", async () => {
    const dir = at("plan");
    mkdirSync(join(dir, ".scratch/impl"), { recursive: true });
    writeFileSync(join(dir, ".scratch/impl/x.ts"), "//\n");
    const r = await runTask(dir, ["next"], { script: { claude: [plan("None")] } });
    assert.deepEqual(
      claude(r).map((c) => c.env.FINANCE_PHASE),
      ["plan", "implement"],
    );
    assert.equal(r.asked.length, 0);
    assert.match(approvals(dir)[0], /T001 plan approved [0-9a-f]{40} automatic: /);
    assert.ok(!existsSync(join(dir, ".scratch")), "deleted before the planner starts");
  });

  test("the plan gate asks with an open question, after a rejection, and for a chore", async () => {
    const dir = at("plan");
    const script = { claude: [plan("- Split the task?"), plan("None")] };
    const r = await runTask(dir, ["next"], { script, answers: ["n", "split it"] });
    assert.equal(r.code, 0, r.err);
    assert.equal(r.asked.filter((q) => q.startsWith("Approve plan")).length, 2);
    assert.equal(state(dir).T001.phase, "[plan]");

    const { dir: d2 } = makeRunnerRepo([CHORE]);
    const entry = phaseEntry(CHORE, "plan");
    entry.actions[0].write[1] = "## Steps\n1. a\n\n## Open questions\nNone\n";
    const c = await runTask(d2, ["next"], { script: { claude: [entry] } });
    assert.deepEqual(c.asked, ["Approve plan for T003? [y/N/d(iff)/q] "]);
  });

  test("an unknown answer asks again instead of rejecting (T014)", async () => {
    const { dir } = makeRunnerRepo([CHORE]);
    const script = { claude: [phaseEntry(CHORE, "plan")] };
    const r = await runTask(dir, ["next"], { script, answers: ["pnpm test approve", "yy", "q"] });
    assert.equal(r.code, 0, r.err);
    assert.equal(r.asked.length, 3);
    assert.match(r.out, /"pnpm test approve" is not an answer/);
    assert.deepEqual(approvals(dir), []);
  });
});

describe("implement phase", () => {
  const impl = (actions, text = DONE) => ({
    match: "-n T001-implement",
    stdout: jsonResult(text),
    actions: [...actions, { commit: "T001: implement" }],
  });
  const code = { write: ["src/core/helper.ts", "export const x = 1;\n"] };

  test("a sentence that names the dispute tag is not a dispute (T017, T034)", async () => {
    const dir = at("implement");
    const file = "docs/tasks/T001-money-helper.md";
    const text = readFileSync(join(dir, file), "utf8").replace(
      "Not started.",
      "- No open `TEST-DISPUTE:` or `SCOPE:` lines.",
    );
    const script = { claude: [impl([code, { write: [file, text] }])] };
    const r = await runTask(dir, ["next", "--once"], { script });
    assert.equal(r.code, 0, r.err);
    assert.equal(state(dir).T001.phase, "review");
  });

  test("package.json: a new script passes, a changed one or a dependency does not", async () => {
    const was = { name: "x", scripts: { check: "a" } };
    const cases = [
      [{ ...was, scripts: { check: "a", demo: "node d.ts" } }, null],
      [{ ...was, scripts: { check: "true" } }, /existing package\.json scripts changed: check/],
      [{ ...was, dependencies: { zod: "1" } }, /changed outside scripts: dependencies/],
    ];
    for (const [now, why] of cases) {
      const { dir } = makeRunnerRepo([MONEY]);
      writeFileSync(join(dir, "package.json"), JSON.stringify(was));
      git(dir, ["add", "-A"]);
      git(dir, ["commit", "-q", "-m", "Synthetic package"]);
      const commit = branchWith(dir, BRANCH, { "src/core/SPEC.md": "# Spec\n" });
      const g = { approved_at: "x", commit };
      const gates = { spec: g, tests: g, plan: g };
      writeState(dir, { T001: { phase: "implement", gates, restarts: {} } });
      const entry = impl(
        [code, { write: ["package.json", JSON.stringify(now)] }],
        "SESSION-END: done",
      );
      const r = await runTask(dir, ["next", "--once"], { script: { claude: [entry] } });
      assert.equal(r.code, why ? 1 : 0, r.err);
      if (why) assert.match(r.err, why);
      const checked = r.calls.some((c) => c.bin === "pnpm");
      assert.equal(checked, !why, "pnpm check never runs with changed check scripts");
    }
  });

  test("a chore that adds a test file is pointed to the tests-only type (T041, T042)", async () => {
    const { dir } = makeRunnerRepo([CHORE]);
    const commit = branchWith(dir, "task/T003-tidy-helper", { "docs/x.md": "x\n" });
    const gates = { plan: { approved_at: "x", commit } };
    writeState(dir, { T003: { phase: "implement", gates, restarts: {} } });
    const entry = {
      match: "-n T003-implement",
      stdout: jsonResult(),
      actions: [{ write: ["src/core/new.test.ts", "//\n"] }, { commit: "T003: tests" }],
    };
    const r = await runTask(dir, ["next"], { script: { claude: [entry] } });
    assert.equal(r.code, 1);
    assert.match(r.err, /ABORT.*new\.test\.ts.*has type: tests-only/);
  });
});

test("temporary test directories are removed when the test process exits", () => {
  const code =
    'import { tempDir } from "./tests/public-check/helpers.mjs"; process.stdout.write(tempDir());';
  const args = ["--input-type=module", "-e", code];
  const r = spawnSync(process.execPath, args, { cwd: REPO, encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
  assert.ok(r.stdout.length > 0 && !existsSync(r.stdout));
});
