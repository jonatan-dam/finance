// Time limits of the runner: a session, a check, a gh command or a CI wait that hangs is stopped with
// everything it started. The limits are fractions of a minute here; the fakes really hang.

import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, test } from "node:test";
import { tempDir } from "../public-check/helpers.mjs";
import { branchWith, ghMerge, git, jsonResult, makeRunnerRepo, phaseEntry } from "./helpers.mjs";
import { pnpmDefault, runTask, state, writeState } from "./helpers.mjs";

const MONEY = { id: "T001", slug: "money-helper", type: "feature", risk: "money" };
const NORMAL = { id: "T002", slug: "config-helper", type: "feature", risk: "normal" };
const CHORE = { id: "T003", slug: "tidy-helper", type: "chore", risk: "normal" };
const branchOf = (t) => `task/${t.id}-${t.slug}`;
const claude = (r) => r.calls.filter((c) => c.bin === "claude");
const gate = (commit) => ({ approved_at: "2026-12-06T00:00:00.000Z", commit });
const gates = (c) => ({ spec: gate(c), tests: gate(c), plan: gate(c) });
/** Other time limits in the repository's roles.json, on main. */
function limits(dir, values) {
  const p = join(dir, ".claude/roles.json");
  const roles = JSON.parse(readFileSync(p, "utf8"));
  Object.assign(roles.runner.time_limits, values);
  writeFileSync(p, JSON.stringify(roles));
  git(dir, ["commit", "-qam", "Synthetic limits"]);
  git(dir, ["push", "-q", "origin", "main"]);
}
/** True once the process is gone (a zombie is gone too); waits up to 5 s. */
function gone(pid) {
  for (let i = 0; i < 100; i++) {
    let stat = "";
    try {
      stat = readFileSync(`/proc/${pid}/stat`, "utf8");
    } catch {}
    if (!stat || /\) [ZX] /.test(stat)) return true;
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 50);
  }
  return false;
}

describe("time limits", () => {
  test("a missing or zero limit is refused before anything starts", async () => {
    for (const v of [0, null, "soon"]) {
      const { dir } = makeRunnerRepo([CHORE]);
      limits(dir, { session_min: v });
      const r = await runTask(dir, ["next"]);
      assert.equal(r.code, 2);
      assert.match(r.err, /time_limits\.session_min must be a number above 0/);
      assert.equal(r.calls.length, 0);
    }
  });

  test("a session that hangs is stopped with everything it started, and restarted once", async () => {
    const { dir } = makeRunnerRepo([CHORE]);
    limits(dir, { session_min: 0.04, grace_s: 0.3 }); // 2.4 seconds
    const pidFile = join(tempDir("rn-pid-"), "pid");
    const stuck = {
      match: "-n T003-plan",
      hang: true,
      helper: pidFile,
      stream: [{ type: "system", subtype: "init" }],
      actions: [
        { write: ["docs/tasks/T003-plan.md", "half a plan\n"] },
        { append: ["docs/STATUS.md", "\nhalf a line\n"] },
      ],
    };
    const r = await runTask(dir, ["next", "--once"], {
      script: { claude: [stuck, phaseEntry(CHORE, "plan")] },
    });
    assert.equal(r.code, 0, r.err);
    assert.equal(state(dir).T003.phase, "[plan]");
    assert.ok(gone(Number(readFileSync(pidFile, "utf8"))), "the helper process is stopped too");
    const why = claude(r)[1].env.FINANCE_RESTART_WHY;
    assert.match(
      why,
      /^the session was stopped after 0\.04 minutes; its uncommitted changes are in/,
    );
    const patch = readFileSync(join(dir, /\.claude\/runs\/\S+\.patch/.exec(why)[0]), "utf8");
    assert.match(patch, /half a plan/);
    assert.match(patch, /half a line/);
    assert.doesNotMatch(git(dir, ["show", "HEAD:docs/STATUS.md"]), /half a line/);
    assert.match(
      readFileSync(join(dir, ".claude/state/stops.log"), "utf8"),
      / T003 plan timeout-1 /,
    );
    assert.equal(state(dir).T003.timeouts.plan, undefined);

    const bare = { match: "-n T003-plan", hang: true };
    const { dir: d2 } = makeRunnerRepo([CHORE]);
    limits(d2, { session_min: 0.01, grace_s: 0.3 });
    const s = await runTask(d2, ["next"], { script: { claude: [bare, bare, bare] } });
    assert.equal(s.code, 1);
    assert.equal(claude(s).length, 2, "one restart, then it stops for the owner");
    assert.match(s.err, /plan failed: the session was stopped after 0\.01 minutes/);
  });

  test("a check that hangs fails the phase and says so", async () => {
    const { dir } = makeRunnerRepo([MONEY]);
    limits(dir, { check_min: 0.03, grace_s: 0.3 });
    const head = branchWith(dir, branchOf(MONEY), { "src/core/a.ts": "a\n" });
    writeState(dir, { T001: { phase: "implement", gates: gates(head), restarts: {} } });
    const pidFile = join(tempDir("rn-pid-"), "pid");
    const entry = { ...phaseEntry(MONEY, "implement"), stdout: jsonResult("SESSION-END: done") };
    const r = await runTask(dir, ["next"], {
      script: { claude: [entry], pnpm: [{ match: "^check$", hang: true, helper: pidFile }] },
    });
    assert.equal(r.code, 1);
    assert.match(r.err, /implement failed: pnpm check was stopped after 0\.03 minutes/);
    assert.ok(gone(Number(readFileSync(pidFile, "utf8"))));
  });

  test("the proof of new tests has the same limit", async () => {
    const { dir } = makeRunnerRepo([MONEY]);
    limits(dir, { check_min: 0.03, grace_s: 0.3 });
    const head = branchWith(dir, branchOf(MONEY), { "src/core/a.md": "a\n" });
    writeState(dir, { T001: { phase: "tests", gates: { spec: gate(head) }, restarts: {} } });
    const entry = { ...phaseEntry(MONEY, "tests"), stdout: jsonResult("SESSION-END: done") };
    const pnpm = [pnpmDefault()[0], { match: "exec tsc", hang: true }];
    const r = await runTask(dir, ["next"], { script: { claude: [entry], pnpm } });
    assert.equal(r.code, 1);
    assert.match(r.err, /tests failed: tsc was stopped at its time limit/);
  });

  const ready = (dir, head) =>
    writeState(dir, {
      T002: {
        phase: "[merge]",
        gates: { ...gates(head), merge: gate(head) },
        restarts: {},
        verdicts: { review: "VERDICT: PASS" },
        verdict_commits: { review: head },
        status_commit: head,
      },
    });

  test("the wait for CI ends at ci_min, also when gh itself hangs", async () => {
    const { dir } = makeRunnerRepo([NORMAL]);
    limits(dir, { ci_min: 1 }); // on the injected clock
    ready(dir, branchWith(dir, branchOf(NORMAL), { "src/core/a.ts": "a\n" }));
    const pending = [
      { match: "^pr view", stdout: "7\n" },
      { match: "^pr edit" },
      { match: "^pr checks .*--watch$", exit: 1, repeat: true },
      { match: "^pr checks", stdout: "check\tpending\t0\n", exit: 8, repeat: true },
    ];
    const r = await runTask(dir, ["next"], { script: { gh: pending } });
    assert.equal(r.code, 1);
    assert.match(r.err, /PR checks did not finish within 1 minutes; not merging/);
    assert.equal(
      r.sleeps.reduce((a, b) => a + b, 0),
      60_000,
    );
    assert.equal(state(dir).T002.blocked, undefined, "the next run waits again");

    const { dir: d2 } = makeRunnerRepo([NORMAL]);
    limits(d2, { ci_min: 0.01, grace_s: 0.3 });
    ready(d2, branchWith(d2, branchOf(NORMAL), { "src/core/a.ts": "a\n" }));
    const stuck = [...pending.slice(0, 2), { match: "--watch$", hang: true }, pending[3]];
    const s = await runTask(d2, ["next"], { script: { gh: stuck } });
    assert.equal(s.code, 1);
    assert.match(s.err, /PR checks did not finish within 0\.01 minutes/);
  });

  test("a gh command that hangs is stopped", async () => {
    const { dir } = makeRunnerRepo([NORMAL]);
    limits(dir, { command_min: 0.05, grace_s: 0.3 });
    ready(dir, branchWith(dir, branchOf(NORMAL), { "src/core/a.ts": "a\n" }));
    const script = { gh: [ghMerge()[0], { match: "^pr create", hang: true }] };
    const r = await runTask(dir, ["next"], { script });
    assert.equal(r.code, 1);
    assert.match(r.err, /gh pr create failed: .*was stopped after 0\.05 minutes/);
  });
});
