// Runner safety rules with fake binaries: the abort on approved-test changes, review and
// hand-off limits, TEST-DISPUTE, plan-usage waits and limit retries, the runner lock,
// public-check before every push and before gh, phase postconditions, smoke and facts.

import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, test } from "node:test";
import { leaksTerm, TERMS } from "../public-check/helpers.mjs";
import {
  approvals,
  branchWith,
  deadPid,
  ghMerge,
  git,
  jsonResult,
  makeRunnerRepo,
  PARTIAL,
} from "./helpers.mjs";
import {
  phaseEntry,
  pnpmDefault,
  ROLES,
  runTask,
  state,
  T0,
  verdictStream,
  vitestAll,
  vitestRun,
  writeState,
} from "./helpers.mjs";

const MONEY = { id: "T001", slug: "money-helper", type: "feature", risk: "money" };
const NORMAL = {
  id: "T002",
  slug: "config-helper",
  type: "feature",
  risk: "normal",
  module: "config",
};
const CHORE = { id: "T003", slug: "tidy-helper", type: "chore", risk: "normal" };
const claude = (r) => r.calls.filter((c) => c.bin === "claude");
const fresh = (phase, extra = {}) => ({ phase, gates: {}, restarts: {}, ...extra });
const gate = (commit) => ({ approved_at: "2026-12-06T00:00:00.000Z", commit });
const allGates = (c) => ({ spec: gate(c), tests: gate(c), plan: gate(c) });
const mergeReady = (c) => ({
  gates: allGates(c),
  verdicts: { review: "VERDICT: PASS" },
  verdict_commits: { review: c },
});
/** Commit files on an existing branch, then check out main again; returns the new head. */
function commitOn(dir, branch, files, message) {
  git(dir, ["checkout", "-q", branch]);
  for (const [rel, text] of Object.entries(files)) writeFileSync(join(dir, rel), text);
  git(dir, ["add", "-A"]);
  git(dir, ["commit", "-q", "-m", message]);
  const head = git(dir, ["rev-parse", "HEAD"]).trim();
  git(dir, ["checkout", "-q", "main"]);
  return head;
}
const syntheticFact = (id, next_check) => ({
  id,
  value: "unknown",
  unit: "percent",
  applies_from: null,
  applies_to: null,
  status: "unknown",
  label: "?",
  source: null,
  checked_on: null,
  next_check,
  trigger: null,
  notes: "Synthetic.",
});
const usage = (dir, pct, resetIn) => {
  mkdirSync(join(dir, ".claude/state"), { recursive: true });
  const u = {
    five_hour: { used_percentage: pct, resets_at: T0 / 1000 + resetIn },
    seven_day: null,
    ts: "x",
  };
  writeFileSync(join(dir, ".claude/state/usage.json"), JSON.stringify(u));
};

describe("implement and review rules", () => {
  test("an approved test file changed by implement aborts the task, never reverts", async () => {
    const { dir } = makeRunnerRepo([MONEY]);
    const head = branchWith(dir, "task/T001-money-helper", {
      "src/core/helper.test.ts": "// approved\n",
    });
    writeState(dir, {
      T001: fresh("implement", { gates: allGates(head) }),
    });
    const edit = {
      match: "-n T001-implement",
      stdout: jsonResult(),
      actions: [{ write: ["src/core/helper.test.ts", "// weakened\n"] }, { commit: "T001: tweak" }],
    };
    const r = await runTask(dir, ["next"], { script: { claude: [edit] } });
    assert.equal(r.code, 1);
    assert.match(r.err, /ABORT: approved test files changed.*src\/core\/helper\.test\.ts/);
    assert.match(state(dir).T001.blocked, /helper\.test\.ts/);
    assert.equal(git(dir, ["show", "HEAD:src/core/helper.test.ts"]), "// weakened\n");
    const again = await runTask(dir, ["next"]);
    assert.equal(again.code, 1);
    assert.match(again.err, /blocked/);
    assert.equal(claude(again).length, 0);
    assert.equal((await runTask(dir, ["unblock", "T001"])).code, 0);
    assert.equal(state(dir).T001.blocked, undefined);
  });

  test("review BLOCK goes back to implement at most review_loops_max times, then stops", async () => {
    const { dir } = makeRunnerRepo([NORMAL]);
    const head = branchWith(dir, "task/T002-config-helper", {
      "src/config/helper.ts": "export const y = 1;\n",
    });
    writeState(dir, { T002: fresh("review", { gates: allGates(head) }) });
    const block = {
      match: "-n T002-review",
      repeat: true,
      stream: verdictStream(
        "VERDICT: BLOCK\n[blocking] src/config/helper.ts:1: synthetic issue. Why. Fix.",
      ),
    };
    const impl = { ...phaseEntry(NORMAL, "implement"), repeat: true };
    const r = await runTask(dir, ["next"], { script: { claude: [block, impl] } });
    const max = ROLES.runner.review_loops_max;
    assert.equal(r.code, 1);
    assert.deepEqual(
      claude(r).map((c) => c.env.FINANCE_PHASE),
      [...Array(max).fill(["review", "implement"]).flat(), "review"],
    );
    const st = state(dir).T002;
    assert.equal(st.review_loops, max + 1);
    assert.match(st.blocked, /review blocked/);
    const review = git(dir, ["show", "HEAD:docs/reviews/T002.md"]);
    assert.match(review, new RegExp(`## review, round ${max + 1}`));
    assert.match(review, /\[blocking\] src\/config\/helper\.ts:1/);
    assert.equal(git(dir, ["status", "--porcelain"]), "");
  });

  test("HANDOFF-COMPLETE without postconditions restarts the phase, at most handoff_restarts_max", async () => {
    const { dir } = makeRunnerRepo([CHORE]);
    const max = ROLES.runner.handoff_restarts_max;
    const handoffs = Array.from({ length: max + 1 }, (_, i) => ({
      match: "-n T003-plan",
      stdout: jsonResult(PARTIAL(`part ${i + 1} is written`)),
    }));
    const r = await runTask(dir, ["next"], { script: { claude: handoffs } });
    assert.equal(r.code, 1);
    assert.equal(claude(r).length, max + 1);
    assert.match(r.err, new RegExp(`plan failed: partial: part ${max + 1} is written`));
    assert.equal(state(dir).T003.restarts.plan, max);
  });

  test("a restart that completes the phase moves on; no marker means no restart", async () => {
    const { dir } = makeRunnerRepo([CHORE]);
    const handoff = { match: "-n T003-plan", stdout: jsonResult(PARTIAL("not written yet")) };
    const r = await runTask(dir, ["next", "--once"], {
      script: { claude: [handoff, phaseEntry(CHORE, "plan")] },
    });
    assert.equal(r.code, 0, r.err);
    assert.equal(claude(r).length, 2);
    assert.equal(state(dir).T003.phase, "[plan]");
    const { dir: d2 } = makeRunnerRepo([CHORE]);
    const quiet = { match: "-n T003-plan", stdout: jsonResult("gave up") };
    const q = await runTask(d2, ["next"], { script: { claude: [quiet] } });
    assert.equal(q.code, 1);
    assert.equal(claude(q).length, 1);
  });

  test("TEST-DISPUTE reopens the tests gate; approving it resumes implement", async () => {
    const { dir } = makeRunnerRepo([MONEY]);
    const head = branchWith(dir, "task/T001-money-helper", {
      "src/core/helper.test.ts": "// approved\n",
    });
    writeState(dir, {
      T001: fresh("implement", {
        gates: { spec: gate(head), tests: gate(head), plan: gate(head) },
      }),
    });
    const dispute = {
      match: "-n T001-implement",
      stdout: jsonResult(
        "TEST-DISPUTE: src/core/helper.test.ts > adds: contradicts the SPEC\nHANDOFF-COMPLETE s",
      ),
    };
    const r = await runTask(dir, ["next"], { script: { claude: [dispute] } });
    assert.equal(r.code, 0, r.err);
    assert.match(r.out, /TEST-DISPUTE; the tests gate is open again/);
    const st = state(dir).T001;
    assert.equal(st.phase, "[tests]");
    assert.equal(st.gates.tests, undefined);
    assert.ok(st.gates.plan);
    assert.equal((await runTask(dir, ["approve", "T001", "tests"])).code, 0);
    assert.equal(state(dir).T001.phase, "implement");
  });

  test("TEST-DISPUTE in the task file's Progress section also counts", async () => {
    const { dir } = makeRunnerRepo([MONEY]);
    const head = branchWith(dir, "task/T001-money-helper", {
      "src/core/helper.ts": "export const x = 1;\n",
    });
    writeState(dir, { T001: fresh("implement", { gates: allGates(head) }) });
    const file = "docs/tasks/T001-money-helper.md";
    const text = readFileSync(join(dir, file), "utf8").replace(
      "Not started.",
      "TEST-DISPUTE: src/core/a.test.ts > b: synthetic",
    );
    const dispute = {
      match: "-n T001-implement",
      stdout: jsonResult("SESSION-END: done"),
      actions: [{ write: [file, text] }, { commit: "T001: hand-off implement" }],
    };
    const r = await runTask(dir, ["next"], { script: { claude: [dispute] } });
    assert.equal(r.code, 0, r.err);
    assert.equal(state(dir).T001.phase, "[tests]");
  });
});

describe("phase postconditions", () => {
  test("tests: files outside the test-writer's paths, or new tests that pass, fail the phase", async () => {
    const { dir } = makeRunnerRepo([MONEY]);
    const head = branchWith(dir, "task/T001-money-helper", {
      "src/core/SPEC.md": "## Acceptance criteria\n",
    });
    writeState(dir, { T001: fresh("tests", { gates: { spec: gate(head) } }) });
    const outside = {
      match: "-n T001-tests",
      stdout: jsonResult("SESSION-END: done"),
      actions: [
        { write: ["src/core/helper.test.ts", "//\n"] },
        { write: ["src/core/helper.ts", "//\n"] },
        { commit: "T001: tests" },
      ],
    };
    const r = await runTask(dir, ["next"], { script: { claude: [outside], pnpm: pnpmDefault() } });
    assert.equal(r.code, 1);
    assert.match(r.err, /outside the test-writer's paths changed: src\/core\/helper\.ts/);

    const { dir: d2 } = makeRunnerRepo([MONEY]);
    const h2 = branchWith(d2, "task/T001-money-helper", {
      "src/core/SPEC.md": "## Acceptance criteria\n",
    });
    writeState(d2, { T001: fresh("tests", { gates: { spec: gate(h2) } }) });
    const passing = { ...phaseEntry(MONEY, "tests"), stdout: jsonResult("SESSION-END: done") };
    const always = { ...vitestRun("src/core/helper.test.ts", { adds: true }), repeat: true };
    const p = await runTask(d2, ["next"], { script: { claude: [passing], pnpm: [always] } });
    assert.equal(p.code, 1);
    assert.match(p.err, /1 tests never fail on the stubs or a fault.*helper\.test\.ts > adds/);
    const ran = p.calls.filter((c) => c.bin === "pnpm").map((c) => c.argv.join(" "));
    const exec = "-s --config.verify-deps-before-run=false exec";
    assert.deepEqual(ran, [
      "-s typecheck",
      "-s fixtures:check",
      `${exec} vitest run --reporter=json --outputFile=prove-report.json src/core/helper.test.ts`,
      `${exec} tsc --noEmit --pretty false`,
      `${exec} vitest run --reporter=json --outputFile=prove-report.json src/core/helper.test.ts`,
      `${exec} eslint .`,
      `${exec} vitest run --reporter=json --outputFile=prove-report.json`,
    ]);
  });

  test("plan: more than plan_steps_max steps fails", async () => {
    const { dir } = makeRunnerRepo([CHORE]);
    const steps = Array.from(
      { length: ROLES.runner.plan_steps_max + 1 },
      (_, i) => `${i + 1}. step`,
    ).join("\n");
    const long = {
      match: "-n T003-plan",
      stdout: jsonResult("SESSION-END: done"),
      actions: [
        { write: ["docs/tasks/T003-plan.md", `## Steps\n${steps}\n`] },
        { commit: "T003: plan" },
      ],
    };
    const r = await runTask(dir, ["next"], { script: { claude: [long] } });
    assert.equal(r.code, 1);
    assert.match(r.err, /has 8 steps/);
  });

  test("a dirty tree after a headless phase fails it; a dirty tree before refuses to start", async () => {
    const { dir } = makeRunnerRepo([CHORE]);
    const dirty = {
      match: "-n T003-plan",
      stdout: jsonResult("SESSION-END: done"),
      actions: [{ write: ["docs/tasks/T003-plan.md", "## Steps\n1. a\n"] }],
    };
    const r = await runTask(dir, ["next"], { script: { claude: [dirty] } });
    assert.equal(r.code, 1);
    assert.match(r.err, /not clean afterwards: docs\/tasks\/T003-plan\.md/);
    const again = await runTask(dir, ["next"]);
    assert.equal(again.code, 1);
    assert.match(again.err, /working tree is not clean; commit or stash first/);
    assert.equal(claude(again).length, 0);
  });

  test("allow_deps: the runner installs and commits a changed lockfile, then pnpm check", async () => {
    const t = { ...CHORE, allowDeps: true };
    const { dir } = makeRunnerRepo([t]);
    const head = branchWith(dir, "task/T003-tidy-helper", {
      "docs/tasks/T003-plan.md": "## Steps\n1. a\n",
    });
    writeState(dir, { T003: fresh("implement", { gates: { plan: gate(head) } }) });
    const pnpm = [
      { match: "^install$", actions: [{ write: ["pnpm-lock.yaml", "lockfileVersion: '9.0'\n"] }] },
    ];
    const r = await runTask(dir, ["next", "--once"], {
      script: { claude: [phaseEntry(t, "implement")], pnpm },
    });
    assert.equal(r.code, 0, r.err);
    assert.equal(git(dir, ["log", "-1", "--format=%s"]).trim(), "T003: update pnpm-lock.yaml");
    assert.deepEqual(
      r.calls.filter((c) => c.bin === "pnpm").map((c) => c.argv.join(" ")),
      ["install", "check"],
    );
    assert.equal(state(dir).T003.phase, "review");
  });
});

describe("plan usage and limits", () => {
  test("waits for the reset (plus margin) before a session; --no-wait exits 3", async () => {
    const { dir } = makeRunnerRepo([CHORE]);
    usage(dir, ROLES.runner.usage.five_hour_max_pct, 100);
    const nw = await runTask(dir, ["next", "--no-wait"], {
      script: { claude: [phaseEntry(CHORE, "plan")] },
    });
    assert.equal(nw.code, 3);
    assert.match(nw.err, /five_hour is at 85%; not waiting/);
    assert.equal(claude(nw).length, 0);
    const r = await runTask(dir, ["next", "--once"], {
      script: { claude: [phaseEntry(CHORE, "plan")] },
    });
    assert.equal(r.code, 0, r.err);
    assert.deepEqual(r.sleeps, [(100 + ROLES.runner.usage.reset_margin_s) * 1000]);
    assert.equal(claude(r).length, 1);
  });

  test("a limit error with a reset time: wait and retry the phase once", async () => {
    const { dir } = makeRunnerRepo([CHORE]);
    const limit = {
      match: "-n T003-plan",
      exit: 1,
      stdout: {
        type: "result",
        subtype: "success",
        is_error: true,
        result: `You've hit your session limit · resets_at ${T0 / 1000 + 300}`,
      },
    };
    const r = await runTask(dir, ["next", "--once"], {
      script: { claude: [limit, phaseEntry(CHORE, "plan")] },
    });
    assert.equal(r.code, 0, r.err);
    assert.equal(claude(r).length, 2);
    assert.deepEqual(r.sleeps, [(300 + ROLES.runner.usage.reset_margin_s) * 1000]);
    assert.equal(state(dir).T003.usage_retries, 1);

    const { dir: d2 } = makeRunnerRepo([CHORE]);
    const twice = await runTask(d2, ["next"], { script: { claude: [limit, limit] } });
    assert.equal(twice.code, 1);
    assert.equal(claude(twice).length, 2);
    const { dir: d3 } = makeRunnerRepo([CHORE]);
    const nw = await runTask(d3, ["next", "--no-wait"], { script: { claude: [limit] } });
    assert.equal(nw.code, 3);
  });
});

describe("runner lock", () => {
  const lockFile = (dir, pid) => {
    mkdirSync(join(dir, ".claude/state"), { recursive: true });
    writeFileSync(join(dir, ".claude/state/runner.lock"), JSON.stringify({ pid, start: "x" }));
  };

  test("a live holder blocks the runner", async () => {
    const { dir } = makeRunnerRepo([CHORE]);
    lockFile(dir, 1);
    const r = await runTask(dir, ["next"], { script: { claude: [phaseEntry(CHORE, "plan")] } });
    assert.equal(r.code, 1);
    assert.match(r.err, /another runner holds/);
    assert.equal(claude(r).length, 0);
    assert.ok(existsSync(join(dir, ".claude/state/runner.lock")));
  });

  test("a stale lock is taken over with a warning and released afterwards", async () => {
    const { dir } = makeRunnerRepo([CHORE]);
    lockFile(dir, deadPid());
    const r = await runTask(dir, ["next", "--once"], {
      script: { claude: [phaseEntry(CHORE, "plan")] },
    });
    assert.equal(r.code, 0, r.err);
    assert.match(r.err, /taking over a stale runner lock/);
    assert.ok(!existsSync(join(dir, ".claude/state/runner.lock")));
  });
});

describe("nothing private reaches GitHub", () => {
  test("public-check runs before the push: a synthetic term in a commit blocks it", async () => {
    const { dir, origin } = makeRunnerRepo([NORMAL]);
    const head = branchWith(
      dir,
      "task/T002-config-helper",
      { "src/config/helper.ts": "export const y = 1;\n" },
      `T002: about ${TERMS[0]}`,
    );
    writeState(dir, { T002: fresh("[merge]", { ...mergeReady(head), status_commit: head }) });
    const r = await runTask(dir, ["next"], { script: { gh: ghMerge() }, answers: ["y", "y"] });
    assert.equal(r.code, 1);
    assert.match(
      r.err,
      /public-check failed on main\.\.task\/T002-config-helper; nothing was pushed/,
    );
    assert.equal(git(origin, ["branch", "--list", "task/*"]).trim(), "");
    assert.equal(r.calls.length, 0);
    assert.equal(r.asked.length, 0);
    assert.ok(!leaksTerm(`${r.out}\n${r.err}`));
  });

  test("PR text is scanned before gh: a synthetic term in the goal means gh is never called", async () => {
    const t = { ...NORMAL, goal: `Synthetic goal mentioning ${TERMS[1]} by mistake.` };
    const { dir, origin } = makeRunnerRepo([t]);
    const head = branchWith(dir, "task/T002-config-helper", {
      "src/config/helper.ts": "export const y = 1;\n",
    });
    writeState(dir, { T002: fresh("[merge]", { ...mergeReady(head), status_commit: head }) });
    const r = await runTask(dir, ["next"], { script: { gh: ghMerge() }, answers: ["y", "y"] });
    assert.equal(r.code, 1);
    assert.match(r.err, /PR title or body failed public-check; nothing was pushed/);
    assert.equal(r.calls.filter((c) => c.bin === "gh").length, 0);
    assert.equal(git(origin, ["branch", "--list", "task/T002-config-helper"]).trim(), "");
    assert.ok(!leaksTerm(`${r.out}\n${r.err}`));
    assert.deepEqual(
      approvals(dir).map((l) => l.split(" ")[3]),
      ["approved"],
    );
  });

  test("the merge waits for checks; failing checks stop before the merge", async () => {
    const { dir } = makeRunnerRepo([NORMAL]);
    const head = branchWith(dir, "task/T002-config-helper", {
      "src/config/helper.ts": "export const y = 1;\n",
    });
    writeState(dir, { T002: fresh("[merge]", { ...mergeReady(head), status_commit: head }) });
    const gh = [
      { match: "^pr view", stdout: "7\n" },
      { match: "^pr edit" },
      { match: "^pr checks", exit: 1 },
    ];
    const r = await runTask(dir, ["next"], { script: { gh }, answers: ["y", "y"] });
    assert.equal(r.code, 1);
    assert.match(r.err, /PR checks failed; not merging/);
    const ran = r.calls.map((c) => c.argv.slice(0, 2).join(" "));
    assert.deepEqual(ran, ["pr view", "pr edit", "pr checks", "pr checks"]);
    assert.equal(state(dir).T002.phase, "[merge]");
  });

  test("the merge retries the checks while GitHub reports none yet", async () => {
    const { dir } = makeRunnerRepo([NORMAL]);
    const head = branchWith(dir, "task/T002-config-helper", {
      "src/config/helper.ts": "export const y = 1;\n",
    });
    writeState(dir, { T002: fresh("[merge]", { ...mergeReady(head), status_commit: head }) });
    const none = "no checks reported on the 'task/T002-config-helper' branch\n";
    const gh = [
      { match: "^pr view", stdout: "7\n" },
      { match: "^pr edit" },
      { match: "^pr checks .*--watch$", exit: 1 },
      { match: "^pr checks", stdout: none, exit: 1 },
      { match: "^pr checks .*--watch$" },
      { match: "^pr merge" },
    ];
    const r = await runTask(dir, ["next"], { script: { gh }, answers: ["y", "y"] });
    assert.equal(r.code, 0, r.err);
    const ran = r.calls.filter((c) => c.bin === "gh").map((c) => c.argv.slice(0, 2).join(" "));
    assert.deepEqual(ran, [
      "pr view",
      "pr edit",
      "pr checks",
      "pr checks",
      "pr checks",
      "pr merge",
    ]);
    assert.ok(r.sleeps.includes(10_000));
    assert.equal(state(dir).T002.phase, "merged");
  });

  test("the merge retries the checks while they are still pending", async () => {
    const { dir } = makeRunnerRepo([NORMAL]);
    const head = branchWith(dir, "task/T002-config-helper", {
      "src/config/helper.ts": "export const y = 1;\n",
    });
    writeState(dir, { T002: fresh("[merge]", { ...mergeReady(head), status_commit: head }) });
    const gh = [
      { match: "^pr view", stdout: "7\n" },
      { match: "^pr edit" },
      { match: "^pr checks .*--watch$", exit: 1 },
      { match: "^pr checks", stdout: "check\tpending\t0\n", exit: 8 },
      { match: "^pr checks .*--watch$" },
      { match: "^pr merge" },
    ];
    const r = await runTask(dir, ["next"], { script: { gh }, answers: ["y", "y"] });
    assert.equal(r.code, 0, r.err);
    const ran = r.calls.filter((c) => c.bin === "gh").map((c) => c.argv.slice(0, 2).join(" "));
    assert.deepEqual(ran, [
      "pr view",
      "pr edit",
      "pr checks",
      "pr checks",
      "pr checks",
      "pr merge",
    ]);
    assert.ok(r.sleeps.includes(10_000));
    assert.equal(state(dir).T002.phase, "merged");
  });

  test("new: a synthetic term in the title stops before claude", async () => {
    const { dir } = makeRunnerRepo([CHORE]);
    const r = await runTask(dir, ["new", `Track ${TERMS[0]} imports`]);
    assert.equal(r.code, 1);
    assert.equal(r.calls.length, 0);
    assert.ok(!leaksTerm(`${r.out}\n${r.err}`));
    const ok = await runTask(dir, ["new", "Synthetic", "import", "summary"], {
      script: { claude: [{ match: "new-task" }] },
    });
    assert.equal(ok.code, 0, ok.err);
    assert.deepEqual(ok.calls[0].argv, [
      "--rc",
      "-n",
      "new-task",
      "/new-task Synthetic import summary",
    ]);
  });
});

describe("smoke, role and facts", () => {
  const smokeScript = (wrong) =>
    Object.entries(ROLES.roles).map(([role, cfg]) => ({
      match: `--agent ${cfg.agent} `,
      stdout: jsonResult(`SMOKE-OK ${role} ${role === wrong ? "haiku" : cfg.model} ${cfg.effort}`),
    }));

  test("smoke: one /smoke per role with --max-turns from roles.json; mismatch exits 1", async () => {
    const { dir } = makeRunnerRepo([CHORE]);
    usage(dir, 100, 1000);
    const r = await runTask(dir, ["smoke", "--no-wait"], { script: { claude: smokeScript(null) } });
    assert.equal(r.code, 0, r.err);
    assert.deepEqual(r.sleeps, []);
    const roles = Object.keys(ROLES.roles);
    assert.deepEqual(
      r.calls.map((c) => c.env.FINANCE_ROLE),
      roles,
    );
    for (const c of r.calls) {
      const a = c.argv.join(" ");
      assert.match(
        a,
        new RegExp(
          `-p --output-format stream-json --verbose --max-turns ${ROLES.runner.smoke_max_turns} /smoke$`,
        ),
      );
      assert.match(
        a,
        new RegExp(`--append-system-prompt-file \\.claude/roles/${c.env.FINANCE_ROLE}\\.md`),
      );
    }
    assert.equal(r.out.split("\n").filter((l) => l.startsWith("OK ")).length, roles.length);
    const bad = await runTask(dir, ["smoke", "--no-wait"], {
      script: { claude: smokeScript("mechanic") },
    });
    assert.equal(bad.code, 1);
    assert.match(
      bad.out,
      /MISMATCH {2}expected "SMOKE-OK mechanic sonnet low", got "SMOKE-OK mechanic haiku low"/,
    );
  });

  test("role: an interactive session with the role's agent and prompt file", async () => {
    const { dir } = makeRunnerRepo([CHORE]);
    const r = await runTask(dir, ["role", "planner"], {
      script: { claude: [{ match: "planner" }] },
    });
    assert.equal(r.code, 0, r.err);
    assert.deepEqual(r.calls[0].argv, [
      "--agent",
      "planner",
      "--append-system-prompt-file",
      ".claude/roles/planner.md",
      "--rc",
      "-n",
      "planner",
      "--effort",
      "high",
    ]);
    assert.equal(r.calls[0].env.FINANCE_ROLE, "planner");
  });

  test("facts: none due stops; due facts run /reverify-facts and offer the merge flow", async () => {
    const env = { FACTS_TODAY: "2026-12-06" };
    const { dir } = makeRunnerRepo([CHORE]);
    const none = await runTask(dir, ["facts"], { env });
    assert.equal(none.code, 0, none.err);
    assert.match(none.out, /none due/);
    assert.equal(none.calls.length, 0);

    const fact = syntheticFact("synthetic.rate", "2026-01-01");
    writeFileSync(join(dir, "data/facts.json"), JSON.stringify({ facts: [fact] }));
    git(dir, ["commit", "-qam", "Synthetic due fact"]);
    const work = {
      match: "reverify-facts",
      stdout: jsonResult("Follow-up tasks: none"),
      actions: [
        {
          write: [
            "data/facts.json",
            JSON.stringify({ facts: [{ ...fact, next_check: "2027-01-01" }] }),
          ],
        },
        { write: ["docs/facts-log.md", "# Facts log\n\n- synthetic.rate confirmed\n"] },
      ],
    };
    const r = await runTask(dir, ["facts"], {
      env,
      script: { claude: [work], gh: ghMerge() },
      answers: ["y", "y"],
    });
    assert.equal(r.code, 0, r.err);
    const c = r.calls.find((x) => x.bin === "claude");
    assert.deepEqual(c.argv, [
      "-n",
      "facts-2026-12-06",
      "-p",
      "--output-format",
      "stream-json",
      "--verbose",
      "--max-turns",
      String(ROLES.runner.facts_max_turns),
      "--permission-mode",
      ROLES.runner.facts_permission_mode,
      "/reverify-facts --due",
    ]);
    assert.equal(c.env.FINANCE_PHASE, "facts");
    assert.equal(
      git(dir, ["log", "-1", "--format=%s", "facts/2026-12-06"]).trim(),
      "Update due facts",
    );
    assert.deepEqual(
      r.calls.filter((x) => x.bin === "gh").map((x) => x.argv[1]),
      ["list", "view", "create", "checks", "merge"],
    );
  });

  test("facts <id>: named ids run /reverify-facts without being due; unknown ids are refused", async () => {
    const env = { FACTS_TODAY: "2026-12-06" };
    const { dir } = makeRunnerRepo([CHORE]);
    const fact = syntheticFact("synthetic.rate", null);
    writeFileSync(join(dir, "data/facts.json"), JSON.stringify({ facts: [fact] }));
    git(dir, ["commit", "-qam", "Synthetic placeholder fact"]);

    const bad = await runTask(dir, ["facts", "synthetic.missing"], { env });
    assert.equal(bad.code, 2);
    assert.equal(bad.calls.filter((x) => x.bin === "claude").length, 0);

    const work = {
      match: "reverify-facts",
      stdout: jsonResult("Follow-up tasks: none"),
      actions: [{ write: ["docs/facts-log.md", "# Facts log\n\n- synthetic.rate checked\n"] }],
    };
    const r = await runTask(dir, ["facts", "synthetic.rate"], {
      env,
      script: { claude: [work], gh: ghMerge() },
      answers: ["y", "y"],
    });
    assert.equal(r.code, 0, r.err);
    const c = r.calls.find((x) => x.bin === "claude");
    assert.equal(c.argv.at(-1), "/reverify-facts synthetic.rate");
    assert.equal(
      git(dir, ["log", "-1", "--format=%s", "facts/2026-12-06"]).trim(),
      "Re-verify facts",
    );
  });
  test("facts: a date branch that already had a PR is not reused", async () => {
    const env = { FACTS_TODAY: "2026-12-06" };
    const { dir } = makeRunnerRepo([CHORE]);
    const fact = syntheticFact("synthetic.rate", null);
    writeFileSync(join(dir, "data/facts.json"), JSON.stringify({ facts: [fact] }));
    git(dir, ["commit", "-qam", "Synthetic placeholder fact"]);
    git(dir, ["push", "-q", "origin", "main"]);

    const work = {
      match: "reverify-facts",
      stdout: jsonResult("Follow-up tasks: none"),
      actions: [{ write: ["docs/facts-log.md", "# Facts log\n\n- synthetic.rate checked\n"] }],
    };
    const r = await runTask(dir, ["facts", "synthetic.rate"], {
      env,
      script: {
        claude: [work],
        gh: [{ match: "^pr list --head facts/2026-12-06 ", stdout: "1" }, ...ghMerge()],
      },
      answers: ["y", "y"],
    });
    assert.equal(r.code, 0, r.err);
    assert.equal(
      git(dir, ["log", "-1", "--format=%s", "facts/2026-12-06-2"]).trim(),
      "Re-verify facts",
    );
  });

  test("merge flow: only an open PR is reused; the merge names the PR number", async () => {
    const env = { FACTS_TODAY: "2026-12-06" };
    const { dir } = makeRunnerRepo([CHORE]);
    const fact = syntheticFact("synthetic.rate", null);
    writeFileSync(join(dir, "data/facts.json"), JSON.stringify({ facts: [fact] }));
    git(dir, ["commit", "-qam", "Synthetic placeholder fact"]);
    git(dir, ["push", "-q", "origin", "main"]);

    const work = {
      match: "reverify-facts",
      stdout: jsonResult("Follow-up tasks: none"),
      actions: [{ write: ["docs/facts-log.md", "# Facts log\n\n- synthetic.rate checked\n"] }],
    };
    const r = await runTask(dir, ["facts", "synthetic.rate"], {
      env,
      script: { claude: [work], gh: ghMerge() },
      answers: ["y", "y"],
    });
    assert.equal(r.code, 0, r.err);
    const gh = r.calls.filter((x) => x.bin === "gh").map((x) => x.argv.join(" "));
    assert.ok(gh.some((l) => l.startsWith("pr view") && l.includes('select(.state == "OPEN")')));
    assert.ok(gh.some((l) => l.startsWith("pr create")));
    assert.ok(gh.includes("pr merge 7 --squash --delete-branch"));
  });
  test("facts <id>: ids are read from main; an id only on another branch is refused", async () => {
    const env = { FACTS_TODAY: "2026-12-06" };
    const { dir } = makeRunnerRepo([CHORE]);
    git(dir, ["checkout", "-qb", "task/T001-side"]);
    const fact = syntheticFact("synthetic.rate", null);
    writeFileSync(join(dir, "data/facts.json"), JSON.stringify({ facts: [fact] }));
    git(dir, ["commit", "-qam", "Placeholder fact on a side branch"]);

    const r = await runTask(dir, ["facts", "synthetic.rate"], { env });
    assert.equal(r.code, 2);
    assert.match(r.err, /only on task\/T001-side/);
    assert.equal(r.calls.filter((x) => x.bin === "claude").length, 0);
  });

  test("facts: the due check reads main, not the current branch", async () => {
    const env = { FACTS_TODAY: "2026-12-06" };
    const { dir } = makeRunnerRepo([CHORE]);
    git(dir, ["checkout", "-qb", "task/T001-side"]);
    const fact = syntheticFact("synthetic.rate", "2026-12-01");
    writeFileSync(join(dir, "data/facts.json"), JSON.stringify({ facts: [fact] }));
    git(dir, ["commit", "-qam", "Due fact on a side branch"]);

    const r = await runTask(dir, ["facts"], { env });
    assert.equal(r.code, 0, r.err);
    assert.match(r.out, /none due/);
    assert.equal(r.calls.filter((x) => x.bin === "claude").length, 0);
  });

  test("facts: changes outside data/ and the facts log are never staged", async () => {
    const env = { FACTS_TODAY: "2026-12-06" };
    const { dir } = makeRunnerRepo([CHORE]);
    writeFileSync(
      join(dir, "data/facts.json"),
      JSON.stringify({ facts: [syntheticFact("synthetic.rate", "2026-01-01")] }),
    );
    git(dir, ["commit", "-qam", "Synthetic due fact"]);
    const work = {
      match: "reverify-facts",
      stdout: jsonResult("SESSION-END: done"),
      actions: [{ write: ["src/core/x.ts", "//\n"] }],
    };
    const r = await runTask(dir, ["facts"], { env, script: { claude: [work] } });
    assert.equal(r.code, 1);
    assert.match(r.err, /changed other files; nothing staged: src\/core\/x\.ts/);
    assert.equal(git(dir, ["diff", "--cached", "--name-only"]), "");
  });
});

describe("lessons from the first two tasks", () => {
  const branch = "task/T002-config-helper";
  const code = { "src/config/helper.ts": "export const y = 1;\n" };

  test("merge gate: no review PASS for the branch head sends the task back to review", async () => {
    const { dir } = makeRunnerRepo([NORMAL]);
    const reviewed = branchWith(dir, branch, code);
    const head = commitOn(
      dir,
      branch,
      { "src/config/helper.ts": "export const y = 2;\n" },
      "T002: change after the review",
    );
    for (const extra of [
      { verdict_commits: { review: reviewed } }, // a PASS, but code changed since
      { verdicts: { review: "VERDICT: BLOCK" } }, // the last verdict is BLOCK
    ]) {
      writeState(dir, {
        T002: fresh("[merge]", { ...mergeReady(head), status_commit: head, ...extra }),
      });
      const r = await runTask(dir, ["next", "--once"]);
      assert.equal(r.code, 0, r.err);
      assert.match(r.out, /no review PASS covers the branch head; running review again/);
      assert.equal(state(dir).T002.phase, "review");
      assert.equal(r.asked.length, 0);
      assert.equal(r.calls.length, 0);
    }
  });

  test("merge gate: a PASS followed only by hand-off and status commits still counts", async () => {
    const { dir } = makeRunnerRepo([NORMAL]);
    const reviewed = branchWith(dir, branch, code);
    const file = "docs/tasks/T002-config-helper.md";
    const head = commitOn(
      dir,
      branch,
      {
        "docs/STATUS.md": "# Project status\n\nSynthetic, updated.\n",
        [file]: `${readFileSync(join(dir, file), "utf8")}\nSynthetic hand-off line.\n`,
      },
      "T002: hand-off status",
    );
    writeState(dir, { T002: fresh("[merge]", { ...mergeReady(reviewed), status_commit: head }) });
    const r = await runTask(dir, ["next"], { answers: ["q"] });
    assert.equal(r.code, 0, r.err);
    assert.deepEqual(r.asked, ["Approve merge for T002? [y/N/d(iff)/q] "]);
    assert.equal(state(dir).T002.phase, "[merge]");
  });

  test("review BLOCK with findings the implementer cannot fix stops at once", async () => {
    const { dir } = makeRunnerRepo([NORMAL]);
    const head = branchWith(dir, branch, code);
    writeState(dir, { T002: fresh("review", { gates: allGates(head) }) });
    const block = {
      match: "-n T002-review",
      stream: verdictStream(
        [
          "VERDICT: BLOCK",
          "[blocking:implement] src/config/helper.ts:1: synthetic issue. Why. Fix.",
          "[blocking:tests] src/config/helper.ts:1: synthetic gap. Why. Fix.",
        ].join("\n"),
      ),
    };
    const r = await runTask(dir, ["next"], { script: { claude: [block] } });
    assert.equal(r.code, 1);
    assert.deepEqual(
      claude(r).map((c) => c.env.FINANCE_PHASE),
      ["review"],
    );
    assert.match(state(dir).T002.blocked, /review findings need: tests/);
    assert.match(r.err, /pnpm task unblock T002 tests/);
    assert.match(git(dir, ["show", "HEAD:docs/reviews/T002.md"]), /\[blocking:tests\]/);
  });

  test("findings are saved with repository-relative paths; a home-directory path is refused", async () => {
    const { dir } = makeRunnerRepo([NORMAL]);
    const root = git(dir, ["rev-parse", "--show-toplevel"]).trim();
    const head = branchWith(dir, branch, code);
    writeState(dir, { T002: fresh("review", { gates: allGates(head) }) });
    const abs = {
      match: "-n T002-review",
      stream: verdictStream(
        `VERDICT: BLOCK\n[blocking] ${root}/src/config/helper.ts:1: synthetic issue. Why. Fix.`,
      ),
    };
    const r = await runTask(dir, ["next", "--once"], { script: { claude: [abs] } });
    assert.equal(r.code, 0, r.err);
    const saved = git(dir, ["show", "HEAD:docs/reviews/T002.md"]);
    assert.match(saved, /^\[blocking\] src\/config\/helper\.ts:1:/m);
    assert.ok(!saved.includes(root));

    const { dir: d2 } = makeRunnerRepo([NORMAL]);
    const h2 = branchWith(d2, branch, code);
    writeState(d2, { T002: fresh("review", { gates: allGates(h2) }) });
    const home = {
      match: "-n T002-review",
      stream: verdictStream(
        "VERDICT: BLOCK\n[blocking] /home/someone/elsewhere/x.ts:1: synthetic. Why. Fix.",
      ),
    };
    const h = await runTask(d2, ["next", "--once"], { script: { claude: [home] } });
    assert.equal(h.code, 1);
    assert.match(h.err, /absolute home-directory path/);
    assert.equal(git(d2, ["log", "-1", "--format=%s", branch]).trim(), "synthetic work");
  });

  test("a phase whose earlier gates were never approved blocks the task", async () => {
    const { dir } = makeRunnerRepo([NORMAL]);
    const head = branchWith(dir, branch, code);
    writeState(dir, {
      T002: fresh("implement", { gates: { spec: gate(head), plan: gate(head) } }),
    });
    const r = await runTask(dir, ["next"]);
    assert.equal(r.code, 1);
    assert.match(r.err, /no approval for the tests gate/);
    assert.equal(claude(r).length, 0);
    assert.match(state(dir).T002.blocked, /tests gate/);
    assert.equal((await runTask(dir, ["unblock", "T002", "tests"])).code, 0);
    assert.equal(state(dir).T002.phase, "tests");
  });

  test("owner-only files on the task branch stop the runner before any session", async () => {
    const { dir } = makeRunnerRepo([NORMAL]);
    const head = branchWith(dir, branch, {
      ...code,
      "scripts/synthetic-tweak.mjs": "// synthetic\n",
    });
    writeState(dir, { T002: fresh("implement", { gates: allGates(head) }) });
    const r = await runTask(dir, ["next"]);
    assert.equal(r.code, 1);
    assert.match(r.err, /owner-only files: scripts\/synthetic-tweak\.mjs/);
    assert.equal(claude(r).length, 0);
  });

  test("tests phase after the code: a fault proves the tests, index.ts and types.ts stay", async () => {
    const files = {
      "src/core/SPEC.md": "## Acceptance criteria\n",
      "src/core/helper.ts": "export const x = 1;\n",
    };
    const { dir } = makeRunnerRepo([MONEY]);
    const head = branchWith(dir, "task/T001-money-helper", files);
    writeState(dir, { T001: fresh("tests", { gates: { spec: gate(head) } }) });
    const fault = { name: "two", file: "src/core/helper.ts", find: "x = 1", replace: "x = 2" };
    const entry = phaseEntry(MONEY, "tests");
    const passing = {
      ...entry,
      actions: [
        ...entry.actions.slice(0, 2),
        { write: [".scratch/broken.json", JSON.stringify([fault])] },
      ],
    };
    const file = "src/core/helper.test.ts";
    const pnpm = [vitestAll(), vitestRun(file, { adds: true }), vitestRun(file, { adds: false })];
    const r = await runTask(dir, ["next"], { script: { claude: [passing], pnpm } });
    assert.equal(r.code, 0, r.err);
    assert.equal(state(dir).T001.phase, "[tests]");

    const { dir: d2 } = makeRunnerRepo([MONEY]);
    const h2 = branchWith(d2, "task/T001-money-helper", files);
    writeState(d2, { T001: fresh("tests", { gates: { spec: gate(h2) } }) });
    const stubs = {
      match: "-n T001-tests",
      stdout: jsonResult("SESSION-END: done"),
      actions: [
        { write: ["src/core/helper.test.ts", "// synthetic\n"] },
        {
          write: [
            "src/core/index.ts",
            'export function x() { throw new Error("not implemented"); }\n',
          ],
        },
        { commit: "T001: tests" },
      ],
    };
    const s = await runTask(d2, ["next"], { script: { claude: [stubs], pnpm: [] } });
    assert.equal(s.code, 1);
    assert.match(s.err, /may not change src\/core\/index\.ts/);
  });

  test("review gets the runner's checks; headless sessions get their turn limit", async () => {
    const { dir } = makeRunnerRepo([NORMAL]);
    const head = branchWith(dir, branch, code);
    writeState(dir, { T002: fresh("review", { gates: allGates(head) }) });
    const r = await runTask(dir, ["next", "--once"], {
      script: { claude: [phaseEntry(NORMAL, "review")] },
    });
    assert.equal(r.code, 0, r.err);
    const env = claude(r)[0].env;
    assert.match(env.FINANCE_EVIDENCE, /pnpm check: passed/);
    assert.match(env.FINANCE_EVIDENCE, /approved tests: unchanged since the tests gate/);
    assert.equal(env.FINANCE_MAX_TURNS, String(ROLES.runner.review_max_turns));
    assert.ok(r.calls.some((c) => c.bin === "pnpm" && c.argv.join(" ") === "check"));
    assert.equal(state(dir).T002.verdict_commits.review, git(dir, ["rev-parse", branch]).trim());
  });
});
