// The trial of the checklists on past work (scripts/gate-trial.mjs), with a fake claude.

import assert from "node:assert/strict";
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, test } from "node:test";
import { trial, trialCases } from "../../scripts/gate-trial.mjs";
import { branchWith, gateEntry, git, makeRunnerRepo, runnerEnv, T0 } from "./helpers.mjs";
import { tempDir } from "../public-check/helpers.mjs";

const sha = (n) => String(n).padStart(40, "0");
const row = (id, gate, what, n) => `2026-12-06T12:00:00.000Z ${id} ${gate} ${what} ${sha(n)} why`;

describe("gate trial", () => {
  test("cases: approvals that were taken back later, listed disputes, and clean approvals", () => {
    const log = [
      row("T001", "tests", "approved", 1),
      row("T001", "tests", "rejected", 2),
      row("T001", "tests", "approved", 3),
      row("T002", "tests", "rejected", 4), // never approved
      row("T002", "tests", "approved", 5),
      row("T013", "tests", "approved", 6),
      row("T013", "tests", "approved", 7),
      row("T004", "tests", "approved", 8),
      row("T001", "plan", "approved", 9),
      row("T004", "plan", "approved", 10),
    ].join("\n");
    const short = trialCases(log).map((c) => `${c.id} ${c.gate} ${Number(c.commit)} ${c.expect}`);
    assert.deepEqual(short, [
      "T001 tests 1 block",
      "T013 tests 6 block",
      "T004 tests 8 pass",
      "T004 plan 10 pass",
    ]);
    const faults = trialCases(log).map((c) => c.fault);
    assert.equal(faults[0], "why"); // the reason of the later rejection
    assert.match(faults[1], /-0/);
    assert.equal(faults[2], undefined);
    const many = Array.from({ length: 40 }, (_, i) => row(`T${100 + i}`, "spec", "approved", i));
    assert.equal(trialCases(many.join("\n")).length, 6);
    const ids = [1, 2, 3].flatMap((s) => trialCases(many.join("\n"), s).map((c) => c.id));
    assert.equal(new Set(ids).size, 18, "a new sample shares no case with the earlier ones");
  });

  test("each case runs at its old commit with today's checklist; the exit code follows the limit", async () => {
    const T = { id: "T001", slug: "money-helper" };
    const { dir } = makeRunnerRepo([T]);
    const old = branchWith(dir, "task/T001-money-helper", {
      "src/core/old.test.ts": "// the old test\n",
    });
    for (const d of ["agents", "hooks", "roles"])
      mkdirSync(join(dir, ".claude", d), { recursive: true });
    writeFileSync(join(dir, ".claude/settings.json"), "{}");
    const skill =
      '---\nname: x\n---\nGate $gate of $id\n!`printf %s "$FINANCE_CHECKLIST"`\n!`git diff main...HEAD`\n';
    writeFileSync(join(dir, ".claude/skills/gate-check/SKILL.md"), skill);
    git(dir, ["update-ref", "refs/gates/T001/plan/x", old]);
    git(dir, ["branch", "-q", "-D", "task/T001-money-helper"]);
    mkdirSync(join(dir, ".claude/state"), { recursive: true });
    appendFileSync(
      join(dir, ".claude/state/approvals.log"),
      `2026-12-06T12:00:00.000Z T001 plan approved ${old}\n`,
    );
    const go = async (entry, argv = []) => {
      const work = tempDir("rn-work-");
      writeFileSync(
        join(work, "script.json"),
        JSON.stringify({ claude: [{ ...entry, match: "--agent gate-reviewer -p" }] }),
      );
      const out = [];
      const io = {
        cwd: dir,
        env: runnerEnv(work),
        now: () => T0,
        out: (s) => out.push(s),
        err: () => {},
      };
      const code = await trial(argv, io);
      return { code, out: out.join("\n") };
    };
    const good = await go(gateEntry(T, "plan"));
    assert.equal(good.code, 0, good.out);
    assert.match(good.out, /ok {2}T001\/plan: pass, should pass/);
    const block = await go(gateEntry(T, "plan", { P1: "no | step 2 has no check" }));
    assert.equal(block.code, 0); // one of at most two
    assert.match(
      block.out,
      /NOT T001\/plan: block, should pass P1[^]*Good work stopped: 1 of 1[^]*real gap\?\n  T001\/plan\n    P1 .*step 2 has no check/,
    );
    const silent = await go({ stdout: "{}" });
    assert.equal(silent.code, 1);
    assert.match(silent.out, /No answer: 1/);
    assert.match((await go({}, ["--list"])).out, /^T001\/plan \w{12} should pass$/);
    assert.ok(readFileSync(join(dir, ".claude/state/approvals.log"), "utf8").includes(old));
    assert.equal(git(dir, ["status", "--porcelain", "-uno"]).includes("src/"), false);
  });
});
