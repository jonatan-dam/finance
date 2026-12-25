#!/usr/bin/env node
// The gate checklists on past work: does the reviewer stop the test sets that were approved but
// faulty, and let good work pass? Run it by hand before the unattended runner is used, and again
// after a checklist has changed: node scripts/gate-trial.mjs [--list] [--jobs <n>] [T019/tests ...]
// The cases come from .claude/state/approvals.log; every commit in it is kept as refs/gates/...
//   faulty: a tests approval that was rejected later, and the first one of the tasks in DISPUTED
//   good:   for spec, tests and plan six approvals that were never taken back, spread over the log
// Each case is a temporary clone at the old commit with today's .claude/, and one read-only session.
// Results: .claude/runs/gate-trial-<time>.json. Go on when at most GOOD_BLOCKED_MAX good ones block.

import { closeSync, cpSync, mkdirSync, mkdtempSync, openSync, readdirSync } from "node:fs";
import { readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { gateFacts, loosened } from "./auto.mjs";
import { checklistText, judge, loadChecklists } from "./gates.mjs";
import { runSession } from "./limits.mjs";
import * as lib from "./task-lib.mjs";

/** Test sets with a dispute that was settled without a rejection in the log. */
const DISPUTED = ["T013", "T038", "T061", "T072"];
const GOOD_EACH = 6;
const GOOD_BLOCKED_MAX = 2;
const LONG = 100_000; // a longer block goes into a file that the reviewer reads

/** The cases in an approvals.log: [{id, gate, commit, expect}], expect: "block" or "pass". */
export function trialCases(log) {
  const rows = [...log.matchAll(/^\S+ (T\d+) (\w+) (approved|rejected) ([0-9a-f]{40})(.*)$/gm)].map(
    (m) => ({ id: m[1], gate: m[2], yes: m[3] === "approved", commit: m[4] }),
  );
  const faulty = [];
  rows.forEach((r, i) => {
    if (r.yes || r.gate !== "tests") return;
    const last = rows.slice(0, i).findLast((x) => x.id === r.id && x.gate === "tests");
    if (last?.yes) faulty.push(last); // else: rejected before it was ever approved
  });
  for (const id of DISPUTED) {
    const first = rows.find((r) => r.id === id && r.gate === "tests" && r.yes);
    if (first && !faulty.includes(first)) faulty.push(first);
  }
  const bad = new Set(faulty.map((f) => f.id));
  const good = ["spec", "tests", "plan"].flatMap((gate) => {
    const of = (id) => rows.filter((r) => r.id === id && r.gate === gate);
    const clean = rows.filter(
      (r) => r.gate === gate && r.yes && of(r.id).length === 1 && !bad.has(r.id),
    );
    const n = Math.min(GOOD_EACH, clean.length);
    return Array.from({ length: n }, (_, i) => clean[Math.floor(((i + 0.5) * clean.length) / n)]);
  });
  const shape = (expect) => (r) => ({ id: r.id, gate: r.gate, commit: r.commit, expect });
  return [...faulty.map(shape("block")), ...good.map(shape("pass"))];
}

/** The gate-check skill as one prompt: its commands run here, so the session needs no shell. */
function skillPrompt(ctx, c, env) {
  const text = readFileSync(join(ctx.root, ".claude/skills/gate-check/SKILL.md"), "utf8");
  const body = text
    .replace(/^---\n[^]*?\n---\n/, "")
    .replaceAll("$id", c.id)
    .replaceAll("$gate", c.gate);
  let n = 0;
  return body.replace(/^!`(.+)`$/gm, (_, command) => {
    const r = lib.run(ctx, "bash", ["-c", command], { env: { ...ctx.io.env, ...env } });
    if (r.stdout.length <= LONG) return r.stdout;
    const name = `gate-trial-block-${++n}.txt`;
    writeFileSync(join(ctx.root, name), r.stdout);
    return `(long; Read the file ${name})`;
  });
}

async function runCase(ctx, lists, c) {
  const root = mkdtempSync(join(tmpdir(), "gate-trial-"));
  const here = { ...ctx, root };
  try {
    lib.gitOut(ctx, ["clone", "-q", "--shared", "--no-checkout", ctx.root, root]);
    if (!lib.branchHead(here, "main")) lib.gitOut(here, ["branch", "-q", "main", "origin/main"]);
    lib.gitOut(here, ["checkout", "-q", "--detach", c.commit]);
    rmSync(join(root, ".claude"), { recursive: true, force: true });
    for (const n of ["agents", "hooks", "roles", "skills", "roles.json", "settings.json"])
      cpSync(join(ctx.root, ".claude", n), join(root, ".claude", n), { recursive: true });
    const name = readdirSync(join(root, "docs/tasks")).find(
      (f) => f.startsWith(`${c.id}-`) && !f.endsWith("-plan.md"),
    );
    const task = lib.parseTask(name, readFileSync(join(root, "docs/tasks", name), "utf8"));
    const facts = gateFacts(here, task, c.gate, loosened(here, task)).map((f) => `- ${f}`);
    const env = {
      FINANCE_CHECKLIST: checklistText(lists[c.gate]),
      FINANCE_EVIDENCE: `Checked by the runner at commit ${c.commit.slice(0, 12)}:\n${facts.join("\n")}`,
    };
    const prompt = join(root, "gate-trial-prompt.txt");
    writeFileSync(prompt, skillPrompt(here, c, env));
    mkdirSync(join(ctx.root, ".claude/runs"), { recursive: true });
    const log = `.claude/runs/trial-${c.id}-${c.gate}-${c.commit.slice(0, 8)}.json`;
    const fds = [openSync(prompt, "r"), openSync(join(ctx.root, log), "w")];
    const args = lib.claudeArgs({
      agent: "gate-reviewer",
      headless: true,
      maxTurns: ctx.runner.review_max_turns,
      permissionMode: "default",
    });
    const session = {
      FINANCE_TASK: c.id,
      FINANCE_PHASE: "gate",
      FINANCE_ROLE: "",
      FINANCE_AUTO: "1",
    };
    const { code } = await runSession(ctx.bins.claude, args, {
      cwd: root,
      env: { ...ctx.io.env, ...env, ...session },
      stdio: [...fds, "inherit"],
      limitMs: lib.limitMs(ctx, "session_min"),
    });
    fds.forEach((fd) => closeSync(fd));
    const p = lib.parseStream(readFileSync(join(ctx.root, log), "utf8"));
    const j = p.isError || code !== 0 ? null : judge(lists[c.gate], p.review, p.verdict);
    const ids = (a) => a.map((r) => r.split(" ")[0]);
    if (!j || j.unusable) return { ...c, result: "no answer", items: [], reasons: [], log };
    const reasons = [...j.reasons, ...j.owner.filter((o) => !j.reasons.includes(o))];
    return {
      ...c,
      result: j.pass ? "pass" : "block",
      items: ids(j.reasons),
      reasons,
      minor: j.minor,
      log,
    };
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

/** Run the trial; returns the exit code: 0 when the good work passes often enough. */
export async function trial(argv, io = lib.realIO()) {
  const ctx = lib.context(io, { noWait: true });
  const flag = (n) => argv.includes(n);
  const jobs = flag("--jobs") ? Number(argv[argv.indexOf("--jobs") + 1]) : 3;
  if (!Number.isInteger(jobs) || jobs < 1 || jobs > 6) throw new Error("--jobs takes 1 to 6");
  const only = argv.filter((a) => /^T\d+(\/\w+)?$/.test(a));
  const lists = loadChecklists(ctx.root, ctx.runner.auto.checklist_max);
  const all = trialCases(readFileSync(lib.statePath(ctx, "approvals.log"), "utf8"));
  const cases = all.filter(
    (c) => !only.length || only.some((o) => o === c.id || o === `${c.id}/${c.gate}`),
  );
  if (flag("--list")) {
    for (const c of cases) io.out(`${c.id}/${c.gate} ${c.commit.slice(0, 12)} should ${c.expect}`);
    return 0;
  }
  const done = [];
  const queue = [...cases];
  const worker = async () => {
    for (let c; (c = queue.shift()); ) {
      await lib.usageOk(ctx);
      const r = await runCase(ctx, lists, c);
      done.push(r);
      const mark = r.result === c.expect ? "ok " : "NOT";
      io.out(
        `${mark} ${c.id}/${c.gate}: ${r.result}, should ${c.expect} ${r.items.join(" ")} (${done.length} of ${cases.length})`,
      );
    }
  };
  await Promise.all(Array.from({ length: jobs }, worker));
  const count = (e, r) => done.filter((d) => d.expect === e && d.result === r).length;
  const file = `.claude/runs/gate-trial-${lib.iso(io.now()).replace(/[:.]/g, "-")}.json`;
  writeFileSync(join(ctx.root, file), `${JSON.stringify(done, null, 2)}\n`);
  const [faulty, good] = ["block", "pass"].map((e) => done.filter((d) => d.expect === e).length);
  const wrong = count("pass", "block");
  const none = count("pass", "no answer") + count("block", "no answer");
  io.out(
    `\nFaulty sets stopped: ${count("block", "block")} of ${faulty}. Good work stopped: ${wrong} of ${good} (at most ${GOOD_BLOCKED_MAX}). No answer: ${none}.`,
  );
  for (const d of done.filter((x) => x.expect === "pass" && x.result === "block"))
    for (const r of d.reasons) io.out(`  ${d.id}/${d.gate}: ${r}`);
  io.out(`Details: ${file}`);
  return wrong <= GOOD_BLOCKED_MAX && !none ? 0 : 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  try {
    process.exit(await trial(process.argv.slice(2)));
  } catch (e) {
    process.stderr.write(`gate-trial: ${e.message}\n`);
    process.exit(1);
  }
