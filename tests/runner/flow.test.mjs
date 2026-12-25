// Runner flows with fake claude, gh and pnpm in temporary repositories: every transition and
// gate for the four task shapes, the interactive spec session, gate answers, approve/reject,
// status and a dry run that mutates nothing.

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, test } from "node:test";
import {
  approvals,
  branchWith,
  ghMerge,
  git,
  makeRunnerRepo,
  phaseEntry,
  pnpmDefault,
  vitestAll,
  vitestRun,
} from "./helpers.mjs";
import { REPO, runnerEnv, runTask, state, writeState } from "./helpers.mjs";
import { tempDir } from "../public-check/helpers.mjs";

const FAULT = { name: "two", file: "src/core/helper.ts", find: "x = 1", replace: "x = 2" };
const SHAPES = {
  "feature/money": {
    t: { id: "T001", slug: "money-helper", type: "feature", risk: "money", effort: "high" },
    phases: ["spec", "tests", "plan", "implement", "review", "security", "status"],
    gates: ["spec", "tests", "plan", "merge"],
  },
  "feature/normal": {
    t: { id: "T002", slug: "config-helper", type: "feature", risk: "normal", module: "config" },
    phases: ["spec", "tests", "plan", "implement", "review", "status"],
    gates: ["spec", "tests", "plan", "merge"],
  },
  chore: {
    t: { id: "T003", slug: "tidy-helper", type: "chore", risk: "normal" },
    phases: ["plan", "implement", "review", "status"],
    gates: ["plan", "merge"],
  },
  "tests-only": {
    t: { id: "T006", slug: "prove-helper", type: "tests-only", risk: "security" },
    phases: ["tests", "review", "security", "status"],
    gates: ["tests", "merge"],
    files: { ".scratch/broken.json": JSON.stringify([FAULT]), "src/core/helper.ts": "x = 1;\n" },
    pnpm: [
      vitestAll(),
      vitestRun("src/core/helper.test.ts", { adds: true }),
      vitestRun("src/core/helper.test.ts", { adds: false }),
    ],
  },
  "spec-only": {
    t: { id: "T004", slug: "dedup-rules", type: "spec-only", risk: "normal", module: "ingest" },
    phases: ["spec", "status"],
    gates: ["spec", "merge"],
  },
};

const claudeCalls = (calls) => calls.filter((c) => c.bin === "claude");
const ghCalls = (calls) =>
  calls.filter((c) => c.bin === "gh").map((c) => c.argv.slice(0, 2).join(" "));

describe("full flows: every phase and gate, for each task shape", () => {
  for (const [name, { t, phases, gates, files, pnpm }] of Object.entries(SHAPES)) {
    test(name, async () => {
      const { dir, origin } = makeRunnerRepo([t]);
      if (files) {
        // the code is on main already; the faults come from the test-writer
        writeFileSync(join(dir, "src/core/helper.ts"), files["src/core/helper.ts"]);
        git(dir, ["add", "-A"]);
        git(dir, ["commit", "-q", "-m", "Synthetic existing code"]);
        git(dir, ["push", "-q", "origin", "main"]);
      }
      const claude = phases.map((p) => phaseEntry(t, p));
      if (files)
        claude[0].actions = [
          ...claude[0].actions.slice(0, 2),
          { write: [".scratch/broken.json", files[".scratch/broken.json"]] },
        ];
      const script = {
        claude,
        gh: ghMerge(),
        pnpm: pnpm ?? pnpmDefault(`src/${t.module ?? "core"}/helper.test.ts`),
      };
      const r = await runTask(dir, ["next"], { script, answers: [...gates.map(() => "y"), "y"] });
      assert.equal(r.code, 0, r.err);
      assert.equal(state(dir)[t.id].phase, "merged");

      const cc = claudeCalls(r.calls);
      assert.deepEqual(
        cc.map((c) => c.env.FINANCE_PHASE),
        phases,
      );
      for (const c of cc) assert.equal(c.env.FINANCE_TASK, t.id);
      const role = (p) => cc.find((c) => c.env.FINANCE_PHASE === p)?.env.FINANCE_ROLE;
      if (phases.includes("spec")) {
        const spec = cc.find((c) => c.env.FINANCE_PHASE === "spec").argv;
        assert.ok(spec.includes("--rc") && !spec.includes("-p"), "spec is interactive");
        assert.equal(role("spec"), "spec-writer");
      }
      if (phases.includes("implement")) {
        const impl = cc.find((c) => c.env.FINANCE_PHASE === "implement").argv;
        assert.equal(impl[1], t.type === "chore" ? "mechanic" : "implementer");
        assert.equal(role("review"), "");
      }
      assert.equal(role("status"), "mechanic");
      assert.deepEqual(r.asked, [
        ...gates.map((g) => `Approve ${g} for ${t.id}? [y/N/d(iff)/q] `),
        `Merge ${t.id} (squash) now? [y/N] `,
      ]);
      assert.deepEqual(
        approvals(dir).map((l) => l.split(" ").slice(1, 4).join(" ")),
        gates.map((g) => `${t.id} ${g} approved`),
      );
      assert.deepEqual(ghCalls(r.calls), ["pr view", "pr create", "pr checks", "pr merge"]);
      const branch = `task/${t.id}-${t.slug}`;
      assert.match(git(origin, ["branch", "--list", branch]), new RegExp(branch));
      assert.equal(git(dir, ["branch", "--show-current"]).trim(), "main");
      const create = r.calls.find((c) => c.bin === "gh" && c.argv[1] === "create").argv;
      assert.equal(
        create[create.indexOf("--title") + 1],
        `${t.id}: Synthetic ${t.slug.replace(/-/g, " ")}`,
      );
      const ultra = r.out.includes("claude ultrareview 7");
      assert.equal(ultra, false, "core/config/ingest are not on the ultrareview list");
      assert.ok(!existsSync(join(dir, ".scratch")), "the throwaway code is gone");
      if (t.risk === "money") assert.ok(existsSync(join(dir, ".claude/runs")));
    });
  }

  test("ultrareview command printed for listed modules, from the PR number", async () => {
    const t = { id: "T005", slug: "tax-helper", type: "spec-only", risk: "normal", module: "tax" };
    const { dir } = makeRunnerRepo([t]);
    const script = { claude: ["spec", "status"].map((p) => phaseEntry(t, p)), gh: ghMerge() };
    const r = await runTask(dir, ["next"], { script, answers: ["y", "y", "y"] });
    assert.equal(r.code, 0, r.err);
    assert.match(r.out, /claude ultrareview 7/);
  });

  test("--once runs a single phase", async () => {
    const t = SHAPES.chore.t;
    const { dir } = makeRunnerRepo([t]);
    const r = await runTask(dir, ["next", "--once"], {
      script: { claude: [phaseEntry(t, "plan")] },
    });
    assert.equal(r.code, 0, r.err);
    assert.equal(claudeCalls(r.calls).length, 1);
    assert.equal(state(dir)[t.id].phase, "[plan]");
    assert.equal(r.asked.length, 0);
  });
});

describe("gates", () => {
  const t = SHAPES["feature/money"].t;
  const spec2 = {
    ...phaseEntry(t, "spec"),
    actions: [
      { write: ["src/core/SPEC.md", "# Spec\n\n## Acceptance criteria\n\n- [ ] y\n"] },
      { commit: "T001: spec again" },
    ],
  };

  test("reject sends the phase back, records the reason; end of input waits at the gate", async () => {
    const { dir } = makeRunnerRepo([t]);
    const script = { claude: [phaseEntry(t, "spec"), spec2] };
    const r = await runTask(dir, ["next"], {
      script,
      answers: ["n", "needs more synthetic examples"],
    });
    assert.equal(r.code, 0, r.err);
    assert.equal(claudeCalls(r.calls).length, 2);
    const log = approvals(dir);
    assert.equal(log.length, 1);
    assert.match(log[0], /^\S+ T001 spec rejected [0-9a-f]{40} needs more synthetic examples$/);
    assert.equal(state(dir).T001.phase, "[spec]");
    assert.match(r.out, /waiting at the spec gate/);
  });

  test("d shows the full diff and asks again; q leaves the gate open", async () => {
    const { dir } = makeRunnerRepo([t]);
    const r = await runTask(dir, ["next"], {
      script: { claude: [phaseEntry(t, "spec")] },
      answers: ["d", "q"],
    });
    assert.equal(r.code, 0, r.err);
    assert.match(r.out, /diff --git a\/src\/core\/SPEC.md/);
    assert.match(r.out, /Commits:\n[0-9a-f]+ T001: spec/);
    assert.equal(r.asked.length, 2);
    assert.equal(state(dir).T001.phase, "[spec]");
    assert.deepEqual(approvals(dir), []);
  });

  test("approve and reject subcommands; wrong gate is a usage error", async () => {
    const { dir } = makeRunnerRepo([t]);
    await runTask(dir, ["next"], { script: { claude: [phaseEntry(t, "spec")] } });
    assert.equal((await runTask(dir, ["approve", "T001", "plan"])).code, 2);
    assert.equal((await runTask(dir, ["approve", "T001", "nope"])).code, 2);
    const a = await runTask(dir, ["approve", "T001", "spec"]);
    assert.equal(a.code, 0, a.err);
    assert.equal(state(dir).T001.phase, "tests");
    const head = git(dir, ["rev-parse", "task/T001-money-helper"]).trim();
    assert.equal(state(dir).T001.gates.spec.commit, head);
    const j = await runTask(dir, ["reject", "T001", "tests", "synthetic", "reason"]);
    assert.equal(j.code, 0, j.err);
    assert.match(approvals(dir)[1], / T001 tests rejected [0-9a-f]{40} synthetic reason$/);
    assert.equal(state(dir).T001.phase, "tests");
  });

  test("a gate approved meanwhile (same commit) is passed without asking", async () => {
    const { dir } = makeRunnerRepo([t]);
    const head = branchWith(dir, "task/T001-money-helper", {
      "src/core/SPEC.md": "## Acceptance criteria\n",
    });
    writeState(dir, {
      T001: { phase: "[spec]", gates: { spec: { approved_at: "x", commit: head } }, restarts: {} },
    });
    const r = await runTask(dir, ["next", "--once"]);
    assert.equal(r.code, 0, r.err);
    assert.equal(r.asked.length, 0);
    assert.equal(state(dir).T001.phase, "tests");
  });

  test("merge rejected: nothing pushed, back to implement", async () => {
    const tn = SHAPES["feature/normal"].t;
    const { dir, origin } = makeRunnerRepo([tn]);
    const head = branchWith(dir, "task/T002-config-helper", {
      "src/config/helper.ts": "export const y = 2;\n",
    });
    const g = { approved_at: "x", commit: head };
    writeState(dir, {
      T002: {
        phase: "[merge]",
        gates: { spec: g, tests: g, plan: g },
        restarts: {},
        verdicts: { review: "VERDICT: PASS" },
        verdict_commits: { review: head },
      },
    });
    const script = { claude: [phaseEntry(tn, "status")] };
    const r = await runTask(dir, ["next"], { script, answers: ["n", ""] });
    assert.equal(r.code, 0, r.err);
    assert.equal(state(dir).T002.phase, "implement");
    assert.equal(git(origin, ["branch", "--list", "task/*"]).trim(), "");
    assert.equal(r.calls.filter((c) => c.bin === "gh").length, 0);
  });
});

describe("status and dry run", () => {
  test("status lists every task with type, risk, phase, gates and last run", async () => {
    const ts = Object.values(SHAPES).map((s) => s.t);
    const { dir } = makeRunnerRepo(ts);
    await runTask(dir, ["next", "--once"], { script: { claude: [phaseEntry(ts[0], "spec")] } });
    const r = await runTask(dir, ["status"]);
    assert.equal(r.code, 0, r.err);
    const lines = r.out.split("\n");
    assert.match(lines[0], /^id\s+type\s+risk\s+phase\s+gates\s+last run$/);
    assert.match(
      lines[1],
      /^T001\s+feature\s+money\s+\[spec\]\s+spec:- tests:- plan:- merge:-\s+spec ok 2026-12-06T/,
    );
    assert.match(lines[2], /^T002\s+feature\s+normal\s+spec\s+spec:- tests:- plan:- merge:-\s+-$/);
    assert.match(lines[3], /^T003\s+chore\s+normal\s+plan\s+plan:- merge:-\s+-$/);
    assert.match(lines[4], /^T004\s+spec-only\s+normal\s+spec\s+spec:- merge:-\s+-$/);
    assert.match(lines[5], /^T006\s+tests-only\s+security\s+tests\s+tests:- merge:-\s+-$/);
  });

  test("A12: dry run prints the exact claude line and mutates nothing", async () => {
    const { dir } = makeRunnerRepo([SHAPES["feature/money"].t, SHAPES.chore.t]);
    const snap = () => [
      git(dir, ["status", "--porcelain", "--ignored"]),
      git(dir, ["branch", "--list"]),
      git(dir, ["rev-parse", "HEAD"]),
      existsSync(join(dir, ".claude/state")),
      existsSync(join(dir, ".claude/runs")),
    ];
    const before = snap();
    const r = await runTask(dir, ["next", "--dry-run"], { env: { CLAUDE_BIN: "claude" } });
    assert.equal(r.code, 0, r.err);
    assert.equal(
      r.out,
      "FINANCE_TASK=T001 FINANCE_PHASE=spec FINANCE_ROLE=spec-writer claude --agent spec-writer " +
        "--append-system-prompt-file .claude/roles/spec-writer.md --rc -n T001-spec --effort high '/spec-task T001'",
    );
    assert.match(r.err, /would be created from main/);
    assert.deepEqual(snap(), before);
    assert.deepEqual(r.calls, []);
    const c = await runTask(dir, ["next", "--dry-run", "--id", "T003"], {
      env: { CLAUDE_BIN: "claude" },
    });
    assert.match(
      c.out,
      /^FINANCE_TASK=T003 FINANCE_PHASE=plan FINANCE_ROLE=planner claude --agent planner .* -p --output-format stream-json --verbose --max-turns 60 --permission-mode acceptEdits '\/plan-task T003'$/,
    );
    assert.deepEqual(snap(), before);
  });

  test("usage errors exit 2", async () => {
    const { dir } = makeRunnerRepo([SHAPES.chore.t]);
    assert.equal((await runTask(dir, ["bogus"])).code, 2);
    assert.equal((await runTask(dir, ["next", "--fast"])).code, 2);
    assert.equal((await runTask(dir, ["next", "--id", "T999"])).code, 2);
    assert.equal((await runTask(dir, ["role", "nobody"])).code, 2);
    assert.ok(!existsSync(join(dir, ".claude/state/tasks.json")));
    assert.equal(
      readFileSync(join(dir, ".gitignore"), "utf8"),
      ".claude/state/\n.claude/runs/\n.scratch/\n",
    );
  });
});

describe("command line", () => {
  test("pnpm task next as a process: piped answers drive the gates (non-TTY stdin)", () => {
    const t = SHAPES["spec-only"].t;
    const { dir } = makeRunnerRepo([t]);
    const work = tempDir("rn-cli-");
    const script = { claude: ["spec", "status"].map((p) => phaseEntry(t, p)) };
    writeFileSync(join(work, "script.json"), JSON.stringify(script));
    const r = spawnSync(process.execPath, [join(REPO, "scripts/task.mjs"), "next"], {
      cwd: dir,
      env: runnerEnv(work),
      input: "d\ny\nq\n",
      encoding: "utf8",
    });
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /Approve spec for T004\? \[y\/N\/d\(iff\)\/q\] /);
    assert.match(r.stdout, /diff --git a\/src\/ingest\/SPEC.md/);
    assert.match(r.stdout, /Approve merge for T004\?/);
    assert.match(r.stdout, /T004: waiting at the merge gate/);
    assert.equal(state(dir).T004.phase, "[merge]");
    assert.ok(!existsSync(join(dir, ".claude/state/runner.lock")));
  });
});
