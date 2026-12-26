// Fact checks without the owner (pnpm task facts --auto, and the fact step of an unattended task).
// What a facts session changed is sorted here, not by the session: dates, notes and a lower label
// pass; a changed value, period, unit, status or a higher label passes only if a second session,
// which does not see the first answer, reads the same from a primary source (label V twice).
// Otherwise the old entry stays and the owner gets one question. .claude/state/facts.json holds
// when each fact was tried (not again before its next check date) and which changed facts code
// uses (scripts/new-tasks.mjs plans those first).

import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import * as auto from "./auto.mjs";
import * as lib from "./task-lib.mjs";
import { branchHead, dirtyFiles, fail, git, gitOut, inbox, iso } from "./task-lib.mjs";
import { oneLine, preflight, publicCheck, readJson, statePath, uniq, update } from "./task-lib.mjs";
import * as runner from "./task.mjs";

const FACTS = "data/facts.json";
const LOG = "docs/facts-log.md";
const LABELS = ["?", "U", "L", "V"];
const NOTES = ["checked_on", "next_check", "trigger", "notes", "_comment"];
const DAY = 86_400_000;
const FOR_FACTS = { id: "facts" }; // the "task" of an inbox line about facts on main

const isObject = (x) => x !== null && typeof x === "object";
/** JSON with sorted keys, without the keys in `drop` (at every depth). */
function canon(x, drop = []) {
  if (Array.isArray(x)) return `[${x.map((y) => canon(y, drop)).join()}]`;
  if (!isObject(x)) return JSON.stringify(x) ?? "null";
  const keys = Object.keys(x).filter((k) => !drop.includes(k));
  return `{${keys
    .sort()
    .map((k) => `${JSON.stringify(k)}:${canon(x[k], drop)}`)
    .join()}}`;
}
const core = (x) => canon(x, [...NOTES, "label", "source", "sources"]);

/**
 * The parts of a data file that are judged one by one, by key: each fact by its id; in a tax file
 * each value with a label ("data/tax/2027.json#a.b"); and the rest of the file ("<file>#rest").
 */
export function parts(file, doc) {
  const out = new Map();
  if (file === FACTS) {
    const { facts = [], ...rest } = doc;
    for (const f of facts) out.set(f.id, f);
    return out.set(`${file}#rest`, { ...rest, ids: facts.map((f) => f.id) });
  }
  const walk = (x, at) => {
    if (!isObject(x)) return x;
    if (at.length && Object.hasOwn(x, "label")) {
      out.set(`${file}#${at.join(".")}`, x);
      return "(value)";
    }
    if (Array.isArray(x)) return x.map((y, i) => walk(y, [...at, i]));
    return Object.fromEntries(Object.entries(x).map(([k, v]) => [k, walk(v, [...at, k])]));
  };
  const rest = walk(doc, []);
  return out.set(`${file}#rest`, rest);
}

/** null, "note" (dates, notes, source, a lower label) or "value" (needs the second check). */
export function changeKind(was, now) {
  if (canon(was) === canon(now)) return null;
  const higher = LABELS.indexOf(now.label) > LABELS.indexOf(was.label);
  return higher || core(was) !== core(now) ? "value" : "note";
}

/** Both checks read the same from a primary source. */
export const agree = (a, b) => a.label === "V" && b?.label === "V" && core(a) === core(b);

/** The numbers in a text, each once, in one order. */
const numbers = (t) =>
  uniq(t.match(/\d+(?:[.,:/-]\d+)*/g) ?? [])
    .sort()
    .join(" ");
/**
 * Two readings that a reviewer may compare by meaning (auto.mjs sameMeaning): both from a primary
 * source, both a text, with the same numbers, and equal in every other field.
 */
export function comparable(a, b) {
  const rest = (x) => canon(x, [...NOTES, "label", "source", "sources", "value"]);
  const texts = [a, b].every(
    (x) => x?.label === "V" && typeof x.value === "string" && x.value !== "unknown",
  );
  return texts && rest(a) === rest(b) && numbers(a.value) === numbers(b.value);
}

// ---- files and state -----------------------------------------------------------------------

function dataFiles(ctx) {
  const dir = join(ctx.root, "data", "tax");
  const tax = existsSync(dir) ? readdirSync(dir).filter((n) => /^\d{4}\.json$/.test(n)) : [];
  return [FACTS, ...tax.sort().map((n) => `data/tax/${n}`)];
}
const text = (ctx, f) =>
  existsSync(join(ctx.root, f)) ? readFileSync(join(ctx.root, f), "utf8") : "";
const readAll = (ctx, files) => Object.fromEntries([...files, LOG].map((f) => [f, text(ctx, f)]));
const allParts = (files, texts) =>
  new Map(files.flatMap((f) => [...parts(f, JSON.parse(texts[f] || "{}"))]));

export const today = (ctx) => iso(ctx.io.now()).slice(0, 10);
export const factState = (ctx) => ({
  tried: {},
  changed: {},
  ...readJson(statePath(ctx, "facts.json"), {}),
});
export function saveFactState(ctx, s) {
  mkdirSync(dirname(statePath(ctx, "x")), { recursive: true });
  writeFileSync(statePath(ctx, "facts.json"), `${JSON.stringify(s, null, 2)}\n`);
}

/** Tried before, and its next check date (or facts_retry_days without one) is still to come. */
function waiting(ctx, id) {
  const t = factState(ctx).tried[id];
  if (!t) return false;
  const later = iso(Date.parse(t.at) + ctx.runner.facts_retry_days * DAY).slice(0, 10);
  return today(ctx) < (t.next && t.next > t.at ? t.next : later);
}

/** Every fact and tax file on disk as {id, next, label, value}. */
function entries(ctx) {
  const [, ...tax] = dataFiles(ctx);
  const facts = readJson(join(ctx.root, FACTS), {}).facts ?? [];
  return [
    ...facts.map((f) => ({ id: f.id, next: f.next_check, label: f.label, value: f.value })),
    ...tax.map((f) => ({ id: f, next: readJson(join(ctx.root, f), {}).next_check })),
  ];
}

/** Ids whose check date has passed, without those that were tried and wait for a later date. */
export const dueFacts = (ctx) =>
  entries(ctx)
    .filter((e) => e.next && e.next <= today(ctx) && !waiting(ctx, e.id))
    .map((e) => e.id);

/** The id as a whole: "a.b" is not in "a.b.c" or "x.a.b". A tax file also as "tax/<year>.json". */
function cites(body, id) {
  const name = id.replace(/^data\//, "").replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(?<![\\w-]|\\w\\.)${name}(?![\\w-]|\\.\\w)`).test(body);
}

// ---- one check -----------------------------------------------------------------------------

/** One facts session on the current branch; the data as it left them. Fails with a clean tree. */
async function factsSession(ctx, ids, label, files, before) {
  const head = gitOut(ctx, ["rev-parse", "HEAD"]);
  const args = lib.claudeArgs({
    name: label,
    headless: true,
    unattended: true,
    maxTurns: ctx.runner.facts_max_turns,
    permissionMode: ctx.runner.facts_permission_mode,
    prompt: `/reverify-facts ${ids.join(" ")}`,
  });
  const env = { FINANCE_TASK: "", FINANCE_PHASE: "facts", FINANCE_ROLE: "", FINANCE_AUTO: "1" };
  ctx.io.out(`${label}: checking ${ids.join(", ")}`);
  const r = await auto.autoSession(ctx, { args, env }, {}, label);
  const after = readAll(ctx, files);
  const problem = () => {
    if (gitOut(ctx, ["rev-parse", "HEAD"]) !== head) return "made a commit";
    if (r.isError) return r.timedOut ? `was ${r.subtype}` : "failed";
    const other = dirtyFiles(ctx).filter((f) => f !== LOG && !files.includes(f));
    if (other.length) return `changed other files: ${other.join(", ")}`;
    if (!after[LOG].startsWith(before[LOG].trimEnd())) return `changed old entries of ${LOG}`;
    try {
      const [was, now] = [before, after].map((t) => [...allParts(files, t).keys()].sort());
      return canon(was) === canon(now) ? null : "added or removed a fact or a value";
    } catch {
      return "left a data file that is not valid JSON";
    }
  };
  const why = problem();
  if (!why) return after;
  lib.saveLeftovers(ctx, r.log);
  gitOut(ctx, ["reset", "-q", "--hard", head]);
  return fail(`${label}: the facts session ${why} (${r.log})`);
}

const shown = (e) => (e ? `${oneLine(JSON.stringify(e.value ?? e), 200)} [${e.label ?? "-"}]` : "");

/**
 * Check facts (ids, or tax files) on the current branch, with a second session where the rules ask
 * for it. The result is left in the tree, not committed: {files, accepted, kept}.
 * accepted: keys whose new value was confirmed; kept: a question for each value that was not.
 */
export async function checkFacts(ctx, ids, label) {
  const files = dataFiles(ctx);
  const before = readAll(ctx, files);
  const was = allParts(files, before);
  const first = await factsSession(ctx, ids, label, files, before);
  const now = allParts(files, first);
  const changed = [...now.keys()].filter((k) => changeKind(was.get(k), now.get(k)) === "value");
  // Without a primary source there is nothing to confirm, so no second session.
  const claimed = changed.filter((k) => now.get(k).label === "V");
  let again = new Map();
  if (changed.length) gitOut(ctx, ["checkout", "-q", "HEAD", "--", ...restorable(ctx, files)]);
  if (claimed.length) {
    const asked = uniq(claimed.map((k) => k.split("#")[0]));
    again = allParts(files, await factsSession(ctx, asked, `${label}-second`, files, before));
    gitOut(ctx, ["checkout", "-q", "HEAD", "--", ...restorable(ctx, files)]);
  }
  const bad = new Set();
  for (const k of changed) {
    const [a, b] = [now.get(k), again.get(k)];
    if (agree(a, b)) continue;
    if (comparable(a, b) && (await auto.sameMeaning(ctx, k, a.value, b.value)))
      inbox(
        ctx,
        FOR_FACTS,
        "decided",
        `${k}: two checks used other words; a reviewer found the ` +
          `same meaning. Taken: ${shown(a)}; the other: ${shown(b)}`,
      );
    else bad.add(k);
  }
  // The rest of a file cannot be put back alone: then nothing of that file is taken.
  for (const f of files)
    if (bad.has(`${f}#rest`))
      for (const k of changed) if (f === FACTS || k.startsWith(`${f}#`)) bad.add(k);
  const kept = [...bad].map((key) => ({
    key,
    question:
      `fact ${key}: the check read ${shown(now.get(key))}, ` +
      (again.has(key)
        ? `a second check read ${shown(again.get(key))}`
        : "not from a primary source") +
      `; the old value ${shown(was.get(key))} stays. Recommended: keep it. To decide yourself: ` +
      `pnpm task facts ${key.split("#")[0]}`,
  }));
  const texts = Object.fromEntries(
    files.map((f) => [f, bad.has(`${f}#rest`) ? before[f] : putBack(f, first[f], bad, was)]),
  );
  const lines = kept.map(
    (k) => `- ${k.key}: not confirmed by a second check; the old value stays.`,
  );
  texts[LOG] = lines.length ? `${first[LOG].trimEnd()}\n${lines.join("\n")}\n` : first[LOG];
  for (const [f, t] of Object.entries(texts))
    if (t !== text(ctx, f)) writeFileSync(join(ctx.root, f), t);

  const s = factState(ctx);
  for (const id of ids) {
    const next = id.endsWith(".json")
      ? JSON.parse(first[id] ?? "{}").next_check
      : now.get(id)?.next_check;
    s.tried[id] = { at: today(ctx), next: next ?? null };
  }
  saveFactState(ctx, s);
  return {
    files: dirtyFiles(ctx),
    accepted: changed.filter((k) => !bad.has(k)),
    kept,
  };
}
const restorable = (ctx, files) =>
  [...files, LOG].filter((f) => git(ctx, ["cat-file", "-e", `HEAD:${f}`]).status === 0);

/** The file's text with the old entry at every key in `bad`. */
function putBack(file, now, bad, was) {
  const doc = JSON.parse(now || "{}");
  const keys = [...bad].filter((k) =>
    file === FACTS ? !k.includes("#") : k.startsWith(`${file}#`),
  );
  if (!keys.length) return now;
  if (file === FACTS) doc.facts = doc.facts.map((f) => (keys.includes(f.id) ? was.get(f.id) : f));
  else
    for (const k of keys) {
      const path = k.slice(file.length + 1).split(".");
      const last = path.pop();
      path.reduce((x, p) => x[p], doc)[last] = was.get(k);
    }
  return `${JSON.stringify(doc, null, 2)}\n`;
}

// ---- where checks happen -------------------------------------------------------------------

function commit(ctx, files, message) {
  gitOut(ctx, ["add", "--", ...files]);
  if (!publicCheck(ctx, ["--staged"])) fail("public-check failed on the staged fact changes");
  gitOut(ctx, ["commit", "-q", "-m", message]);
}

/** Code and tests that name the fact (a tax value: the tax module, which reads the whole file). */
function usedBy(ctx, key) {
  if (key.includes("#")) return ["src/tax"];
  const r = git(ctx, ["grep", "-lF", "-e", key, "--", "src", "tests", ":!*.md"]);
  return r.stdout.split("\n").filter(Boolean);
}

/** Check facts on main, on a branch of their own, and merge the result without a question. */
export async function autoFacts(ctx, ids) {
  if (!ids.length) return ctx.io.out("facts: none due");
  const branch = runner.unusedBranch(ctx, `facts/${today(ctx)}`);
  preflight(ctx, branch);
  const res = await checkFacts(ctx, ids, branch.replace("/", "-"));
  for (const k of res.kept) inbox(ctx, FOR_FACTS, "question", k.question);
  if (!res.files.length) {
    gitOut(ctx, ["checkout", "-q", "main"]);
    gitOut(ctx, ["branch", "-q", "-D", branch]);
    return ctx.io.out("facts: no changes");
  }
  commit(ctx, res.files, "Update facts");
  const why = await auto.shipDocs(ctx, {
    label: branch,
    branch,
    title: "Update facts",
    body: `Facts checked again; sources are in ${LOG}.\n\n${res.files.map((f) => `- ${f}`).join("\n")}\n`,
  });
  if (why) {
    gitOut(ctx, ["checkout", "-q", "main"]);
    const q = `${why} with the facts of branch ${branch} (${res.accepted.join(", ") || "no new value"}); main keeps the old ones. Look at the branch?`;
    inbox(ctx, FOR_FACTS, "question", q);
    return ctx.io.out(`facts: not merged: ${q}`);
  }
  const s = factState(ctx);
  for (const key of res.accepted) {
    const files = usedBy(ctx, key);
    inbox(ctx, FOR_FACTS, "decided", `${key} has a new value, confirmed by two checks`);
    if (files.length) s.changed[key] = { at: today(ctx), files: files.slice(0, 20) };
  }
  saveFactState(ctx, s);
}

/** Before an unattended task starts: check the overdue facts that it relies on. */
export async function overdueFor(ctx, task) {
  if (branchHead(ctx, task.branch)) return;
  const due = dueFacts(ctx);
  if (!due.length) return;
  const files = lib
    .nul(gitOut(ctx, ["ls-files", "-z", "--", task.file, `src/${task.module}`], true))
    .filter((f) => !f.endsWith(".test.ts"));
  const body = files.map((f) => text(ctx, f)).join("\n");
  const ids = due.filter((id) => cites(body, id));
  if (!ids.length) return;
  ctx.io.out(`${task.id}: relies on overdue facts; checking them first`);
  await autoFacts(ctx, ids);
}

/**
 * Before the spec gate: check the unknown facts that the branch adds or cites, on the branch. A
 * known fact that a spec session changed itself has skipped the checks, so that is refused.
 * Returns why the spec phase must repair something, or null.
 */
export async function specFacts(ctx, task) {
  const base = gitOut(ctx, ["merge-base", "main", "HEAD"]);
  const at = (rev) => {
    const r = git(ctx, ["show", `${rev}:${FACTS}`]);
    return parts(FACTS, r.status === 0 ? JSON.parse(r.stdout) : {});
  };
  const [was, now] = [at(base), at("HEAD")];
  const checked = lib.taskState(ctx, task).auto?.facts ?? [];
  const facts = [...now].filter(([k]) => !k.includes("#"));
  const own = facts.filter(([id, f]) => {
    if (checked.some((c) => c.id === id && c.entry === canon(f))) return false;
    return was.has(id) ? changeKind(was.get(id), f) === "value" : f.label !== "?";
  });
  if (own.length)
    return (
      `${FACTS}: ${own.map(([id]) => id).join(", ")} got a value or a higher label in a session without ` +
      `web access. Give a new fact the value "unknown" and the label "?", and leave the others as ` +
      "they are on main: the runner checks them"
    );
  const diff = git(ctx, ["diff", "-U0", `${base}`, "HEAD", "--", "src", "docs", `:!${LOG}`]).stdout;
  const added = diff
    .split("\n")
    .filter((l) => l.startsWith("+"))
    .join("\n");
  const ids = facts
    .filter(([, f]) => f.label === "?" || f.value === "unknown")
    .filter(([id]) => !was.has(id) || cites(added, id))
    .filter(([id, f]) => !waiting(ctx, id) && !(was.has(id) && f.next_check > today(ctx)))
    .map(([id]) => id);
  if (!ids.length) return null;
  const res = await checkFacts(ctx, ids, `${task.id}-facts`);
  if (res.files.length) commit(ctx, res.files, `${task.id}: check facts`);
  const after = at("HEAD");
  update(ctx, task, (t) => {
    const done = ids.map((id) => ({
      id,
      entry: canon(after.get(id)),
      result: res.accepted.includes(id)
        ? "confirmed by two checks"
        : "still unknown; code must refuse to run on it",
    }));
    t.auto = { ...t.auto, facts: [...checked.filter((c) => !ids.includes(c.id)), ...done] };
  });
  if (res.kept.length) auto.setAside(ctx, task, res.kept.map((k) => k.question).join(" / "));
  return null;
}

/** The fact step's results as lines for the gate reviewer. */
export const factLines = (st) =>
  (st.auto?.facts ?? []).map((f) => `fact ${f.id} was checked by the runner: ${f.result}`);
