// Repairs before unattended runs: the reason of a rejection reaches the next session, merged main is
// not tampering, plan usage from headless sessions, a task cannot widen its own scope,
// a PR merged outside the runner, and gate commits that git would otherwise delete.

import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, test } from "node:test";
import * as task from "../../scripts/task.mjs";
import { tempDir } from "../public-check/helpers.mjs";
import { approvals, branchWith, DONE, git, jsonResult } from "./helpers.mjs";
import { makeRunnerRepo, phaseEntry, runTask, state, T0 } from "./helpers.mjs";
import { taskText, verdictStream, writeState } from "./helpers.mjs";

const MONEY = { id: "T001", slug: "money-helper", type: "feature", risk: "money" };
const NORMAL = { id: "T002", slug: "config-helper", type: "feature", risk: "normal" };
const CHORE = { id: "T003", slug: "tidy-helper", type: "chore", risk: "normal" };
const branchOf = (t) => `task/${t.id}-${t.slug}`;
const fileOf = (t) => `docs/tasks/${t.id}-${t.slug}.md`;
const claude = (r) => r.calls.filter((c) => c.bin === "claude");
const gh = (r) => r.calls.filter((c) => c.bin === "gh").map((c) => c.argv[1]);
const gate = (commit) => ({ approved_at: "2026-12-06T00:00:00.000Z", commit });
const gates = (c) => ({ spec: gate(c), tests: gate(c), plan: gate(c) });
const readState = (dir, name) => JSON.parse(readFileSync(join(dir, ".claude/state", name), "utf8"));
/** Commit files (null deletes) on the branch that is checked out. */
function commit(dir, files, message = "synthetic change") {
  for (const [rel, text] of Object.entries(files)) {
    if (text === null) git(dir, ["rm", "-q", rel]);
    else writeFileSync(join(dir, rel), text);
  }
  git(dir, ["add", "-A"]);
  git(dir, ["commit", "-q", "-m", message]);
  return git(dir, ["rev-parse", "HEAD"]).trim();
}
const pushMain = (dir) => git(dir, ["push", "-q", "origin", "main"]);
describe("the reason of a rejection reaches the next session", () => {
  test("from the gate prompt, from pnpm task reject, and without a reason", async () => {
    const { dir } = makeRunnerRepo([MONEY]);
    const again = (text) => ({
      ...phaseEntry(MONEY, "spec"),
      actions: [
        { write: ["src/core/SPEC.md", `## Acceptance criteria\n\n- [ ] ${text}\n`] },
        { commit: "T001: spec again" },
      ],
    });
    const r = await runTask(dir, ["next"], {
      script: { claude: [phaseEntry(MONEY, "spec"), again("b")] },
      answers: ["n", "criterion 2 is not\ttestable"],
    });
    assert.equal(r.code, 0, r.err);
    const why = (x) => claude(x).map((c) => c.env.FINANCE_RESTART_WHY);
    assert.deepEqual(why(r), [
      undefined,
      "the spec gate was rejected: criterion 2 is not testable",
    ]);
    assert.equal(state(dir).T001.why?.spec, undefined, "told once, until the phase is done");

    await runTask(dir, ["reject", "T001", "spec", "name", "the", "rounding"]);
    const s = await runTask(dir, ["next", "--once"], { script: { claude: [again("c")] } });
    assert.deepEqual(why(s), ["the spec gate was rejected: name the rounding"]);
    await runTask(dir, ["reject", "T001", "spec"]);
    assert.equal(state(dir).T001.why.spec, "the spec gate was rejected: no reason given");
  });

  test("a rejected merge tells the implementer", async () => {
    const { dir } = makeRunnerRepo([MONEY]);
    const head = branchWith(dir, branchOf(MONEY), { "src/core/helper.ts": "x\n" });
    writeState(dir, { T001: { phase: "[merge]", gates: gates(head), restarts: {} } });
    await runTask(dir, ["reject", "T001", "merge", "rounds twice"]);
    const st = state(dir).T001;
    assert.equal(st.phase, "implement");
    assert.equal(st.why.implement, "the merge gate was rejected: rounds twice");
  });
});

describe("approved tests stay frozen, and merging main is not tampering", () => {
  const OWN = "src/core/helper.test.ts";
  const SHARED = "src/core/shared.test.ts";
  /** At implement: OWN is new and SHARED extended on the branch; both approved at the gate. */
  function repo() {
    const { dir } = makeRunnerRepo([MONEY]);
    commit(dir, { [SHARED]: "// a\n// b\n// c\n// d\n// e\n" });
    pushMain(dir);
    const files = { [OWN]: "// approved\n", [SHARED]: "// a (more)\n// b\n// c\n// d\n// e\n" };
    const head = branchWith(dir, branchOf(MONEY), files);
    writeState(dir, { T001: { phase: "implement", gates: gates(head), restarts: {} } });
    return dir;
  }
  /** Another task lands on main (a new test, one line of SHARED), and main goes into the branch. */
  function mergeMain(dir) {
    git(dir, ["checkout", "-q", "main"]);
    commit(dir, {
      "src/core/other.test.ts": "// another task\n",
      [SHARED]: "// a\n// b\n// c\n// d\n// e (main)\n",
    });
    pushMain(dir);
    git(dir, ["checkout", "-q", branchOf(MONEY)]);
    git(dir, ["merge", "-q", "--no-edit", "main"]);
  }
  const once = (dir) =>
    runTask(dir, ["next", "--once"], { script: { claude: [phaseEntry(MONEY, "implement")] } });

  test("a clean merge of main passes, and the reviewer reads: unchanged", async () => {
    const dir = repo();
    mergeMain(dir);
    const r = await once(dir);
    assert.equal(r.code, 0, r.err);
    assert.equal(state(dir).T001.phase, "review");
    const v = await runTask(dir, ["next", "--once"], {
      script: { claude: [phaseEntry(MONEY, "review")] },
    });
    assert.equal(v.code, 0, v.err);
    assert.match(claude(v)[0].env.FINANCE_EVIDENCE, /approved tests: unchanged since the tests/);
  });

  const TAMPER = {
    weakened: (dir) => commit(dir, { [OWN]: "// weaker\n" }),
    deleted: (dir) => commit(dir, { [OWN]: null }),
    "moved out of the frozen paths": (dir) => {
      git(dir, ["mv", OWN, "src/core/old-helper.ts"]);
      git(dir, ["commit", "-q", "-m", "synthetic move"]);
    },
    "set back to main's version": (dir) =>
      commit(dir, { [SHARED]: git(dir, ["show", `main:${SHARED}`]) }),
    "weakened, with the local main moved onto it": (dir) => {
      commit(dir, { [OWN]: "// weaker\n" });
      git(dir, ["branch", "-f", "main", "HEAD"]);
    },
  };
  for (const [name, change] of Object.entries(TAMPER))
    for (const merged of [false, true])
      test(`a test ${name} aborts${merged ? ", also after merging main" : ""}`, async () => {
        const dir = repo();
        git(dir, ["checkout", "-q", branchOf(MONEY)]);
        if (merged) mergeMain(dir);
        change(dir);
        const r = await once(dir);
        assert.equal(r.code, 1);
        const file = name.includes("main's") ? SHARED : OWN;
        assert.match(state(dir).T001.blocked, /approved test files changed after the gate/);
        assert.ok(state(dir).T001.blocked.includes(file), state(dir).T001.blocked);
        assert.ok(!state(dir).T001.blocked.includes("other.test.ts"));
      });

  test("moving an owner-only file away is seen as a change of that file", async () => {
    const { dir } = makeRunnerRepo([MONEY]);
    mkdirSync(join(dir, "scripts"));
    commit(dir, { "scripts/tool.mjs": "// synthetic tool\n// with some lines\n" });
    const head = branchWith(dir, branchOf(MONEY), { "src/core/a.ts": "a\n" });
    git(dir, ["checkout", "-q", branchOf(MONEY)]);
    git(dir, ["mv", "scripts/tool.mjs", "src/core/tool.mjs"]);
    git(dir, ["commit", "-q", "-m", "synthetic move"]);
    writeState(dir, { T001: { phase: "implement", gates: gates(head), restarts: {} } });
    const r = await runTask(dir, ["next"]);
    assert.match(r.err, /owner-only files: scripts\/tool\.mjs/);
  });
});

describe("plan usage from headless sessions", () => {
  const event = (five, seven, resets = [T0 / 1000 + 600, T0 / 1000 + 9000]) => ({
    type: "rate_limit_event",
    rate_limit_info: {
      status: "allowed",
      unifiedWindows: {
        five_hour: { utilization: five, resetsAt: resets[0] },
        seven_day: { utilization: seven, resetsAt: resets[1] },
      },
    },
  });
  const lines = (...m) => m.map((x) => JSON.stringify(x)).join("\n");

  test("streamUsage: the last event; anything unexpected is no reading", () => {
    const got = task.streamUsage(lines(event(0.1, 0.4), event(0.123, 0.44), { type: "result" }));
    assert.deepEqual(got, {
      five_hour: { used_percentage: 12.3, resets_at: T0 / 1000 + 600 },
      seven_day: { used_percentage: 44, resets_at: T0 / 1000 + 9000 },
    });
    for (const bad of [
      "",
      "not json",
      "null",
      lines({ type: "result" }),
      lines({ type: "rate_limit_event" }),
      lines({ type: "rate_limit_event", rate_limit_info: { unifiedWindows: { five_hour: 3 } } }),
      lines(event("0.9", null, ["x", null])),
    ])
      assert.equal(task.streamUsage(bad), null, bad);
  });

  test("newestUsage: the later reset wins, in the same window the higher number", () => {
    const w = (used_percentage, resets_at) => ({ used_percentage, resets_at });
    const two = (a, b) => task.newestUsage({ five_hour: a }, { five_hour: b }).five_hour;
    assert.deepEqual(two(w(90, 100), w(5, 200)), w(5, 200));
    assert.deepEqual(two(w(40, 200), w(60, 200)), w(60, 200));
    assert.deepEqual(two(null, w(60, 200)), w(60, 200));
    assert.deepEqual(two(w(60, 200), { used_percentage: null, resets_at: 300 }), w(60, 200));
    assert.deepEqual(task.newestUsage(null, null), { five_hour: null, seven_day: null });
  });

  test("a session's reading makes the runner wait, although the status line shows an old one", async () => {
    const { dir } = makeRunnerRepo([CHORE]);
    writeState(dir, {});
    const old = {
      five_hour: { used_percentage: 3, resets_at: T0 / 1000 + 600 },
      seven_day: { used_percentage: 20, resets_at: T0 / 1000 + 9000 },
    };
    writeFileSync(join(dir, ".claude/state/usage.json"), JSON.stringify(old));
    const plan = phaseEntry(CHORE, "plan");
    const stream = [event(0.2, 0.91), jsonResult()];
    const r = await runTask(dir, ["next", "--once"], {
      script: { claude: [{ ...plan, stdout: undefined, stream }] },
    });
    assert.equal(r.code, 0, r.err);
    assert.deepEqual(r.sleeps, []);
    assert.equal(readState(dir, "usage-headless.json").seven_day.used_percentage, 91);
    assert.equal((await runTask(dir, ["approve", "T003", "plan"])).code, 0);
    const w = await runTask(dir, ["next", "--no-wait"]);
    assert.equal(w.code, 3);
    assert.match(w.err, /seven_day is at 91%/);
    assert.equal(claude(w).length, 0);
  });

  test("text that is not JSON still tells a usage limit", () => {
    const p = task.parseStream("You've hit your session limit \u00b7 resets_at 1798134000\n");
    assert.equal(p.isError, true);
    assert.equal(task.limitReset(p.text, T0, 0).until, 1798134000_000);
  });
});

describe("a task cannot change its own scope", () => {
  const widened = taskText(CHORE).replace("paths: []", "paths:\n  - vitest.config.ts");
  const plan = (text) => ({
    ...phaseEntry(CHORE, "plan"),
    actions: [
      { write: ["docs/tasks/T003-plan.md", "## Steps\n1. a\n\n## Open questions\nnone\n"] },
      { write: [fileOf(CHORE), text] },
      { commit: "T003: plan" },
    ],
  });

  test("wider paths, a lower risk, another type or new dependencies block the task", async () => {
    const cases = [
      [CHORE, widened, "paths: [] -> [vitest.config.ts]"],
      [CHORE, taskText({ ...CHORE, type: "spec-only" }), "type: chore -> spec-only"],
      [CHORE, taskText({ ...CHORE, allowDeps: true }), "allow_deps: false -> true"],
      [{ ...CHORE, risk: "security" }, taskText(CHORE), "risk: security -> normal"],
    ];
    for (const [t, text, change] of cases) {
      const { dir } = makeRunnerRepo([t]);
      const r = await runTask(dir, ["next"], { script: { claude: [plan(text)] } });
      assert.equal(r.code, 1);
      const st = state(dir).T003;
      assert.equal(st.blocked, `the task file changes its own settings: ${change}`);
      assert.equal(st.phase, "plan", "the phase is not accepted");
      assert.deepEqual(st.scope.paths, []);
      assert.equal(st.scope.risk, t.risk);
      assert.equal(st.scope.type, "chore");
      assert.equal(st.scope.allow_deps, false);
      assert.equal(claude(r).length, 1);
    }
  });

  test("other edits of the task file are fine", async () => {
    const { dir } = makeRunnerRepo([CHORE]);
    const text = taskText(CHORE).replace("Not started.", "Plan written.\npaths: [x]\n");
    const r = await runTask(dir, ["next", "--once"], { script: { claude: [plan(text)] } });
    assert.equal(r.code, 0, r.err);
    assert.equal(state(dir).T003.phase, "[plan]");
  });

  test("unblock accepts the new settings and says which; changing the file back also works", async () => {
    const { dir } = makeRunnerRepo([CHORE]);
    await runTask(dir, ["next"], { script: { claude: [plan(widened)] } });
    git(dir, ["checkout", "-q", "main"]); // the file on the task's branch counts
    const u = await runTask(dir, ["unblock", "T003"]);
    assert.match(
      u.out,
      /accepted the task file's new settings: paths: \[\] -> \[vitest\.config\.ts\]/,
    );
    assert.deepEqual(state(dir).T003.scope.paths, ["vitest.config.ts"]);
    const r = await runTask(dir, ["next", "--once"], {
      script: { claude: [{ match: "-n T003-plan", stdout: jsonResult() }] },
    });
    assert.equal(r.code, 0, r.err);

    const { dir: d2 } = makeRunnerRepo([CHORE]);
    await runTask(d2, ["next"], { script: { claude: [plan(widened)] } });
    commit(d2, { [fileOf(CHORE)]: taskText(CHORE) });
    const v = await runTask(d2, ["unblock", "T003"]);
    assert.doesNotMatch(v.out, /accepted/);
    assert.deepEqual(state(d2).T003.scope.paths, []);
  });

  test("the scope is taken from main when the task starts, not from a branch", async () => {
    const { dir } = makeRunnerRepo([CHORE]);
    branchWith(dir, branchOf(CHORE), { [fileOf(CHORE)]: widened });
    const r = await runTask(dir, ["next"], {});
    assert.equal(r.code, 1);
    assert.match(r.err, /paths: \[\] -> \[vitest\.config\.ts\]/);
    assert.equal(claude(r).length, 0);
  });

  test("the runner keeps using the stored type and risk", async () => {
    const { dir } = makeRunnerRepo([MONEY]);
    const head = branchWith(dir, branchOf(MONEY), {
      "src/core/a.ts": "a\n",
      [fileOf(MONEY)]: taskText({ ...MONEY, risk: "normal" }),
    });
    const scope = task.taskScope(taskText(MONEY));
    writeState(dir, { T001: { phase: "review", gates: gates(head), restarts: {}, scope } });
    git(dir, ["checkout", "-q", branchOf(MONEY)]);
    const s = await runTask(dir, ["status"]);
    assert.match(s.out, /T001 +feature +money +review/);
    const r = await runTask(dir, ["next"], {
      script: { claude: [{ match: "review", stream: verdictStream("VERDICT: PASS\n- none") }] },
    });
    assert.match(r.err, /risk: money -> normal/);
    assert.equal(claude(r).length, 0);
  });
});

describe("a PR that was merged outside the runner", () => {
  const merged = (oid) => [{ match: "^pr view", stdout: `merged 7 ${oid}\n` }];
  /** A task at the merge gate whose branch was squash-merged on GitHub; returns the PR's head. */
  function repo() {
    const { dir, origin } = makeRunnerRepo([NORMAL]);
    const head = branchWith(dir, branchOf(NORMAL), { "src/core/a.ts": "a\n" });
    const st = {
      phase: "[merge]",
      gates: { ...gates(head), merge: gate(head) },
      restarts: {},
      verdicts: { review: "VERDICT: PASS" },
      verdict_commits: { review: head },
      status_commit: head,
    };
    writeState(dir, { T002: st });
    const other = tempDir("rn-github-"); // the merge happens elsewhere: local main is behind
    git(other, ["clone", "-q", origin, "."]);
    git(other, ["config", "user.name", "Test Owner"]);
    git(other, ["config", "user.email", git(dir, ["config", "user.email"]).trim()]);
    commit(other, { "src/core/a.ts": "a\n" }, "T002: squash merge");
    git(other, ["push", "-q", "origin", "main"]);
    return { dir, origin, head, st };
  }
  const originMain = (dir) => git(dir, ["rev-parse", "origin/main"]).trim();

  test("is recorded; nothing is pushed and no second PR is opened", async () => {
    const { dir, origin, head } = repo();
    const r = await runTask(dir, ["next"], { script: { gh: merged(head) } });
    assert.equal(r.code, 0, r.err);
    assert.match(r.out, /T002: PR 7 was already merged; recorded/);
    assert.equal(state(dir).T002.phase, "merged");
    assert.deepEqual(gh(r), ["view"]);
    assert.equal(git(origin, ["branch", "--list", "task/*"]).trim(), "");
    assert.equal(git(dir, ["branch", "--show-current"]).trim(), "main");
    assert.equal(git(dir, ["rev-parse", "main"]).trim(), originMain(dir));
    assert.equal(git(dir, ["show", "main:src/core/a.ts"]), "a\n");
  });

  test("later hand-off notes are named; later code stops the run", async () => {
    for (const [file, code] of [
      ["docs/STATUS.md", 0],
      ["src/core/a.ts", 1],
    ]) {
      const { dir, head, st } = repo();
      git(dir, ["checkout", "-q", branchOf(NORMAL)]);
      const now = commit(dir, { [file]: "later\n" });
      const marks = { status_commit: now, verdict_commits: { review: now } };
      writeState(dir, { T002: { ...st, ...marks, gates: { ...gates(head), merge: gate(now) } } });
      const r = await runTask(dir, ["next"], { script: { gh: merged(head) } });
      assert.equal(r.code, code, r.err);
      if (code) assert.match(r.err, /already merged, but .* not in it: src\/core\/a\.ts/);
      else assert.match(r.out, /recorded \(not in it: docs\/STATUS\.md\)/);
      assert.deepEqual(gh(r), ["view"]);
      assert.equal(state(dir).T002.phase, code ? "[merge]" : "merged");
    }
  });

  test("a last commit made on GitHub is fetched from the PR", async () => {
    const { dir, origin, head } = repo();
    git(dir, ["push", "-q", "origin", `${head}:refs/pull/7/base-of-test`]);
    const other = tempDir("rn-github-");
    git(other, ["clone", "-q", origin, "."]);
    git(other, ["fetch", "-q", "origin", "refs/pull/7/base-of-test"]);
    git(other, ["checkout", "-q", "FETCH_HEAD"]);
    git(other, ["config", "user.name", "Test Owner"]);
    git(other, ["config", "user.email", git(dir, ["config", "user.email"]).trim()]);
    git(other, ["merge", "-q", "--no-edit", "origin/main"]);
    const oid = git(other, ["rev-parse", "HEAD"]).trim();
    const lost = await runTask(dir, ["next"], { script: { gh: merged(oid) } });
    assert.match(lost.err, /its last commit could not be fetched/);
    git(other, ["push", "-q", "origin", "HEAD:refs/pull/7/head"]);
    const r = await runTask(dir, ["next"], { script: { gh: merged(oid) } });
    assert.equal(r.code, 0, r.err);
    assert.equal(state(dir).T002.phase, "merged");
  });
});

describe("gate commits are kept", () => {
  const refs = (dir) =>
    git(dir, ["for-each-ref", "--format=%(refname) %(objectname)", "refs/gates/"])
      .trim()
      .split("\n")
      .filter(Boolean);

  test("an approval or rejection keeps its commit, only locally", async () => {
    const { dir, origin } = makeRunnerRepo([MONEY]);
    await runTask(dir, ["next"], { script: { claude: [phaseEntry(MONEY, "spec")] } });
    const head = git(dir, ["rev-parse", branchOf(MONEY)]).trim();
    await runTask(dir, ["reject", "T001", "spec", "synthetic"]);
    assert.deepEqual(refs(dir), [`refs/gates/T001/spec/${head} ${head}`]);
    git(dir, ["push", "-q", "-u", "origin", branchOf(MONEY)]);
    assert.doesNotMatch(git(origin, ["for-each-ref"]), /refs\/gates/);
  });

  test("keep-gates and next add the ones from approvals.log that are on no branch", async () => {
    const { dir } = makeRunnerRepo([MONEY, CHORE]);
    const old = branchWith(dir, "synthetic-old", { "src/core/a.ts": "a\n" });
    git(dir, ["branch", "-D", "-q", "synthetic-old"]);
    const missing = "0123456789".repeat(4);
    writeState(dir, {});
    const log = [
      `2026-12-06T00:00:00.000Z T001 tests approved ${old}`,
      `2026-12-06T00:00:00.000Z T001 tests rejected ${old} again; $(touch x) refs/heads/y`,
      `2026-12-06T00:00:00.000Z T001 plan approved ${missing} automatic: none`,
      `2026-12-06T00:00:00.000Z ../../heads/z plan approved ${old}`,
    ];
    writeFileSync(join(dir, ".claude/state/approvals.log"), `${log.join("\n")}\n`);
    const r = await runTask(dir, ["keep-gates"]);
    assert.equal(r.code, 0, r.err);
    assert.equal(r.out, "gate commits: 1 newly kept, 1 no longer exist");
    assert.deepEqual(refs(dir), [`refs/gates/T001/tests/${old} ${old}`]);
    git(dir, ["reflog", "expire", "--expire=now", "--all"]);
    git(dir, ["gc", "-q", "--prune=now"]);
    assert.equal(git(dir, ["cat-file", "-t", old]).trim(), "commit");

    git(dir, ["update-ref", "-d", `refs/gates/T001/tests/${old}`]);
    const plan = { ...phaseEntry(CHORE, "plan"), stdout: jsonResult(DONE) };
    await runTask(dir, ["next", "--once", "--id", "T003"], { script: { claude: [plan] } });
    assert.equal(refs(dir).length, 1);
    assert.equal(approvals(dir).length, log.length);
    assert.ok(!existsSync(join(dir, "x")));
  });
});
