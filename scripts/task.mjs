#!/usr/bin/env node
// Task runner (pnpm task). One fresh claude process per task phase; gates for the owner;
// postconditions checked here, not by Claude; push, PR and merge only after the owner's "y".
// Commands: next [--id T###] [--once] [--dry-run] [--no-wait] (default) | status |
//   approve <id> <gate> | reject <id> <gate> "<reason>" | unblock <id> [phase] | new "<title>" |
//   auto [--check] [--max <n>] (the loop: task after task without questions) | inbox [--all] | answer <id> <ok|text> |
//   stop (scripts/loop.mjs) | next --auto --id T### (one task without questions: scripts/auto.mjs) | box (pnpm check in its box) |
//   plan [--auto] (task files for the next goal of docs/ROADMAP.md: scripts/new-tasks.mjs) |
//   facts --auto (no questions; a changed value needs two checks: scripts/facts.mjs) |
//   role <role> | keep-gates | facts [--no-wait] [<fact-id>... | data/tax/<year>.json] | smoke [--no-wait] | approve-skill <name>
// Numbers and phase lists: .claude/roles.json "runner". State (gitignored, runner-only):
// .claude/state/tasks.json, approvals.log, stops.log (every restart and stop with its reason),
// usage-headless.json, runner.lock; session output: .claude/runs/. Commits on record in
// approvals.log are kept as refs/gates/<task>/<gate>/<commit> (local, never pushed).
// Every process it starts, except an interactive session, has a time limit (runner.time_limits).
// Binaries: CLAUDE_BIN, GH_BIN, PNPM_BIN (defaults claude, gh, pnpm); git is real git.
// GitHub content is never passed to claude. Never bypass permissions, auto mode or --bare.
// Exit: 0 ok or waiting at a gate, 1 failure, 2 usage error, 3 paused for plan usage, 4 a login ended.

import { appendFileSync, existsSync, mkdirSync, mkdtempSync } from "node:fs";
import { readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { matchList } from "../.claude/hooks/lib.mjs";
import * as auto from "./auto.mjs";
import { boxed } from "./box.mjs";
import { autoFacts, dueFacts } from "./facts.mjs";
import { answerCmd, autoLoop, inboxCmd, queueContext, stopCmd } from "./loop.mjs";
import { planTasks } from "./new-tasks.mjs";
import { clearScratch, proveTests } from "./prove-tests.mjs";
import * as lib from "./task-lib.mjs";
import { acceptScope, askGate, branchHead, checkScope, context, diffNames } from "./task-lib.mjs";
import { dirtyFiles, fail, fresh, gh, git, gitOut, iso, keepGates, lastRun } from "./task-lib.mjs";
import { loadState, lock, logStop, parseArgs } from "./task-lib.mjs";
import { pause, pnpmProblem, preflight, publicCheck, readJson, realIO } from "./task-lib.mjs";
import { reload, run, saveLeftovers, session, statePath, Stop, steps } from "./task-lib.mjs";
import { tasks, taskState } from "./task-lib.mjs";
import { uniq, update, USAGE, usageOk } from "./task-lib.mjs";

export * from "./task-lib.mjs";

const SCRIPTS = dirname(fileURLToPath(import.meta.url));

// ---- sessions -----------------------------------------------------------------------------

export const isReview = (phase) => phase === "review" || phase === "security";

/** The commit the phase started from: it may span hand-off restarts and runs of the runner. */
function phaseBase(ctx, task, phase) {
  const saved = taskState(ctx, task).phase_base;
  const known =
    saved?.phase === phase &&
    git(ctx, ["merge-base", "--is-ancestor", saved.commit, "HEAD"]).status === 0;
  if (known) return saved.commit;
  const commit = gitOut(ctx, ["rev-parse", "HEAD"]);
  update(ctx, task, (t) => {
    t.phase_base = { phase, commit };
  });
  return commit;
}

/**
 * One phase: preflight, usage, session, limit retry, postconditions. A session ends as done,
 * partial or blocked (SESSION-END line). Done goes on if the postconditions hold; partial and a
 * failed postcondition restart it with the reason, unless that reason is the same as last time;
 * blocked stops for the owner. A session stopped at its time limit is restarted
 * timeout_restarts_max times; a task file that changes its own settings blocks the task.
 */
async function phaseStep(ctx, task, phase) {
  preflight(ctx, task.branch);
  // The test-writer's throwaway implementation lives until the next phase starts (a rejected gate
  // needs it again); the planner, the implementer and the reviewer never see it.
  if (phase !== "tests") clearScratch(ctx.root);
  let restarts = taskState(ctx, task).restarts?.[phase] ?? 0;
  let usageRetries = 0;
  const base = phaseBase(ctx, task, phase);
  const evidence = isReview(phase) ? reviewEvidence(ctx, task) : null;
  for (;;) {
    await usageOk(ctx);
    const s = lib.phaseSession(ctx.roles, task, phase, { auto: ctx.opts.auto });
    const last = taskState(ctx, task).why?.[phase] ?? null;
    lastRun(ctx, task, phase, "running");
    ctx.io.out(`${task.id}: ${phase} -> ${lib.formatCommand(s.env, ctx.bins.claude, s.args)}`);
    const extra = { evidence, why: last, base: phase === "tests" ? base : null };
    const r = await session(ctx, {
      ...s,
      env: sessionEnv(s, extra),
      label: `${task.id}-${phase}`,
    });
    if (r.timedOut) {
      restartStopped(ctx, task, phase, r);
      continue;
    }
    checkScope(ctx, task);
    const margin = ctx.runner.usage.reset_margin_s;
    const limit =
      r.isError && r.mode === "headless" ? lib.limitReset(r.text, ctx.io.now(), margin) : null;
    if (limit) {
      if (limit.until === null || usageRetries >= ctx.runner.usage_retries_max) {
        lastRun(ctx, task, phase, "failed: usage limit", r.log);
        fail(
          `${task.id}: ${phase} hit a usage limit (no reset time found or retry used; ${r.log})`,
        );
      }
      usageRetries++;
      update(ctx, task, (t) => {
        t.usage_retries = (t.usage_retries ?? 0) + 1;
      });
      lastRun(ctx, task, phase, "usage limit, retrying", r.log);
      await pause(ctx, limit.until, `${task.id}: ${phase} hit a usage limit`);
      continue;
    }
    if (phase === "implement" && ctx.opts.auto) {
      const open = auto.newDisputes(ctx, task, r.text, progress(ctx, task));
      if (open.length) return auto.autoDispute(ctx, task, open, r.log);
    } else if (phase === "implement" && disputed(ctx, task, r)) return reopenForDispute(ctx, task);
    assertFrozen(ctx, task, phase, r);
    const end = r.isError || isReview(phase) ? null : lib.sessionEnd(r.text);
    if (end?.state === "blocked") {
      if (ctx.opts.auto) auto.stopForOwner(ctx, task);
      return blockedBySession(ctx, task, phase, end, r);
    }
    const why = postcondition(ctx, task, phase, base, r, end);
    if (!why) return succeed(ctx, task, phase, r);
    update(ctx, task, (t) => {
      t.why = { ...t.why, [phase]: lib.oneLine(why, 1000) };
    });
    const handedOff = // in an unattended run nobody is there to start the phase again
      r.text?.includes("HANDOFF-COMPLETE") || end?.state === "partial" || ctx.opts.auto;
    const same = last === lib.oneLine(why, 1000);
    if (handedOff && !same && restarts < ctx.runner.handoff_restarts_max) {
      restarts++;
      update(ctx, task, (t) => {
        t.restarts[phase] = restarts;
      });
      lastRun(ctx, task, phase, `hand-off restart ${restarts}`, r.log);
      logStop(ctx, task, phase, `restart-${restarts}`, why);
      ctx.io.out(`${task.id}: ${phase} handed off (${why}); restarting fresh (${restarts})`);
      continue;
    }
    const twice = handedOff && same ? " (the same reason twice in a row, so no restart)" : "";
    lastRun(ctx, task, phase, `failed: ${why}`, r.log);
    fail(`${task.id}: ${phase} failed: ${why}${twice}${r.log ? ` (log ${r.log})` : ""}`);
  }
}

/** Prepare a fresh start of a session that was stopped at its time limit, or fail the phase. */
function restartStopped(ctx, task, phase, r) {
  const patch = saveLeftovers(ctx, r.log);
  const why =
    `the session was ${r.subtype}` +
    (patch ? `; its uncommitted changes are in ${patch}, no longer in the tree` : "");
  const n = (taskState(ctx, task).timeouts?.[phase] ?? 0) + 1;
  update(ctx, task, (t) => {
    t.timeouts = { ...t.timeouts, [phase]: n };
    t.why = { ...t.why, [phase]: why };
  });
  if (n > ctx.runner.timeout_restarts_max) {
    lastRun(ctx, task, phase, `failed: ${why}`, r.log);
    fail(`${task.id}: ${phase} failed: ${why} (log ${r.log})`);
  }
  lastRun(ctx, task, phase, `time limit, restart ${n}`, r.log);
  logStop(ctx, task, phase, `timeout-${n}`, why);
  ctx.io.out(`${task.id}: ${phase}: ${why}; restarting fresh`);
}

/** A session that ended as blocked: the task waits for the owner. */
function blockedBySession(ctx, task, phase, end, r) {
  const note = end.note || "no reason given; see the task's Progress";
  update(ctx, task, (t) => {
    t.blocked = `${phase}: ${note}`;
    t.last_run = { phase, at: iso(ctx.io.now()), outcome: "blocked", log: r.log };
  });
  if (ctx.opts.auto) lib.inbox(ctx, task, "question", `the ${phase} session is blocked: ${note}`);
  fail(
    `${task.id}: the ${phase} session is blocked: ${note}${r.log ? ` (log ${r.log})` : ""}. ` +
      `Fix it, then: pnpm task unblock ${task.id}`,
  );
}

/**
 * The session's environment plus FINANCE_MAX_TURNS (the turn hook), FINANCE_EVIDENCE (reviews),
 * FINANCE_RESTART_WHY (why the last session of this phase was not accepted; the SessionStart hook
 * shows it) and FINANCE_TESTS_BASE (pnpm test:prove).
 */
export function sessionEnv(s, { evidence = null, why = null, base = null } = {}) {
  const i = s.args.indexOf("--max-turns");
  return {
    ...s.env,
    ...(i >= 0 ? { FINANCE_MAX_TURNS: s.args[i + 1] } : {}),
    ...(evidence ? { FINANCE_EVIDENCE: evidence } : {}),
    ...(why ? { FINANCE_RESTART_WHY: why } : {}),
    ...(base ? { FINANCE_TESTS_BASE: base } : {}),
  };
}

/** What the runner checked before a review, as text for the reviewer (FINANCE_EVIDENCE). */
function reviewEvidence(ctx, task) {
  const head = gitOut(ctx, ["rev-parse", "HEAD"]);
  const st = taskState(ctx, task);
  const lines = [`Checked by the runner at commit ${head.slice(0, 12)}:`];
  const known = ctx.opts.auto && auto.isChecked(ctx, task);
  const check = known ? null : pnpmProblem(ctx, ["check"], "pnpm check");
  if (ctx.opts.auto && !check && !known) auto.markChecked(ctx, task);
  lines.push(`- pnpm check: ${check ? `FAILED (${check}; see the runner output)` : "passed"}`);
  const name = st.gates.tests ? "tests" : st.gates.plan ? "plan" : null;
  if (!name) lines.push("- approved tests: no tests or plan gate on record");
  else {
    const known = git(ctx, ["cat-file", "-e", `${st.gates[name].commit}^{commit}`]).status === 0;
    const frozen = known ? lib.frozenChanges(ctx, st.gates[name].commit) : [];
    if (!known) lines.push(`- approved tests: the ${name} gate commit is not in this repository`);
    else if (frozen.length)
      lines.push(`- approved tests CHANGED since the ${name} gate: ${frozen.join(", ")}`);
    else lines.push(`- approved tests: unchanged since the ${name} gate`);
  }
  return lines.join("\n");
}

/** The Progress section of the task file as it is on disk. */
function progress(ctx, task) {
  const p = join(ctx.root, task.file);
  return existsSync(p) ? lib.section(readFileSync(p, "utf8"), "Progress") : "";
}
const disputed = (ctx, task, r) => lib.hasDispute(r.text) || lib.hasDispute(progress(ctx, task));
function reopenForDispute(ctx, task) {
  const gate = lib.disputeGate(steps(ctx, task));
  update(ctx, task, (t) => {
    delete t.gates[gate];
    t.phase = `[${gate}]`;
    t.resume = { gate, phase: "implement" };
    t.last_run = { phase: "implement", at: iso(ctx.io.now()), outcome: "TEST-DISPUTE" };
  });
  throw new Stop(
    0,
    `${task.id}: TEST-DISPUTE; the ${gate} gate is open again (see the task's Progress)`,
  );
}

/** Blocks the task (throws) if the implement phase changed a frozen test file. */
function assertFrozen(ctx, task, phase, r) {
  const st = taskState(ctx, task);
  if (phase === "implement") {
    const gate = st.gates.tests ?? st.gates.plan;
    if (gate?.commit) {
      const open = dirtyFiles(ctx).filter((f) => matchList(f, ctx.runner.frozen_test_globs));
      const frozen = uniq([...lib.frozenChanges(ctx, gate.commit), ...open]);
      if (frozen.length) {
        const route =
          task.type === "chore" ? " (a task that only adds tests has type: tests-only)" : "";
        const msg = `approved test files changed after the gate (never reverted): ${frozen.join(", ")}${route}`;
        update(ctx, task, (t) => {
          t.blocked = msg;
          t.last_run = { phase, at: iso(ctx.io.now()), outcome: "ABORT", log: r.log };
        });
        fail(`${task.id}: ABORT: ${msg}. Fix it yourself, then: pnpm task unblock ${task.id}`);
      }
    }
  }
}

/** Why the phase is not finished, or null. end: {state, note} from the SESSION-END line, or null. */
function postcondition(ctx, task, phase, base, r, end) {
  if (r.isError) return `the session ended with an error (${r.subtype ?? `exit ${r.code}`})`;
  const open = [];
  const dirty = dirtyFiles(ctx);
  if (dirty.length) open.push(`the working tree is not clean afterwards: ${dirty.join(", ")}`);
  if (r.mode === "headless" && !isReview(phase)) {
    if (!end) open.push("the reply has no SESSION-END line (done, partial or blocked)");
    if (end?.state === "partial") open.push(`partial: ${end.note || "no reason given"}`);
  }
  if (open.length) return open.join("; ");
  const root = ctx.root;
  if (phase === "spec") {
    const file = task.spec.split("#")[0];
    if (!file) return "the task has no spec: field";
    if (!diffNames(ctx, "main...HEAD").includes(file))
      return `${file} did not change on the branch`;
    if (
      !existsSync(join(root, file)) ||
      !readFileSync(join(root, file), "utf8").includes("Acceptance criteria")
    )
      return `${file} has no "Acceptance criteria"`;
    const others = diffNames(ctx, "main...HEAD").filter(
      (f) => /^docs\/tasks\/T\d+-/.test(f) && !f.startsWith(`docs/tasks/${task.id}-`),
    );
    if (ctx.opts.auto && others.length)
      return `the branch changes files of other tasks: ${others.join(", ")}. Undo that; name follow-up work in the SPEC, a planning session makes the task files`;
    const max = ctx.runner.auto.criteria_max;
    const n = [...reload(ctx, task).acceptance.matchAll(/^\s*[-*] \[[ xX]\] /gm)].length;
    if (ctx.opts.auto && n > max)
      return `the task has ${n} acceptance criteria (at most ${max}): keep a first part that can be merged on its own and list the rest under "Out of scope" as follow-up tasks`;
  } else if (phase === "tests") {
    const changed = diffNames(ctx, base, "HEAD");
    const role = ctx.roles.roles[ctx.runner.sessions.tests.role];
    const allowed = [...role.write, ...(ctx.roles.common_write ?? []), task.file];
    const bad = changed.filter((f) => !matchList(f, allowed));
    if (bad.length) return `files outside the test-writer's paths changed: ${bad.join(", ")}`;
    // Code already there (a reopened tests gate, or a tests-only task): no stubs over it.
    const codeFirst =
      task.type === "tests-only" ||
      diffNames(ctx, `main...${base}`).filter(lib.isImplementation).length > 0;
    const iface = changed.filter((f) => /^src\/.+\/(index|types)\.ts$/.test(f));
    if (codeFirst && iface.length)
      return `implementation code already exists, so the tests phase may not change ${iface.join(", ")}`;
    const failed =
      pnpmProblem(ctx, ["-s", "typecheck"], "pnpm typecheck") ??
      pnpmProblem(ctx, ["-s", "fixtures:check"], "pnpm fixtures:check");
    if (failed) return failed;
    // Sent back for another reason, and the proven tests needed no change: the proof still holds.
    const same = !changed.some((f) => matchList(f, ctx.runner.frozen_test_globs));
    if (ctx.opts.auto && same && taskState(ctx, task).proof) return null;
    const limitMs = lib.limitMs(ctx, "check_min");
    const wrap =
      ctx.box && ((dir, bin, args) => boxed({ ...ctx.box, cwd: dir, write: [dir] }, bin, args));
    const proof = proveTests({ root, base, pnpm: ctx.bins.pnpm, env: ctx.io.env, limitMs, wrap });
    if (proof.why) return proof.why;
    update(ctx, task, (t) => {
      t.proof = proof.summary;
    });
  } else if (phase === "plan") {
    const plan = join(root, "docs", "tasks", `${task.id}-plan.md`);
    if (!existsSync(plan)) return `docs/tasks/${task.id}-plan.md is missing`;
    const n = lib.planStepCount(readFileSync(plan, "utf8"));
    if (n < 1 || n > ctx.runner.plan_steps_max)
      return `the plan has ${n} steps under "## Steps" (allowed 1 to ${ctx.runner.plan_steps_max})`;
  } else if (phase === "implement") {
    const pkg = packageChange(ctx, task);
    if (pkg) return pkg;
    if (task.allowDeps) {
      const failed = pnpmProblem(ctx, ["install"], "pnpm install");
      if (failed) return failed;
      const changed = dirtyFiles(ctx);
      if (changed.some((f) => f !== "pnpm-lock.yaml"))
        return `pnpm install changed more than pnpm-lock.yaml: ${changed.join(", ")}`;
      if (changed.length) {
        gitOut(ctx, ["add", "--", "pnpm-lock.yaml"]);
        if (!publicCheck(ctx, ["--staged"])) return "public-check failed on the staged lockfile";
        gitOut(ctx, ["commit", "-q", "-m", `${task.id}: update pnpm-lock.yaml`]);
      }
    }
    return pnpmProblem(ctx, ["check"], "pnpm check");
  } else if (phase === "review" || phase === "security") {
    if (!r.verdict) return "no VERDICT line in the output";
  }
  return null;
}

/** Why the branch's package.json change is not allowed, or null (chores list it in paths:). */
function packageChange(ctx, task) {
  if (task.type === "chore" || task.allowDeps) return null;
  if (!diffNames(ctx, "main...HEAD").includes("package.json")) return null;
  const base = gitOut(ctx, ["merge-base", "main", "HEAD"]);
  const at = (rev) => {
    const r = git(ctx, ["show", `${rev}:package.json`]);
    try {
      return r.status === 0 ? JSON.parse(r.stdout) : {};
    } catch {
      return {};
    }
  };
  const why = lib.packageProblem(at(base), at("HEAD"));
  return why && `${why}. Without allow_deps: true a task may only add scripts`;
}

/** Advance after a phase that met its postconditions (review/security BLOCK loops back). */
function succeed(ctx, task, phase, r) {
  if (r.verdict === "BLOCK") return reviewBlocked(ctx, task, phase, r);
  const head = gitOut(ctx, ["rev-parse", "HEAD"]);
  update(ctx, task, (t) => {
    delete t.phase_base;
    delete t.why?.[phase];
    if (r.verdict) {
      t.verdicts = { ...t.verdicts, [phase]: `VERDICT: ${r.verdict}` };
      t.verdict_commits = { ...t.verdict_commits, [phase]: head };
      if (ctx.opts.auto) t.findings = { ...t.findings, [phase]: r.review };
    }
    t.phase = lib.nextStep(steps(ctx, task), phase);
    t.restarts[phase] = 0;
    delete t.timeouts?.[phase];
    t.last_run = { phase, at: iso(ctx.io.now()), outcome: "ok", ...(r.log ? { log: r.log } : {}) };
  });
  ctx.io.out(`${task.id}: ${phase} done`);
}

const HINTS = {
  spec: (id) => `pnpm task unblock ${id} spec`,
  tests: (id) => `pnpm task unblock ${id} tests`,
  owner: (id) =>
    `fix it yourself (owner-only files go to main in their own PR), then pnpm task unblock ${id} review`,
};

function reviewBlocked(ctx, task, phase, r) {
  const loops = (taskState(ctx, task).review_loops ?? 0) + 1;
  const text = lib.relativizePaths(r.review, ctx.root).trim();
  if (lib.HOME_PATH.test(text))
    fail(
      `${task.id}: the ${phase} findings contain an absolute home-directory path and were not saved (${r.log})`,
    );
  if (!publicCheck(ctx, ["--stdin", "--label", "review-text"], text))
    fail(`${task.id}: the ${phase} findings failed public-check and were not saved (${r.log})`);
  const rel = `docs/reviews/${task.id}.md`;
  const p = join(ctx.root, rel);
  mkdirSync(dirname(p), { recursive: true });
  const head = existsSync(p)
    ? `${readFileSync(p, "utf8").trimEnd()}\n\n`
    : `# Review findings: ${task.id}\n\n`;
  const date = iso(ctx.io.now()).slice(0, 10);
  writeFileSync(p, `${head}## ${phase}, round ${loops} (${date})\n\n${text}\n`);
  gitOut(ctx, ["add", "--", rel]);
  gitOut(ctx, ["commit", "-q", "-m", `${task.id}: ${phase} findings, round ${loops}`]);
  const home = lib.workPhase(steps(ctx, task)) ?? "implement";
  const others = uniq(lib.blockingFixers(text).filter((f) => f !== "implement" && f !== home));
  const over = loops > ctx.runner.review_loops_max;
  const why = over
    ? `${phase} blocked ${loops} times`
    : others.length
      ? `${phase} findings need: ${others.join(", ")}`
      : null;
  update(ctx, task, (t) => {
    t.review_loops = loops;
    t.verdicts = { ...t.verdicts, [phase]: "VERDICT: BLOCK" };
    t.last_run = { phase, at: iso(ctx.io.now()), outcome: "BLOCK", log: r.log };
    delete t.phase_base;
    if (why && ctx.opts.auto) return; // autoReviewBlocked() decides
    if (why) t.blocked = `${why}; read ${rel}`;
    else {
      t.phase = home;
      t.why = { ...t.why, [home]: `${phase} BLOCK, round ${loops}: fix the findings in ${rel}` };
    }
  });
  if (why && ctx.opts.auto) return auto.autoReviewBlocked(ctx, task, phase, others, rel, over);
  if (why) {
    const next = others.map((f) => `${f}: ${HINTS[f](task.id)}`);
    fail(
      `${task.id}: ${why}; stopping for the owner (${rel}).` +
        (next.length ? `\nNext:\n  ${next.join("\n  ")}` : ""),
    );
  }
  ctx.io.out(`${task.id}: ${phase} BLOCK (round ${loops}); findings in ${rel}; back to ${home}`);
}

// ---- gates --------------------------------------------------------------------------------

/**
 * Record an approval or rejection (approvals.log + tasks.json), keep its commit, and move the
 * phase. The next session is told why its work was rejected (FINANCE_RESTART_WHY).
 */
export function decide(ctx, task, gate, decision, reason = "") {
  const all = steps(ctx, task);
  const { at, commit, why } = record(ctx, task, gate, decision, reason);
  update(ctx, task, (t) => {
    if (decision === "approved") {
      t.gates[gate] = { approved_at: at, commit };
      t.passed = { ...t.passed, [gate]: commit };
      if (t.phase === `[${gate}]` && gate !== "merge") {
        t.phase = t.resume?.gate === gate ? t.resume.phase : lib.nextStep(all, `[${gate}]`);
        delete t.resume;
      }
    } else {
      delete t.gates[gate];
      t.phase = lib.rejectTarget(all, gate);
      t.restarts = {};
      delete t.timeouts;
      t.rejected = { ...t.rejected, [gate]: true }; // a plan rejected once is always asked about
      const told = lib.oneLine(why, 900) || "no reason given";
      t.why = { [t.phase]: `the ${gate} gate was rejected: ${told}` };
      delete t.phase_base;
    }
  });
}
/** Write a decision to approvals.log and keep its commit; returns {at, commit, why}. */
export function record(ctx, task, gate, decision, reason = "") {
  const commit = branchHead(ctx, task.branch) ?? gitOut(ctx, ["rev-parse", "HEAD"]);
  const at = iso(ctx.io.now());
  const why = reason ? ` ${reason.replace(/\s+/g, " ")}` : "";
  mkdirSync(dirname(statePath(ctx, "x")), { recursive: true });
  appendFileSync(
    statePath(ctx, "approvals.log"),
    `${at} ${task.id} ${gate} ${decision} ${commit}${why}\n`,
  );
  keepGates(ctx);
  ctx.io.out(`${task.id}: ${gate} ${decision} at ${commit.slice(0, 12)}`);
  return { at, commit, why };
}

async function gateStep(ctx, task, gate) {
  if (gate === "merge") return ctx.opts.auto ? auto.autoMerge(ctx, task) : mergeTask(ctx, task);
  const st = taskState(ctx, task);
  if (st.gates[gate] && st.gates[gate].commit === branchHead(ctx, task.branch)) {
    // approved with `pnpm task approve` while the phase ran, and nothing changed since
    update(ctx, task, (t) => {
      t.phase = t.resume?.gate === gate ? t.resume.phase : lib.nextStep(steps(ctx, task), t.phase);
      delete t.resume;
    });
    return ctx.io.out(`${task.id}: ${gate} already approved`);
  }
  if (ctx.opts.auto) return auto.autoGate(ctx, task, gate);
  if (
    gate === "plan" &&
    !st.rejected?.plan &&
    ctx.runner.plan_gate_auto_types.includes(task.type)
  ) {
    const plan = join(ctx.root, "docs", "tasks", `${task.id}-plan.md`);
    if (existsSync(plan) && lib.noOpenQuestions(readFileSync(plan, "utf8")))
      return decide(ctx, task, gate, "approved", "automatic: the plan has no open questions");
  }
  if (gate === "tests" && st.proof) ctx.io.out(`\n${st.proof}`);
  const a = await askGate(ctx, task.id, gate, task.branch);
  if (a.answer === "q")
    throw new Stop(
      0,
      `${task.id}: waiting at the ${gate} gate (pnpm task approve ${task.id} ${gate})`,
    );
  decide(ctx, task, gate, a.answer === "y" ? "approved" : "rejected", a.reason);
}

// ---- merge --------------------------------------------------------------------------------
/** Files of a task that may change after its reviews without a new review. */
const verdictIgnore = (ctx, task) =>
  ctx.runner.verdict_ignore_globs.map((g) => g.replaceAll("<id>", task.id));

/**
 * The review phases of the task whose last PASS does not cover the branch head: no PASS, no
 * recorded commit, a commit gone from history, or a change since then outside verdict_ignore_globs.
 */
function staleVerdicts(ctx, task) {
  const st = taskState(ctx, task);
  const head = branchHead(ctx, task.branch);
  const ignore = verdictIgnore(ctx, task);
  return steps(ctx, task)
    .filter((p) => p === "review" || p === "security")
    .filter((p) => {
      const at = st.verdict_commits?.[p];
      if (st.verdicts?.[p] !== "VERDICT: PASS" || !at) return true;
      const d = git(ctx, ["diff", "--name-only", "--no-renames", "-z", at, head]);
      return d.status !== 0 || lib.nul(d.stdout).some((f) => !matchList(f, ignore));
    });
}

async function mergeTask(ctx, task) {
  preflight(ctx, task.branch);
  task = reload(ctx, task);
  const stale = staleVerdicts(ctx, task);
  if (stale.length) {
    update(ctx, task, (t) => {
      t.phase = stale[0];
    });
    return ctx.io.out(
      `${task.id}: no ${stale.join(" or ")} PASS covers the branch head; running ${stale[0]} again before the merge gate`,
    );
  }
  if (taskState(ctx, task).status_commit !== branchHead(ctx, task.branch))
    await statusSession(ctx, task);
  await mergeFlow(ctx, mergeInfo(ctx, task));
}

/** The session that writes STATUS.md as it will be after the merge. */
export async function statusSession(ctx, task) {
  await usageOk(ctx);
  const s = lib.phaseSession(ctx.roles, task, "status", { auto: ctx.opts.auto });
  const env = sessionEnv(s, { why: taskState(ctx, task).why?.status });
  const r = await session(ctx, { ...s, env, label: `${task.id}-status` });
  const dirty = dirtyFiles(ctx);
  if (r.isError || dirty.length) {
    lastRun(ctx, task, "status", "failed", r.log);
    const how = r.timedOut ? `was ${r.subtype}` : "failed or left changes";
    fail(`${task.id}: the STATUS.md session ${how} (${r.log})`);
  }
  checkScope(ctx, task);
  update(ctx, task, (t) => {
    t.status_commit = branchHead(ctx, task.branch);
    delete t.why?.status;
  });
}

/** What mergeFlow() needs to know about a task. */
export function mergeInfo(ctx, task) {
  const st = taskState(ctx, task);
  const verdicts = Object.entries(st.verdicts ?? {}).map(([p, v]) => `- ${p}: ${v}`);
  const body = ["## Goal", task.goal, "## Acceptance criteria", task.acceptance];
  if (verdicts.length) body.push("## Review verdicts", verdicts.join("\n"));
  return {
    label: task.id,
    branch: task.branch,
    module: task.module,
    title: `${task.id}: ${task.title}`,
    body: `${body.join("\n\n")}\n`,
    approved: st.gates.merge?.commit === branchHead(ctx, task.branch),
    ignore: verdictIgnore(ctx, task),
    decide: (d, reason) => decide(ctx, task, "merge", d, reason),
    merged: () =>
      update(ctx, task, (t) => {
        t.phase = "merged";
        t.merged_at = iso(ctx.io.now());
      }),
  };
}
/**
 * Wait for the PR checks: null when they pass, else why not. Right after a push gh exits non-zero
 * with "no checks reported" before CI has started, so that is asked again a few times; checks that
 * are pending are waited for until runner.time_limits.ci_min.
 */
export async function watchChecks(ctx, branch, tries = 12, waitMs = 10_000) {
  const total = lib.limitMs(ctx, "ci_min");
  const end = ctx.io.now() + total;
  for (let none = 0; ; ) {
    const limit = end - ctx.io.now();
    if (limit <= 0) return `PR checks did not finish within ${lib.minutes(total)}`;
    const watch = gh(ctx, ["pr", "checks", branch, "--watch"], { stdio: ctx.io.stdio, limit });
    if (watch.status === 0) return null;
    const probe = gh(ctx, ["pr", "checks", branch]);
    const pending = probe.status === 8; // gh: checks are pending
    if (!pending && !/no checks reported/i.test(`${probe.stdout}${probe.stderr}`))
      return "PR checks failed";
    if (!pending && ++none >= tries) return "PR checks failed: GitHub reports none";
    ctx.io.out(
      `checks ${pending ? "still pending" : "not reported yet"} on ${branch}; retrying in ${waitMs / 1000}s`,
    );
    await ctx.io.sleep(waitMs);
  }
}

/** Back to main, at what is merged on origin. */
export function toMergedMain(ctx) {
  gitOut(ctx, ["checkout", "-q", "main"]);
  gitOut(ctx, ["fetch", "-q", "origin", "main"]);
  gitOut(ctx, ["reset", "-q", "--keep", "origin/main"]);
}

/**
 * The branch's PR was merged outside the runner: record that, instead of opening a second PR.
 * Fails if the branch has changes that are not in the merged PR (m.ignore: files that may).
 */
export function alreadyMerged(ctx, m, num, head) {
  const known = () => git(ctx, ["cat-file", "-e", `${head}^{commit}`]).status === 0;
  if (!known()) git(ctx, ["fetch", "-q", "origin", `refs/pull/${num}/head`]);
  if (!known()) fail(`${m.label}: PR ${num} is merged, but its last commit could not be fetched`);
  const later = diffNames(ctx, `${head}...${m.branch}`);
  const lost = later.filter((f) => !matchList(f, m.ignore ?? []));
  if (lost.length)
    fail(
      `${m.label}: PR ${num} of ${m.branch} is already merged, but the branch has later changes ` +
        `that are not in it: ${lost.join(", ")}. Move them to a new branch; nothing was pushed`,
    );
  toMergedMain(ctx);
  m.merged?.();
  const left = later.length ? ` (not in it: ${later.join(", ")})` : "";
  ctx.io.out(`${m.label}: PR ${num} was already merged; recorded${left}`);
}

/** The branch's PR: {open: number} or {merged: number, head: commit}; {} without one. */
export function findPr(ctx, branch) {
  const jq =
    '(select(.state == "OPEN") | .number), ' +
    '(select(.state == "MERGED") | "merged \\(.number) \\(.headRefOid)")';
  const view = gh(ctx, ["pr", "view", branch, "--json", "number,state,headRefOid", "--jq", jq]);
  const found = view.status === 0 ? view.stdout.trim() : "";
  const done = /^merged (\d+) ([0-9a-f]{40})$/.exec(found);
  if (done) return { merged: done[1], head: done[2] };
  return found ? { open: found } : {};
}

/** Push the branch and open its PR, or update PR `num`; returns the number ("" if unknown). */
export function openPr(ctx, m, num) {
  const push = git(ctx, ["push", "-u", "origin", m.branch]);
  if (push.status !== 0) fail(`git push failed: ${push.stderr.trim()}`);
  const dir = mkdtempSync(join(tmpdir(), "task-pr-"));
  const bodyFile = join(dir, "body.md");
  writeFileSync(bodyFile, m.body);
  const head = ["--title", m.title, "--body-file", bodyFile];
  const pr = num
    ? gh(ctx, ["pr", "edit", m.branch, ...head])
    : gh(ctx, ["pr", "create", "--base", "main", "--head", m.branch, ...head]);
  rmSync(dir, { recursive: true, force: true });
  if (pr.status !== 0) fail(`gh pr ${num ? "edit" : "create"} failed: ${pr.stderr.trim()}`);
  const known = num || (/\/pull\/(\d+)/.exec(pr.stdout)?.[1] ?? "");
  ctx.io.out(`${m.label}: PR ${known || "?"} is up; waiting for checks`);
  return known;
}

/** public-check range -> owner's y -> PR text check -> merged already? -> push -> gh -> checks -> y -> merge. */
export async function mergeFlow(ctx, m) {
  if (!publicCheck(ctx, ["--range", `main..${m.branch}`, "--branch", m.branch]))
    fail(`${m.label}: public-check failed on main..${m.branch}; nothing was pushed`);
  if (!m.approved) {
    const a = await askGate(ctx, m.label, "merge", m.branch);
    if (a.answer === "q") throw new Stop(0, `${m.label}: waiting at the merge gate`);
    m.decide?.(a.answer === "y" ? "approved" : "rejected", a.reason);
    if (a.answer !== "y") throw new Stop(0, `${m.label}: merge rejected; nothing was pushed`);
  }
  if (!publicCheck(ctx, ["--stdin", "--label", "pr-text"], `${m.title}\n\n${m.body}`))
    fail(
      `${m.label}: the PR title or body failed public-check; nothing was pushed, gh was not called`,
    );
  const found = findPr(ctx, m.branch);
  if (found.merged) return alreadyMerged(ctx, m, found.merged, found.head);
  const num = openPr(ctx, m, found.open ?? "");
  const unchecked = await watchChecks(ctx, m.branch);
  if (unchecked) fail(`${m.label}: ${unchecked}; not merging`);
  if (ctx.runner.ultrareview_modules.includes(String(m.module).split("/")[0]))
    ctx.io.out(
      `Module ${m.module} is on the ultrareview list. Run it yourself before merging ` +
        `(free runs, then usage credits):\n  claude ultrareview ${num || "<PR number>"}`,
    );
  const yes = ((await ctx.io.ask(`Merge ${m.label} (squash) now? [y/N] `)) ?? "").trim();
  if (!/^y(es)?$/i.test(yes))
    throw new Stop(0, `${m.label}: not merged; run pnpm task to continue`);
  const mg = gh(ctx, ["pr", "merge", num || m.branch, "--squash", "--delete-branch"]);
  if (mg.status !== 0) fail(`gh pr merge failed: ${mg.stderr.trim()}`);
  toMergedMain(ctx);
  m.merged?.();
  ctx.io.out(`${m.label}: merged`);
}

// ---- commands -----------------------------------------------------------------------------
/** Owner-only files that the task branch changes against main. */
function ownerOnlyChanges(ctx, task) {
  if (!branchHead(ctx, task.branch)) return [];
  return diffNames(ctx, `main...${task.branch}`).filter((f) =>
    matchList(f, ctx.runner.owner_only_globs),
  );
}

export async function next(ctx) {
  const all = tasks(ctx);
  const state = loadState(ctx);
  const ready = (t) => !lib.waitsFor(t, state).length;
  let task = ctx.opts.id
    ? all.find((t) => t.id === ctx.opts.id)
    : all.find((t) => state[t.id]?.phase !== "merged" && ready(t));
  if (ctx.opts.id && !task) throw new Stop(2, `no task ${ctx.opts.id} in docs/tasks/`);
  if (!task) return ctx.io.out("no open tasks");
  if (!ready(task))
    throw new Stop(2, `${task.id} waits for ${lib.waitsFor(task, state).join(", ")} (depends_on)`);
  if (ctx.opts.auto && !ctx.opts.id) throw new Stop(2, "--auto works on one task: add --id T###");
  if (ctx.opts.dryRun) return dryRun(ctx, task);
  if (!ctx.loop)
    ctx.io.out(
      ctx.opts.auto
        ? "This run asks no questions; what needs you is in: pnpm task inbox"
        : "This run asks you at every gate. For a run without questions, add --auto.",
    );
  const release = lock(ctx);
  let at = "-";
  try {
    keepGates(ctx);
    if (ctx.opts.auto) await auto.prepareAuto(ctx, task);
    for (;;) {
      task = reload(ctx, task);
      const st = taskState(ctx, task);
      at = st.phase;
      if (st.blocked) fail(`${task.id} is blocked: ${st.blocked}`);
      if (st.phase === "merged") return ctx.io.out(`${task.id}: merged`);
      checkScope(ctx, task);
      const owned = ownerOnlyChanges(ctx, task);
      if (owned.length)
        fail(
          `${task.id}: the task branch changes owner-only files: ${owned.join(", ")}. ` +
            "Land them on main in their own PR and drop them from the branch.",
        );
      if (ctx.opts.auto) auto.stopForOwner(ctx, task);
      const missing = lib.missingGates(steps(ctx, task), st.phase, st.gates);
      if (missing === null || missing.length) {
        const why =
          missing === null
            ? `phase ${st.phase} is not a step of ${task.type}:${task.risk}`
            : `no approval for the ${missing.join(", ")} gate`;
        update(ctx, task, (t) => {
          t.blocked = why;
        });
        fail(`${task.id}: ${why}. Move it back with: pnpm task unblock ${task.id} <phase>`);
      }
      const gate = lib.gateName(st.phase);

      if (gate) await gateStep(ctx, task, gate);
      else await phaseStep(ctx, task, st.phase);
      if (ctx.opts.once) return;
      lib.stopIfAsked(ctx);
    }
  } catch (e) {
    const kind = e instanceof Stop ? ({ 0: "waiting", 3: "paused" }[e.code] ?? "stopped") : "error";
    logStop(ctx, task, at, kind, e.message);
    throw e;
  } finally {
    release();
  }
}

/** Print what next would do; read-only (no branch, lock, state or runs file). */
function dryRun(ctx, task) {
  const st = taskState(ctx, task);
  const note = (s) => ctx.io.err(`dry-run: ${s}`);
  note(
    `${task.id} (${task.type}, ${task.risk}) phase ${st.phase}; steps ${steps(ctx, task).join(" ")}`,
  );
  note(
    `branch ${task.branch}${branchHead(ctx, task.branch) ? "" : " (would be created from main)"}`,
  );
  const d = lib.usageDecision(lib.planUsage(ctx), ctx.runner.usage, ctx.io.now());
  if (d.wait) note(`plan usage ${d.which} at ${d.pct}%: would wait until ${iso(d.until)}`);
  const gate = lib.gateName(st.phase);
  if (st.blocked) note(`blocked: ${st.blocked}`);
  if (st.phase === "merged") ctx.io.out(`${task.id}: merged`);
  else if (gate)
    ctx.io.out(`${task.id}: would ask: Approve ${gate} for ${task.id}? [y/N/d(iff)/q]`);
  else {
    const s = lib.phaseSession(ctx.roles, task, st.phase, { auto: ctx.opts.auto });
    ctx.io.out(lib.formatCommand(s.env, ctx.bins.claude, s.args));
  }
}

function status(ctx) {
  const state = loadState(ctx);
  const rows = [["id", "type", "risk", "phase", "gates", "last run"]];
  const notes = [];
  for (const t of tasks(ctx)) {
    const st = { ...fresh(ctx, t), ...state[t.id] };
    const gates = steps(ctx, t)
      .map(lib.gateName)
      .filter(Boolean)
      .map((g) => `${g}:${st.gates[g] ? "ok" : "-"}`);
    const lr = st.last_run;
    rows.push([
      t.id,
      t.type,
      t.risk,
      st.blocked ? `BLOCKED ${st.phase}` : st.phase,
      gates.join(" "),
      lr ? `${lr.phase} ${lr.outcome} ${lr.at}` : "-",
    ]);
    if (st.blocked) notes.push(`${t.id}: ${st.blocked}`);
  }
  const w = rows[0].map((_, i) => Math.max(...rows.map((r) => r[i].length)));
  for (const r of rows)
    ctx.io.out(
      r
        .map((c, i) => c.padEnd(w[i]))
        .join("  ")
        .trimEnd(),
    );
  for (const n of notes) ctx.io.out(n);
}

function findTask(ctx, id) {
  const t = tasks(ctx).find((x) => x.id === id);
  if (!t) throw new Stop(2, `no task ${id}`);
  return t;
}

function approveCmd(ctx, [id, gate, ...reason], decision) {
  if (!id || !gate) throw new Stop(2, USAGE);
  const task = findTask(ctx, id);
  const all = steps(ctx, task);
  const at = all.indexOf(`[${gate}]`);
  if (at < 0) throw new Stop(2, `${id} has no ${gate} gate (steps: ${all.join(" ")})`);
  const phase = taskState(ctx, task).phase;
  if (phase !== `[${gate}]` && phase !== all[at - 1])
    throw new Stop(2, `${id} is at ${phase}, not at the ${gate} gate`);
  decide(ctx, task, gate, decision, reason.join(" "));
}

export function unblock(ctx, [id, phase]) {
  const task = findTask(ctx, id ?? "");
  if (phase && !steps(ctx, task).includes(phase))
    throw new Stop(2, `${phase} is not a step of ${id}`);
  const accepted = acceptScope(ctx, task);
  if (accepted) ctx.io.out(`${id}: accepted the task file's new settings: ${accepted}`);
  update(ctx, task, (t) => {
    delete t.blocked;
    t.review_loops = 0;
    t.restarts = {};
    delete t.timeouts;
    delete t.why;
    if (t.auto) {
      const { asked = [], waiting = [], disputed, checked, loosened } = t.auto;
      // counters start again
      t.auto = { asked: uniq([...asked, ...waiting]), disputed, checked, loosened };
    }
    if (phase && phase !== t.phase) delete t.phase_base;
    if (phase) t.phase = phase;
  });
  ctx.io.out(`${id}: unblocked at ${taskState(ctx, task).phase}`);
}

async function interactive(ctx, args, env) {
  const release = lock(ctx);
  try {
    const r = await session(ctx, {
      args,
      env: { FINANCE_TASK: "", FINANCE_PHASE: "", ...env },
      mode: "interactive",
    });
    if (r.code !== 0) fail(`claude exited with ${r.code}`);
  } finally {
    release();
  }
}

function newTask(ctx, words) {
  const title = words.join(" ").trim();
  if (!title) throw new Stop(2, USAGE);
  if (!publicCheck(ctx, ["--stdin", "--label", "task-title"], title))
    fail("the title failed public-check; describe what the app should do, generically");
  const args = lib.claudeArgs({ rc: true, name: "new-task", prompt: `/new-task ${title}` });
  return interactive(ctx, args, { FINANCE_PHASE: "new", FINANCE_ROLE: "" });
}

function roleCmd(ctx, [role]) {
  const cfg = ctx.roles.roles[role ?? ""];
  if (!cfg) throw new Stop(2, `unknown role; one of: ${Object.keys(ctx.roles.roles).join(", ")}`);
  const args = lib.claudeArgs({
    agent: cfg.agent,
    roleFile: `.claude/roles/${role}.md`,
    rc: true,
    name: role,
    effort: cfg.effort,
  });
  return interactive(ctx, args, { FINANCE_ROLE: role });
}

async function smoke(ctx) {
  const release = lock(ctx);
  try {
    if (!ctx.opts.noWait) await usageOk(ctx);
    let bad = 0;
    for (const [role, cfg] of Object.entries(ctx.roles.roles)) {
      const expected = `SMOKE-OK ${role} ${cfg.model} ${cfg.effort}`;
      const args = lib.claudeArgs({
        agent: cfg.agent,
        roleFile: `.claude/roles/${role}.md`,
        effort: cfg.effort,
        headless: true,
        maxTurns: ctx.runner.smoke_max_turns,
        prompt: "/smoke",
      });
      const env = { FINANCE_TASK: "", FINANCE_PHASE: "smoke", FINANCE_ROLE: role };
      const r = await session(ctx, { args, env, mode: "headless", label: `smoke-${role}` });
      const got = (r.text ?? "").trim().split("\n").at(-1)?.trim() ?? "";
      if (got === expected) ctx.io.out(`OK        ${expected}`);
      else {
        bad++;
        ctx.io.out(`MISMATCH  expected "${expected}", got "${got}"${r.isError ? " (error)" : ""}`);
      }
    }
    if (bad) fail(`smoke: ${bad} mismatch(es)`);
  } finally {
    release();
  }
}
/** A branch name that has had a PR (any state) or exists on origin is not reused. */
/** `name`, or the first of name-2, name-3 ... that is free; also not a local branch. */
export function unusedBranch(ctx, name) {
  let branch = name;
  for (let n = 2; branchHead(ctx, branch) || branchUsed(ctx, branch); n++) branch = `${name}-${n}`;
  return branch;
}

function branchUsed(ctx, branch) {
  const prs = gh(ctx, [
    "pr",
    "list",
    "--head",
    branch,
    "--state",
    "all",
    "--json",
    "number",
    "--jq",
    "length",
  ]);
  if (prs.status !== 0) fail(`gh pr list failed: ${prs.stderr.trim()}`);
  if (Number(prs.stdout.trim() || 0) > 0) return true;
  return git(ctx, ["ls-remote", "--exit-code", "--heads", "origin", branch]).status === 0;
}

export async function facts(ctx, ids = []) {
  // Facts are read from main, the branch the facts session starts from, so the id check,
  // the due check and the session all see the same data/facts.json.
  const release = lock(ctx);
  try {
    const dirty = dirtyFiles(ctx);
    if (dirty.length)
      fail(`the working tree is not clean; commit or stash first: ${dirty.join(", ")}`);
    if (ctx.opts.auto) {
      auto.openBox(ctx);
      if (gitOut(ctx, ["branch", "--show-current"]) !== "main")
        gitOut(ctx, ["checkout", "-q", "main"]);
      auto.newestMain(ctx);
    }
    const from = gitOut(ctx, ["branch", "--show-current"]);
    if (from !== "main") gitOut(ctx, ["checkout", "-q", "main"]);
    if (ids.length) {
      const known = new Set(
        (readJson(join(ctx.root, "data", "facts.json"), { facts: [] }).facts ?? []).map(
          (f) => f.id,
        ),
      );
      for (const a of ids) {
        const taxFile = /^data\/tax\/\d{4}\.json$/.test(a) && existsSync(join(ctx.root, a));
        if (taxFile || known.has(a)) continue;
        const elsewhere =
          from && from !== "main" ? ` (on main; it may exist only on ${from}: merge it first)` : "";
        throw new Stop(2, `unknown fact id or tax file: ${a}${elsewhere}\n${USAGE}`);
      }
    }
    if (ctx.opts.auto) return await autoFacts(ctx, ids.length ? ids : dueFacts(ctx));
    if (!ids.length) {
      const due = run(ctx, process.execPath, [join(SCRIPTS, "..", "src", "facts", "due-main.ts")]);
      if (due.status !== 0) fail(`facts:due failed: ${due.stderr.trim()}`);
      ctx.io.out(due.stdout.trim());
      if (/none due/.test(due.stdout)) return;
    }
    const title = ids.length ? "Re-verify facts" : "Update due facts";
    const date = iso(ctx.io.now()).slice(0, 10);
    let branch = `facts/${date}`;
    for (let n = 2; branchUsed(ctx, branch); n++) branch = `facts/${date}-${n}`;
    preflight(ctx, branch);
    await usageOk(ctx);
    const args = lib.claudeArgs({
      name: `facts-${date}`,
      headless: true,
      maxTurns: ctx.runner.facts_max_turns,
      permissionMode: ctx.runner.facts_permission_mode,
      prompt: ids.length ? `/reverify-facts ${ids.join(" ")}` : "/reverify-facts --due",
    });
    const env = { FINANCE_TASK: "", FINANCE_PHASE: "facts", FINANCE_ROLE: "" };
    const r = await session(ctx, { args, env, mode: "headless", label: `facts-${date}` });
    if (r.isError)
      fail(`the facts session ${r.timedOut ? `was ${r.subtype}` : "failed"} (${r.log})`);
    const changed = dirtyFiles(ctx);
    const outside = changed.filter((f) => !matchList(f, ctx.runner.facts_write));
    if (outside.length)
      fail(`the facts session changed other files; nothing staged: ${outside.join(", ")}`);
    if (!changed.length) return ctx.io.out("facts: no changes");
    gitOut(ctx, ["add", "-A", "--", ...changed]);
    if (!publicCheck(ctx, ["--staged"])) fail("public-check failed on the staged fact changes");
    gitOut(ctx, ["commit", "-q", "-m", title]);
    const list = changed.map((f) => `- ${f}`).join("\n");
    await mergeFlow(ctx, {
      label: branch,
      branch,
      module: "data",
      title,
      body: `${ids.length ? "Re-verified the named facts" : "Re-verified the facts that were due"}; sources are in docs/facts-log.md.\n\n${list}\n`,
    });
  } finally {
    release();
  }
}

function keepGatesCmd(ctx) {
  const { kept, gone } = keepGates(ctx);
  ctx.io.out(`gate commits: ${kept} newly kept${gone ? `, ${gone} no longer exist` : ""}`);
}

/** pnpm check as an unattended run does it: a session's code in the box, the two scans outside. */
function boxCmd(ctx) {
  auto.openBox(ctx);
  ctx.io.out("the box works; running pnpm check in it");
  const why = pnpmProblem(ctx, ["check"], "pnpm check");
  if (why) fail(`in the box: ${why}`);
  ctx.io.out("pnpm check passed in the box");
}

async function approveSkill(ctx, [name]) {
  if (!/^[a-z0-9][a-z0-9-]{0,63}$/.test(name ?? "")) throw new Stop(2, USAGE);
  const src = join(ctx.root, ".claude", "skill-drafts", name);
  const dest = join(ctx.root, ".claude", "skills", name);
  if (!existsSync(src)) fail(`no draft .claude/skill-drafts/${name}/`);
  if (existsSync(dest)) fail(`.claude/skills/${name}/ already exists`);
  const files = readdirSync(src, { recursive: true, withFileTypes: true }).filter((e) =>
    e.isFile(),
  );
  const text = files
    .map((e) => join(e.parentPath, e.name))
    .map((p) => `--- ${p.slice(ctx.root.length + 1)}\n${readFileSync(p, "utf8")}`)
    .join("\n");
  ctx.io.out(text);
  if (!publicCheck(ctx, ["--stdin", "--label", "skill-draft"], text))
    fail("the draft failed public-check");
  if (gitOut(ctx, ["diff", "--cached", "--name-only"]))
    fail("other changes are staged; commit them first");
  const a = (
    (await ctx.io.ask(`Move ${name} into .claude/skills/ and commit? [y/N] `)) ?? ""
  ).trim();
  if (!/^y(es)?$/i.test(a)) return ctx.io.out("not moved");
  const tracked = gitOut(ctx, ["ls-files", "--", `.claude/skill-drafts/${name}`]);
  renameSync(src, dest);
  gitOut(ctx, [
    "add",
    "-A",
    "--",
    `.claude/skills/${name}`,
    ...(tracked ? [`.claude/skill-drafts/${name}`] : []),
  ]);
  if (!publicCheck(ctx, ["--staged"]))
    fail("public-check failed on the staged skill; it is staged, not committed");
  gitOut(ctx, ["commit", "-q", "-m", `Add skill ${name}`]);
  ctx.io.out(`added .claude/skills/${name}/`);
}

// ---- entry --------------------------------------------------------------------------------

/** Run one command. io: {cwd, env, now, sleep, ask, out, err, stdio, childStderr, pauseInput}. */
export async function main(argv, io = realIO()) {
  try {
    const { cmd, pos, opts } = parseArgs(argv);
    const ctx = queueContext(context(io, opts), cmd);
    const commands = {
      auto: () => autoLoop(ctx),
      inbox: () => inboxCmd(ctx),
      answer: () => answerCmd(ctx, pos),
      stop: () => stopCmd(ctx),
      next: () => next(ctx),
      status: () => status(ctx),
      approve: () => approveCmd(ctx, pos, "approved"),
      reject: () => approveCmd(ctx, pos, "rejected"),
      unblock: () => unblock(ctx, pos),
      new: () => newTask(ctx, pos),
      role: () => roleCmd(ctx, pos),
      facts: () => facts(ctx, pos),
      plan: () => planTasks(ctx),
      "keep-gates": () => keepGatesCmd(ctx),
      smoke: () => smoke(ctx),
      box: () => boxCmd(ctx),
      "approve-skill": () => approveSkill(ctx, pos),
    };
    if (!Object.hasOwn(commands, cmd)) throw new Stop(2, `unknown command ${cmd}\n${USAGE}`);
    await commands[cmd]();
    return 0;
  } catch (e) {
    if (!(e instanceof Stop)) {
      io.err(`task: ${e.message}`);
      return 1;
    }
    if (e.message) (e.code === 0 ? io.out : io.err)(e.message);
    return e.code;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  process.exit(await main(process.argv.slice(2)));
