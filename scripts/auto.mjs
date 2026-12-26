// The unattended run of one task (pnpm task next --auto --id T###): what takes the place of the
// owner's "y". A gate passes by fixed rules plus a reviewer session that answers a fixed checklist
// (scripts/gates.mjs); a no sends the task back with the reasons, at most runner.auto.rounds_max
// times. A decision that is reserved for the owner, and anything the rules do not cover, sets the
// task aside with one question. Checks that run a session's code run in a box (scripts/box.mjs).
// Everything is written to .claude/state: approvals.log (every decision, "automatic: ..."),
// inbox.log (questions, decisions taken, follow-ups, checks by hand). Text from GitHub is never
// given to claude, except names of files that exist in the repository, and the line and rule id of a
// code scanning alert.

import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { matchList } from "../.claude/hooks/lib.mjs";
import { boxProblem } from "./box.mjs";
import { checklistText, judge, loadChecklists, ownerLines } from "./gates.mjs";
import { factLines, overdueFor, specFacts } from "./facts.mjs";
import * as lib from "./task-lib.mjs";
import {
  branchHead,
  diffNames,
  dirtyFiles,
  fail,
  fetchMain,
  gh,
  git,
  gitOut,
} from "./task-lib.mjs";
import { inbox, oneLine, pnpmProblem, preflight, publicCheck, session } from "./task-lib.mjs";
import { steps, Stop, taskState, uniq, update, usageOk } from "./task-lib.mjs";
import * as runner from "./task.mjs";

const auto = (ctx, task) => taskState(ctx, task).auto ?? {};
const setAuto = (ctx, task, change) =>
  update(ctx, task, (t) => {
    t.auto = { ...t.auto, ...change };
  });
const show = (ctx, rev, file) => {
  const r = git(ctx, ["show", `${rev}:${file}`]);
  return r.status === 0 ? r.stdout : "";
};
const planFile = (task) => `docs/tasks/${task.id}-plan.md`;

/**
 * Before the first step: the checklists are usable, the box works, main is the newest one, and the
 * overdue facts that the task relies on are checked.
 */
export async function prepareAuto(ctx, task) {
  if (task.allowDeps)
    throw new Stop(
      2,
      `${task.id} has allow_deps: true, which is reserved for you; run it without --auto`,
    );
  try {
    ctx.checklists = loadChecklists(ctx.root, ctx.runner.auto.checklist_max);
  } catch (e) {
    throw new Stop(2, e.message);
  }
  openBox(ctx);
  if (branchHead(ctx, task.branch)) return;
  newestMain(ctx);
  await overdueFor(ctx, task);
}

/** From here on the runner's checks run in the box; fails if it does not work on this machine. */
export function openBox(ctx) {
  const { env, boxEnv } = ctx.io;
  ctx.box = { bwrap: ctx.bins.bwrap, root: ctx.root, env, extraEnv: boxEnv };
  const why = boxProblem(ctx.box);
  if (why) fail(`the box for checks does not work here (${why}); an unattended run needs it`);
}

/** Local main at origin's main (never rewritten: it only moves forward). */
export function newestMain(ctx) {
  const onMain = gitOut(ctx, ["branch", "--show-current"]) === "main";
  const r = onMain
    ? git(ctx, ["merge", "-q", "--ff-only", fetchMain(ctx)])
    : git(ctx, ["fetch", "-q", "origin", "main:main"]);
  if (r.status !== 0)
    fail(`main cannot move forward to origin's main: ${r.stderr.trim().split("\n")[0]}`);
}

// ---- what is reserved for the owner --------------------------------------------------------

/** Set the task aside with one question. keys: what `unblock` marks as answered. */
export function setAside(ctx, task, question, keys = [question]) {
  const q = oneLine(question, 1500);
  update(ctx, task, (t) => {
    t.blocked = `waiting for you: ${q}`;
    t.auto = { ...t.auto, waiting: keys.map((k) => oneLine(k, 1500)) };
  });
  inbox(ctx, task, "question", q);
  fail(
    `${task.id} is set aside: ${q}\nTo go on with the recommended answer: pnpm task unblock ` +
      `${task.id} (name a phase after it to start again from there), then the same command again`,
  );
}

const adrText = (l) => l.trim() !== "";
/**
 * The lines that a change adds to an accepted ADR, when it only adds a few and the decision stays as
 * it is (the owner allowed this on 2026-12-26); else null. Nothing may be removed or changed, the
 * lines before the first section and the status, decision and amendment sections stay the same, and
 * no heading or status is added.
 */
export function adrAddition(was, now, max) {
  const [a, b] = [was, now].map((t) => t.split(/\r?\n/));
  const fixed = (lines) => {
    const parts = [[]];
    for (const l of lines) /^## /.test(l) ? parts.push([l]) : parts.at(-1).push(l);
    const kept = parts.filter((p, i) => !i || /^## +(?:status|decision|amend)/i.test(p[0]));
    return kept.map((p) => p.filter(adrText).join("\n")).join("\n\n");
  };
  if (fixed(a) !== fixed(b)) return null;
  const left = a.filter(adrText);
  const added = b.filter(adrText).filter((l) => (l === left[0] ? (left.shift(), false) : true));
  const bad = added.some((l) => /^\s*#/.test(l) || /^\W*status\b/i.test(l));
  return left.length || bad || !added.length || added.length > max ? null : added;
}
const addition = (ctx, base, rev, f) =>
  adrAddition(show(ctx, base, f), show(ctx, rev, f), ctx.runner.auto.adr_added_lines_max);
/** "<file>: <added lines>" for each accepted ADR that the branch adds a little to. */
function adrAdditions(ctx, task) {
  const base = gitOut(ctx, ["merge-base", "main", task.branch]);
  return diffNames(ctx, `main...${task.branch}`, "--", "docs/adr").flatMap((f) => {
    const added = show(ctx, base, f) ? addition(ctx, base, task.branch, f) : null;
    return added ? [`${f}: ${added.join(" ")}`] : [];
  });
}

/** Changed files that only the owner may decide on, each with its content's id. */
function reservedFiles(ctx, task) {
  const base = gitOut(ctx, ["merge-base", "main", task.branch]);
  const accepted = (f) =>
    /^docs\/adr\/\d{4}-.+\.md$/.test(f) && /status\W+accepted/i.test(show(ctx, base, f));
  const pkg = (rev) => {
    try {
      return JSON.parse(show(ctx, rev, "package.json"));
    } catch {
      return {};
    }
  };
  return diffNames(ctx, `main...${task.branch}`)
    .filter(
      (f) =>
        matchList(f, ctx.runner.auto.owner_globs) ||
        (accepted(f) && !addition(ctx, base, task.branch, f)) ||
        (f === "package.json" && lib.packageProblem(pkg(base), pkg(task.branch))),
    )
    .map((f) => {
      const id = git(ctx, ["rev-parse", "--short", `${task.branch}:${f}`]);
      return `${f} (${id.status === 0 ? id.stdout.trim() : "deleted"})`;
    });
}

/** Set the task aside if it changes a reserved file or asks the owner something new. */
export function stopForOwner(ctx, task) {
  if (!branchHead(ctx, task.branch)) return;
  const asked = auto(ctx, task).asked ?? [];
  const texts = [task.file, planFile(task)].map((f) => show(ctx, task.branch, f)).join("\n");
  const fresh = (all) => uniq(all.map((l) => oneLine(l, 1500))).filter((l) => !asked.includes(l));
  const lines = fresh(ownerLines(texts));
  const files = fresh(reservedFiles(ctx, task));
  const question = [
    ...lines,
    ...(files.length ? [`Is the change to ${files.join(", ")} right? These files are yours.`] : []),
  ].join(" / ");
  if (question) setAside(ctx, task, question, [...lines, ...files]);
}

// ---- the reviewer --------------------------------------------------------------------------

/** One session, tried again after a usage limit that says when it ends. */
export async function autoSession(ctx, s, env, label) {
  for (let n = 0; ; n++) {
    await usageOk(ctx);
    const r = await session(ctx, {
      ...s,
      env: { ...runner.sessionEnv(s, env), ...env.more },
      label,
    });
    const margin = ctx.runner.usage.reset_margin_s;
    const limit = r.isError ? lib.limitReset(r.text, ctx.io.now(), margin) : null;
    if (!limit?.until || n >= ctx.runner.usage_retries_max) return r;
    await lib.pause(ctx, limit.until, `${label} hit a usage limit`);
  }
}

/** The reviewer's judgement of one checklist (gates.mjs judge()); asked twice if it is unusable. */
async function review(ctx, task, gate, facts) {
  const items = ctx.checklists[gate];
  const asked = auto(ctx, task).asked ?? [];
  const evidence = [
    `Checked by the runner at commit ${gitOut(ctx, ["rev-parse", "--short=12", "HEAD"])}:`,
    ...facts.map((f) => `- ${f}`),
    ...asked.map(
      (a) => `- the owner has read this and let the task go on, so it is no reason for a no: ${a}`,
    ),
  ].join("\n");
  const s = lib.phaseSession(ctx.roles, task, "gate", { auto: true, gate });
  for (let n = 1; n <= 2; n++) {
    ctx.io.out(`${task.id}: ${gate} checklist -> reviewer${n > 1 ? " (asked again)" : ""}`);
    const env = { evidence, more: { FINANCE_CHECKLIST: checklistText(items) } };
    const r = await autoSession(ctx, s, env, `${task.id}-gate-${gate}`);
    const dirty = dirtyFiles(ctx);
    if (dirty.length)
      fail(`${task.id}: the gate reviewer left changes: ${dirty.join(", ")} (${r.log})`);
    const j = r.isError ? null : judge(items, r.review, r.verdict);
    if (j && !j.unusable) return j;
  }
  return fail(`${task.id}: the ${gate} reviewer gave no usable answer twice (see .claude/runs/)`);
}

/**
 * Whether two readings of one fact say the same in other words, by a fixed checklist. Used only when
 * code has found the numbers and all other fields equal (facts.mjs). No usable answer is a no.
 */
export async function sameMeaning(ctx, key, one, two) {
  ctx.checklists ??= loadChecklists(ctx.root, ctx.runner.auto.checklist_max);
  const items = ctx.checklists.fact;
  const quote = (t) => t.replace(/^/gm, "  > ");
  const evidence = `Fact ${key}\n\nText 1:\n${quote(one)}\n\nText 2:\n${quote(two)}`;
  const s = lib.phaseSession(ctx.roles, { id: "facts" }, "fact", { auto: true });
  const more = { FINANCE_CHECKLIST: checklistText(items), FINANCE_TASK: "", FINANCE_PHASE: "gate" };
  for (let n = 1; n <= 2; n++) {
    ctx.io.out(`facts: ${key}: do both checks mean the same? -> reviewer`);
    const r = await autoSession(ctx, s, { evidence, more }, "facts-compare");
    if (dirtyFiles(ctx).length) fail(`facts: the reviewer left changes (${r.log})`);
    const j = r.isError ? null : judge(items, r.review, r.verdict);
    if (j && !j.unusable) return j.pass;
  }
  return false;
}

/** Text blocks of "- [ ] ..." items: the line and its indented lines, spaces reduced. */
function criteria(text) {
  const out = [];
  for (const l of text.split("\n")) {
    if (/^\s*[-*] \[[ xX]\] /.test(l)) out.push(l.replace(/^\s*[-*] \[[ xX]\] /, ""));
    else if (out.length && /^\s+\S/.test(l)) out[out.length - 1] += ` ${l}`;
    else if (l.trim()) out.push("");
  }
  return out.map((c) => c.replace(/\s+/g, " ").trim()).filter(Boolean);
}
const titles = (text) =>
  [...text.matchAll(/\b(?:it|test)(?:\.\w+)*\(\s*(["'`])((?:\\.|(?!\1).)+)\1/g)].map((m) => m[2]);

/**
 * Approved criteria and tests that the branch removed or changed, against main and against what a
 * gate of this task approved before.
 */
export function loosened(ctx, task) {
  const passed = Object.values(taskState(ctx, task).passed ?? {});
  const known = passed.filter((c) => git(ctx, ["cat-file", "-e", `${c}^{commit}`]).status === 0);
  const out = [];
  for (const base of uniq([gitOut(ctx, ["merge-base", "main", "HEAD"]), ...known]))
    for (const f of diffNames(ctx, base, "HEAD")) {
      const was = show(ctx, base, f);
      if (!was) continue;
      const now = show(ctx, "HEAD", f);
      if (f.endsWith("/SPEC.md")) {
        const left = new Set(criteria(now));
        for (const c of criteria(was))
          if (!left.has(c)) out.push(`criterion gone or changed in ${f}: ${oneLine(c, 200)}`);
      } else if (matchList(f, ctx.runner.frozen_test_globs)) {
        const left = new Set(titles(now));
        const gone = titles(was).filter((t) => !left.has(t));
        const n = git(ctx, ["diff", "--numstat", base, "HEAD", "--", f]).stdout.split("\t")[1];
        if (gone.length) out.push(`tests gone from ${f}: ${oneLine(gone.join("; "), 400)}`);
        if (n !== "0") out.push(`approved test file ${f}: ${n} lines removed or changed`);
      }
    }
  return uniq(out);
}

/** What the runner knows for a gate's checklist, one line each. */
export function gateFacts(ctx, task, gate, loose) {
  const st = taskState(ctx, task);
  const facts = [
    loose.length
      ? `approved criteria and tests that were removed or changed:\n  ${loose.slice(0, 60).join("\n  ")}`
      : "approved criteria and tests that were removed or changed: none",
  ];
  if (st.proof) facts.push(st.proof);
  if (gate === "spec") facts.push(...factLines(st));
  if (gate === "plan") {
    const work = lib.phaseSession(ctx.roles, task, "implement").role;
    const role = ctx.roles.roles[work];
    const paths = role.write_from_task_paths ? (st.scope?.paths ?? []) : [];
    facts.push(`the coding role (${work}) may write: ${[...role.write, ...paths].join(", ")}`);
  }
  if (gate === "merge") {
    const ignore = afterReview(ctx, task);
    const last = Object.values(st.verdict_commits ?? {}).at(-1);
    const files = diffNames(ctx, "main...HEAD");
    const outside = files.filter((f) => !f.startsWith(`src/${task.module}/`));
    const later = last ? diffNames(ctx, last, "HEAD").filter((f) => matchList(f, ignore)) : files;
    facts.push(`pnpm check: passed`);
    facts.push(`changed files outside src/${task.module}/: ${outside.join(", ") || "none"}`);
    facts.push(`files changed after the reviews: ${later.join(", ") || "none"}`);
    for (const l of adrAdditions(ctx, task))
      facts.push(
        `small addition to an accepted ADR, which the owner allows only when it leaves the decision as it is; ` +
          `write an OWNER: line if it changes what was decided: ${l}`,
      );
    for (const [phase, text] of Object.entries(st.findings ?? {}))
      facts.push(`the ${phase} session's reply, with its findings:\n${text.slice(0, 20_000)}`);
  }
  return facts;
}

/** A gate without the owner. True when it passed; else the task was sent back. */
export async function autoGate(ctx, task, gate) {
  preflight(ctx, task.branch);
  const repair = gate === "spec" ? await specFacts(ctx, task) : null;
  if (repair) {
    sendBack(ctx, task, gate, ["spec"], repair, "fact step");
    return false;
  }
  const loose = loosened(ctx, task);
  const j = await review(ctx, task, gate, gateFacts(ctx, task, gate, loose));
  for (const m of j.minor) inbox(ctx, task, "follow-up", m);
  if (j.owner.length) setAside(ctx, task, j.owner.join(" / "), j.owner);
  if (!j.pass) {
    sendBack(ctx, task, gate, j.to, j.reasons.join(" "));
    return false;
  }
  const n = ctx.checklists[gate].length;
  runner.decide(
    ctx,
    task,
    gate,
    "approved",
    `automatic: gate-reviewer, ${n} items, no blocking no`,
  );
  const logged = auto(ctx, task).loosened ?? [];
  for (const l of loose.filter((x) => !logged.includes(x))) inbox(ctx, task, "loosened", l);
  setAuto(ctx, task, { loosened: uniq([...logged, ...loose]) });
  tellOwner(ctx, task, gate);
  return true;
}

/** Decisions that were taken without the owner, and checks by hand, for the inbox. */
function tellOwner(ctx, task, gate) {
  const text = show(ctx, "HEAD", task.file);
  if (gate === "spec")
    for (const l of lib.section(text, "Decisions").split(/\n(?=\s*[-*] )/))
      if (l.includes("[U]")) inbox(ctx, task, "decided", l);
  if (gate === "plan") {
    const plan = show(ctx, "HEAD", planFile(task));
    const open = lib.section(plan, "Open questions");
    if (open && !lib.noOpenQuestions(plan)) inbox(ctx, task, "decided", `plan questions: ${open}`);
  }
  if (gate === "merge")
    for (const l of adrAdditions(ctx, task))
      inbox(ctx, task, "decided", `added to an accepted ADR, ${l}`);
  if (gate === "merge")
    for (const l of lib.section(text, "Before first use").split("\n"))
      if (l.trim()) inbox(ctx, task, "by-hand", l);
}

// ---- sending a task back -------------------------------------------------------------------

const ORDER = ["spec", "tests", "plan", "implement", "status"];

/** Count one more time that `what` sent the task back; set it aside when that is too often. */
function countRound(ctx, task, what, why) {
  const rounds = auto(ctx, task).rounds ?? {};
  const n = (rounds[what] ?? 0) + 1;
  if (n > ctx.runner.auto.rounds_max)
    setAside(ctx, task, `${what} said no ${n} times. Last reasons: ${why}`, [why]);
  setAuto(ctx, task, { rounds: { ...rounds, [what]: n } });
  return n;
}

/** A gate said no: record it and go back to the earliest phase that must repair something. */
function sendBack(ctx, task, gate, to, why, by = "gate-reviewer") {
  const n = countRound(ctx, task, `the ${gate} gate`, why);
  const goal = ORDER.find((p) => to.includes(p));
  runner.record(ctx, task, gate, "rejected", `automatic: ${by}, round ${n}: ${why}`);
  if (goal !== "status")
    return moveTo(ctx, task, goal, `the ${gate} gate said no (round ${n}). Repair this: ${why}`);
  update(ctx, task, (t) => {
    delete t.status_commit;
    t.why = { ...t.why, status: oneLine(`the merge gate said no: ${why}`, 1000) };
  });
  ctx.io.out(`${task.id}: back to the STATUS.md session`);
}

/**
 * Move the task back to a phase, with the reason for its next session. Gates from there on are
 * open again; when code exists and only the tests are corrected, the plan stays approved and
 * coding goes on after the tests gate.
 */
export function moveTo(ctx, task, phase, why) {
  const all = steps(ctx, task);
  let goal = phase;
  if (!all.includes(goal) && goal === "tests") goal = lib.rejectTarget(all, lib.disputeGate(all));
  if (!all.includes(goal) && goal === "implement") goal = lib.workPhase(all);
  if (!all.includes(goal))
    setAside(ctx, task, `a ${task.type} task has no ${phase} phase, but this needs one: ${why}`);
  update(ctx, task, (t) => {
    const coded = all.includes("implement") && all.indexOf(t.phase) >= all.indexOf("implement");
    const resume = coded && goal === "tests";
    for (const g of all.slice(all.indexOf(goal)).map(lib.gateName))
      if (g && !(resume && g === "plan")) delete t.gates[g];
    if (resume) t.resume = { gate: "tests", phase: "implement" };
    else delete t.resume;
    t.phase = goal;
    t.restarts = {};
    delete t.timeouts;
    delete t.phase_base;
    t.why = { [goal]: oneLine(why, 1000) };
  });
  ctx.io.out(`${task.id}: back to ${goal}`);
}

/** A code or security review blocked with findings that the coding session cannot repair. */
export function autoReviewBlocked(ctx, task, phase, others, file, over) {
  if (over) setAside(ctx, task, `${phase} blocked too often; read ${file}`);
  const goal = ORDER.find((p) => others.includes(p));
  if (others.includes("owner") || !goal)
    setAside(ctx, task, `${phase} has a finding that only you can settle; read ${file}`);
  const sent = auto(ctx, task).sent ?? {};
  if (sent[goal])
    setAside(ctx, task, `${phase} sent the task back to ${goal} a second time; read ${file}`);
  setAuto(ctx, task, { sent: { ...sent, [goal]: true } });
  moveTo(ctx, task, goal, `the ${phase} session blocked: repair the ${goal} findings in ${file}`);
}

/** The open TEST-DISPUTE lines that no reviewer has answered yet. */
export function newDisputes(ctx, task, ...texts) {
  const done = auto(ctx, task).disputed ?? [];
  const lines = texts.flatMap((t) => String(t ?? "").split("\n")).filter(lib.hasDispute);
  return uniq(lines.map((l) => oneLine(l, 600))).filter((l) => !done.includes(l));
}

/** The coding session says that a test is wrong: a reviewer decides, by the dispute list. */
export async function autoDispute(ctx, task, lines, log) {
  const patch = log ? lib.saveLeftovers(ctx, log) : null;
  const n = countRound(ctx, task, "a test dispute", lines.join(" "));
  const j = await review(ctx, task, "dispute", [
    `the coding session's dispute: ${lines.join(" ")}`,
    ...(patch ? [`its uncommitted code was set aside in ${patch}`] : []),
  ]);
  if (j.owner.length) setAside(ctx, task, j.owner.join(" / "), j.owner);
  const why = j.reasons.join(" ");
  if (!j.pass) {
    const goal = ORDER.find((p) => j.to.includes(p));
    const gate = lib.disputeGate(steps(ctx, task));
    runner.record(ctx, task, gate, "rejected", `automatic: dispute upheld, round ${n}: ${why}`);
    return moveTo(
      ctx,
      task,
      goal,
      `TEST-DISPUTE upheld. Correct only this: ${why} ${lines.join(" ")}`,
    );
  }
  inbox(ctx, task, "decided", `test dispute refused: ${lines.join(" ")}`);
  update(ctx, task, (t) => {
    t.auto = { ...t.auto, disputed: [...(t.auto?.disputed ?? []), ...lines] };
    t.why = {
      ...t.why,
      implement:
        "a reviewer answered your TEST-DISPUTE: the tests follow the SPEC and can pass. Remove the " +
        "TEST-DISPUTE line from Progress and make the tests pass",
    };
  });
  ctx.io.out(`${task.id}: dispute refused; coding goes on`);
}

// ---- merge ---------------------------------------------------------------------------------

const afterReview = (ctx, task) =>
  ctx.runner.auto.after_review_globs.map((g) => g.replaceAll("<id>", task.id));
const isAncestor = (ctx, a, b) => git(ctx, ["merge-base", "--is-ancestor", a, b]).status === 0;

/** Remember that pnpm check passed at HEAD; later documents do not need it again. */
export const markChecked = (ctx, task) =>
  setAuto(ctx, task, { checked: gitOut(ctx, ["rev-parse", "HEAD"]) });
export function isChecked(ctx, task) {
  const at = auto(ctx, task).checked;
  if (!at || git(ctx, ["cat-file", "-e", `${at}^{commit}`]).status !== 0) return false;
  return diffNames(ctx, at, "HEAD").every((f) => matchList(f, afterReview(ctx, task)));
}

/**
 * The merge gate without the owner, one step per call until the PR is merged: the PR may be merged
 * already; the newest main goes into the branch; reviews that no longer cover it run again; pnpm
 * check; STATUS.md; the merge checklist; then ship().
 */
export async function autoMerge(ctx, task) {
  preflight(ctx, task.branch);
  const m = runner.mergeInfo(ctx, task);
  const pr = runner.findPr(ctx, m.branch);
  if (pr.merged) return runner.alreadyMerged(ctx, m, pr.merged, pr.head);
  await takeMain(ctx, task);
  const st = taskState(ctx, task);
  const ignore = afterReview(ctx, task);
  const stale = steps(ctx, task)
    .filter(runner.isReview)
    .filter((p) => {
      const at = st.verdict_commits?.[p];
      if (st.verdicts?.[p] !== "VERDICT: PASS" || !at) return true;
      if (git(ctx, ["cat-file", "-e", `${at}^{commit}`]).status !== 0) return true;
      return lib.ownChanges(ctx, at, (f) => !matchList(f, ignore)).length > 0;
    });
  if (stale.length) {
    update(ctx, task, (t) => {
      t.phase = stale[0];
    });
    return ctx.io.out(`${task.id}: no ${stale.join(" or ")} PASS covers the branch; again`);
  }
  if (!isChecked(ctx, task)) {
    const why = pnpmProblem(ctx, ["check"], "pnpm check");
    if (why) return checkFailed(ctx, task, why);
    markChecked(ctx, task);
  }
  if (taskState(ctx, task).status_commit !== branchHead(ctx, task.branch))
    await runner.statusSession(ctx, task);
  const gate = taskState(ctx, task).gates.merge;
  const covered = gate && !lib.ownChanges(ctx, gate.commit, () => true).length;
  if (!covered && !(await autoGate(ctx, task, "merge"))) return;
  return ship(ctx, task, runner.mergeInfo(ctx, task));
}

function checkFailed(ctx, task, why) {
  const text = oneLine(lib.relativizePaths(ctx.failed ?? "", ctx.root), 5000).slice(-700);
  countRound(ctx, task, "pnpm check before the merge", why);
  moveTo(ctx, task, "implement", `${why} before the merge. The end of its output: ${text}`);
}

/** Merge origin's main into the task branch, with the rules for conflicts. */
async function takeMain(ctx, task) {
  newestMain(ctx);
  if (isAncestor(ctx, "main", "HEAD")) return;
  const message = `${task.id}: merge main`;
  const r = git(ctx, ["merge", "-q", "--no-ff", "-m", message, "main"]);
  if (r.status === 0) return ctx.io.out(`${task.id}: merged the newest main into the branch`);
  const files = lib.nul(gitOut(ctx, ["diff", "--name-only", "--diff-filter=U", "-z"], true));
  if (!files.length) {
    git(ctx, ["merge", "--abort"]);
    fail(`${task.id}: merging main failed: ${r.stderr.trim().split("\n")[0]}`);
  }
  const { take_main: theirs, keep_both: both, conflict_globs: code } = ctx.runner.auto;
  const other = files.filter((f) => !matchList(f, [...theirs, ...both]));
  const locked = other.filter((f) => !matchList(f, code));
  const giveUp = (why) => {
    git(ctx, ["reset", "-q", "--hard", "HEAD"]); // ends the merge; the branch keeps its commits
    setAside(
      ctx,
      task,
      `merging main into the branch conflicts: ${why}. Merge it by hand on the task branch?`,
    );
  };
  if (locked.length) giveUp(locked.join(", "));
  for (const f of files.filter((x) => matchList(x, theirs))) {
    if (git(ctx, ["checkout", "--theirs", "--", f]).status !== 0) giveUp(f); // deleted on one side
    gitOut(ctx, ["add", "--", f]);
  }
  for (const f of files.filter((x) => matchList(x, both))) {
    if (!unionMerge(ctx, f)) giveUp(f);
    gitOut(ctx, ["add", "--", f]);
  }
  if (other.length) {
    const why = await resolveConflict(ctx, task, other);
    if (why) giveUp(`${other.join(", ")} (${why})`);
    gitOut(ctx, ["add", "--", ...other]);
  }
  gitOut(ctx, ["commit", "-q", "-m", message]);
  ctx.io.out(`${task.id}: merged the newest main; conflicts resolved in ${files.join(", ")}`);
}

/** Keep the lines of both sides of a file that only grows. */
function unionMerge(ctx, file) {
  const dir = mkdtempSync(join(tmpdir(), "task-union-"));
  try {
    const sides = [2, 1, 3].map((stage) => {
      const p = join(dir, String(stage));
      writeFileSync(p, git(ctx, ["show", `:${stage}:${file}`]).stdout);
      return p;
    });
    const r = git(ctx, ["merge-file", "-p", "--union", ...sides]);
    if (r.status !== 0) return false;
    writeFileSync(join(ctx.root, file), r.stdout);
    return true;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** One session that may write only the conflicting files. Null, or why the merge is given up. */
async function resolveConflict(ctx, task, files) {
  const head = gitOut(ctx, ["rev-parse", "HEAD"]);
  const conflicts = (list) =>
    update(ctx, task, (t) => {
      t.scope = { ...t.scope, conflicts: list };
    });
  conflicts(files);
  const s = lib.phaseSession(ctx.roles, task, "conflict", { auto: true });
  const r = await autoSession(ctx, s, {}, `${task.id}-conflict`);
  conflicts([]);
  if (gitOut(ctx, ["rev-parse", "HEAD"]) !== head) {
    gitOut(ctx, ["reset", "-q", "--hard", head]);
    return "the session made a commit";
  }
  if (r.isError) return `the session ${r.timedOut ? "was stopped" : "failed"}`;
  const end = lib.sessionEnd(r.text);
  if (end?.state !== "done") return end?.note || "the session did not finish";
  const open = lib.nul(gitOut(ctx, ["diff", "--name-only", "-z"], true));
  const added = lib.nul(gitOut(ctx, ["ls-files", "-o", "--exclude-standard", "-z"], true));
  const outside = [...open, ...added].filter((f) => !files.includes(f));
  if (outside.length) return `the session changed other files: ${outside.join(", ")}`;
  const marked = files.filter((f) => {
    const p = join(ctx.root, f);
    return existsSync(p) && /^(?:<{7} |>{7} )/m.test(readFileSync(p, "utf8"));
  });
  return marked.length ? `conflict markers are left in ${marked.join(", ")}` : null;
}

/**
 * Merge a branch that only changes data or documents (facts, new tasks), without a question: the
 * newest main, pnpm check, privacy scan, PR, CI, and the squash merge of exactly that commit.
 * Null when it is merged, or why pnpm check failed (nothing was pushed then).
 */
export async function shipDocs(ctx, m) {
  for (let moved = 0; moved <= ctx.runner.auto.main_moves_max; moved++) {
    newestMain(ctx);
    if (!isAncestor(ctx, "main", "HEAD")) {
      const r = git(ctx, ["merge", "-q", "--no-ff", "-m", "Merge main", "main"]);
      if (r.status !== 0) {
        git(ctx, ["merge", "--abort"]);
        fail(
          `${m.label}: main changed the same lines; delete the branch ${m.branch} and start again`,
        );
      }
    }
    const why = pnpmProblem(ctx, ["check"], "pnpm check");
    if (why) return why;
    if (!publicCheck(ctx, ["--range", `main..${m.branch}`, "--branch", m.branch]))
      fail(`${m.label}: public-check failed on main..${m.branch}; nothing was pushed`);
    if (!publicCheck(ctx, ["--stdin", "--label", "pr-text"], `${m.title}\n\n${m.body}`))
      fail(`${m.label}: the PR title or body failed public-check; nothing was pushed`);
    const head = branchHead(ctx, m.branch);
    const num = runner.openPr(ctx, m, runner.findPr(ctx, m.branch).open ?? "");
    const failed = await runner.watchChecks(ctx, m.branch);
    if (failed) fail(`${m.label}: ${failed}; not merging PR ${num}`);
    if (!isAncestor(ctx, fetchMain(ctx), "HEAD")) continue;
    const how = ["--squash", "--delete-branch", "--match-head-commit", head];
    const mg = gh(ctx, ["pr", "merge", num || m.branch, ...how]);
    if (mg.status !== 0) fail(`gh pr merge failed: ${mg.stderr.trim()}`);
    runner.toMergedMain(ctx);
    ctx.io.out(`${m.label}: merged without a question`);
    return null;
  }
  return fail(`${m.label}: main kept changing while its PR was tested; not merged`);
}

/** Privacy scan, push, PR, CI, and the squash merge of exactly the commit that was tested. */
async function ship(ctx, task, m) {
  const head = branchHead(ctx, task.branch);
  if (!publicCheck(ctx, ["--range", `main..${m.branch}`, "--branch", m.branch]))
    fail(`${m.label}: public-check failed on main..${m.branch}; nothing was pushed`);
  if (!publicCheck(ctx, ["--stdin", "--label", "pr-text"], `${m.title}\n\n${m.body}`))
    fail(`${m.label}: the PR title or body failed public-check; nothing was pushed`);
  const num = runner.openPr(ctx, m, runner.findPr(ctx, m.branch).open ?? "");
  const failed = await runner.watchChecks(ctx, m.branch);
  if (failed) return ciFailed(ctx, task, m, failed, num);
  if (!isAncestor(ctx, fetchMain(ctx), "HEAD")) {
    const moved = (auto(ctx, task).moved ?? 0) + 1;
    if (moved > ctx.runner.auto.main_moves_max)
      setAside(ctx, task, `main changed ${moved} times while PR ${num} was tested. Try again?`);
    setAuto(ctx, task, { moved });
    return ctx.io.out(`${m.label}: main moved during the checks; merging it in again (${moved})`);
  }
  const how = ["--squash", "--delete-branch", "--match-head-commit", head];
  const mg = gh(ctx, ["pr", "merge", num || m.branch, ...how]);
  if (mg.status !== 0) fail(`gh pr merge failed: ${mg.stderr.trim()}`);
  runner.toMergedMain(ctx);
  m.merged();
  if (ctx.runner.ultrareview_modules.includes(String(m.module).split("/")[0]))
    inbox(ctx, task, "by-hand", `optional deeper review of PR ${num}: claude ultrareview ${num}`);
  ctx.io.out(`${m.label}: merged without a question`);
}

/** CodeQL's rule ids: "js/incomplete-sanitization", "actions/untrusted-checkout/high". */
const RULE_ID = /^[a-z]+(?:\/[a-z0-9-]{1,80}){1,2}$/;

/**
 * The open code scanning alerts of the PR in files that the branch changes: {file, line, rule}. Only
 * these three are read, and only in the expected form; never a message. No alerts if gh fails.
 */
function codeAlerts(ctx, task, num) {
  if (!/^\d+$/.test(num)) return [];
  const url =
    `repos/{owner}/{repo}/code-scanning/alerts?pr=${num}` +
    "&state=open&tool_name=CodeQL&per_page=100";
  const jq =
    ".[] | [.rule.id, .most_recent_instance.location.start_line, " +
    ".most_recent_instance.location.path] | @tsv";
  const r = gh(ctx, ["api", url, "--jq", jq]);
  if (r.status !== 0) return [];
  const tracked = new Set(lib.nul(gitOut(ctx, ["ls-files", "-z"], true)));
  const mine = diffNames(ctx, `main...${task.branch}`).filter(
    (f) => tracked.has(f) && !matchList(f, ctx.runner.owner_only_globs),
  );
  return r.stdout.split("\n").flatMap((l) => {
    const [rule = "", line = "", file = ""] = l.split("\t");
    const good = RULE_ID.test(rule) && /^[1-9]\d{0,6}$/.test(line) && mine.includes(file);
    return good ? [{ file, line, rule }] : [];
  });
}

/** Send the task back once for its alerts: to tests if one is in a test file, else to coding. */
function alertsFound(ctx, task, m, alerts) {
  const list = (all) =>
    uniq(all.map((a) => `${a.file}:${a.line} (${a.rule})`))
      .slice(0, 10)
      .join(", ");
  const st = auto(ctx, task);
  if (st.sent?.alerts)
    setAside(
      ctx,
      task,
      `CodeQL still reports ${list(alerts)} for ${m.branch}, after one repair. If it is a false ` +
        "alarm, dismiss it in the PR on GitHub first. Go on?",
    );
  setAuto(ctx, task, { sent: { ...st.sent, alerts: true } });
  const why = (all) =>
    "CodeQL on GitHub reports the code at the end of this text. If the problem is real, repair it. If it " +
    "is a false alarm, write the code in another way that the rule does not match, with the same " +
    `behaviour; a test checks no less. Do not add a comment that turns the rule off: ${list(all)}`;
  const inTests = alerts.filter((a) => matchList(a.file, ctx.runner.frozen_test_globs));
  const inCode = alerts.filter((a) => !inTests.includes(a));
  if (!inTests.length) return moveTo(ctx, task, "implement", why(inCode));
  moveTo(ctx, task, "tests", why(inTests));
  if (inCode.length)
    update(ctx, task, (t) => {
      t.why = { implement: oneLine(why(inCode), 1000), ...t.why };
    });
}

/**
 * CI failed. If pnpm check fails here too, coding repairs it with the local output. A code scanning
 * alert goes back once, to the phase that owns the file. Else the failed job runs again once; then
 * the tests phase gets the names of the failing test files, once.
 */
async function ciFailed(ctx, task, m, why, num) {
  if (why !== "PR checks failed") fail(`${m.label}: ${why}; not merging`);
  const local = pnpmProblem(ctx, ["check"], "pnpm check");
  if (local) return checkFailed(ctx, task, local);
  const head = branchHead(ctx, task.branch);
  const jq = '.[] | select(.bucket == "fail") | .link';
  const links = gh(ctx, ["pr", "checks", m.branch, "--json", "bucket,link", "--jq", jq]).stdout;
  // the result of code scanning is a check of its own, not a job of GitHub Actions
  if (links.split("\n").some((l) => l.trim() && !l.includes("/actions/runs/"))) {
    const alerts = codeAlerts(ctx, task, num);
    if (alerts.length) return alertsFound(ctx, task, m, alerts);
  }
  const runs = uniq([...links.matchAll(/\/actions\/runs\/(\d+)/g)].map((x) => x[1]));
  const st = auto(ctx, task);
  if (st.ci_rerun !== head && runs.length) {
    setAuto(ctx, task, { ci_rerun: head });
    for (const id of runs) gh(ctx, ["run", "rerun", id, "--failed"]);
    ctx.io.out(`${m.label}: CI failed but pnpm check passes here; running the failed job again`);
    return ctx.io.sleep(30_000); // GitHub needs a moment to replace the old result
  }
  const known = new Set(lib.nul(gitOut(ctx, ["ls-files", "-z"], true)));
  const logs = runs.map((id) => gh(ctx, ["run", "view", id, "--log-failed"]).stdout).join("\n");
  const named = [...logs.matchAll(/(?:src|tests)\/[\w./-]+\.test\.m?[jt]s/g)].map((x) => x[0]);
  const files = uniq(named).filter(
    (f) => known.has(f) && !matchList(f, ctx.runner.owner_only_globs),
  );
  if (st.sent?.ci || !files.length)
    setAside(
      ctx,
      task,
      `CI fails for ${m.branch} but pnpm check passes here. Look at the PR's checks?`,
    );
  setAuto(ctx, task, { sent: { ...st.sent, ci: true } });
  moveTo(
    ctx,
    task,
    "tests",
    `these test files pass here but fail on GitHub's machines, twice: ${files.join(", ")}. Find what they ` +
      "depend on that differs there (speed, file rights, time zone, order) and remove that dependency; check no less",
  );
}
