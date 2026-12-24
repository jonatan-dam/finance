#!/usr/bin/env node
// Proof that new tests can pass and can fail (pnpm test:prove; the runner runs the same code
// before the tests gate). The test-writer prepares it in the gitignored .scratch/:
//   .scratch/impl/<path>   a throwaway implementation, laid over the tree (none if the code exists)
//   .scratch/broken.json   [{name, file, find, replace, signal?: "types"}]: one deliberate fault
//                          each; find occurs exactly once in file (after the overlay)
// Rules: with the implementation the type check and every test in the changed test files pass; and
// every new test then fails on the committed stubs or on a fault. A fault with signal "types" must
// break the type check of a test file, and counts for the tests of that file. In a changed file,
// tests whose names existed before need no proof, but the file needs at least one proven test.
// Everything runs in a temporary copy that is removed afterwards; the working tree is not changed.
// Usage: pnpm test:prove [--base <rev>] (default: $FINANCE_TESTS_BASE, else the merge base with main).

import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync } from "node:fs";
import { lstatSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { runLimited } from "./limits.mjs";

export const SCRATCH = ".scratch";
const TEST = /\.test\.[cm]?[jt]s$/; // never implementation
const VITEST = /\.test\.ts$/; // the tool tests (*.test.mjs) run with node --test and are the owner's
/** A path a throwaway implementation or a fault may change: what the implementer may write. */
const isCode = (f) =>
  f === "config/example.json" ||
  (/^src\/.+\.[cm]?[jt]s$/.test(f) && !TEST.test(f) && !f.split("/").includes(".."));
const list = (a, max = 10) =>
  a.slice(0, max).join("; ") + (a.length > max ? `; and ${a.length - max} more` : "");
const nul = (s) => s.split("\0").filter(Boolean);

class Unproven extends Error {}
const no = (why) => {
  throw new Unproven(why);
};

/** Remove the scratch area of a repository. */
export const clearScratch = (root) => rmSync(join(root, SCRATCH), { recursive: true, force: true });

/** Run a command. limitMs stops the proof when the command takes longer. */
function sh(cwd, env, bin, args, limitMs) {
  const r = runLimited(bin, args, { cwd, env, encoding: "utf8", maxBuffer: 1 << 30, limitMs });
  if (r.timedOut)
    no(`${args.find((a) => /^(vitest|tsc)$/.test(a)) ?? bin} was stopped at its time limit`);
  return {
    status: r.error ? 127 : (r.status ?? 1),
    stdout: r.stdout ?? "",
    stderr: r.stderr ?? "",
  };
}

/** The faults of .scratch/broken.json, checked for shape. */
export function readFaults(root) {
  const p = join(root, SCRATCH, "broken.json");
  if (!existsSync(p)) return [];
  let v;
  try {
    v = JSON.parse(readFileSync(p, "utf8"));
  } catch {
    return no(`${SCRATCH}/broken.json is not valid JSON`);
  }
  if (!Array.isArray(v)) return no(`${SCRATCH}/broken.json is not a list`);
  for (const [i, f] of v.entries()) {
    const at = `${SCRATCH}/broken.json entry ${i + 1}`;
    if (!["name", "file", "find", "replace"].every((k) => typeof f?.[k] === "string") || !f.find)
      no(`${at} needs the texts name, file, find and replace`);
    if (!isCode(f.file)) no(`${at} changes ${f.file}; only implementation files may be broken`);
    if (f.signal !== undefined && f.signal !== "types") no(`${at}: signal can only be "types"`);
  }
  return v;
}

// The copy links to the repository's node_modules: pnpm must never try to install there.
const EXEC = ["-s", "--config.verify-deps-before-run=false", "exec"];
const REPORT = "prove-report.json";

/**
 * Run vitest on files in dir: Map(file -> Map(full test name -> result)), from its JSON report.
 * Result: true passed, false failed, null skipped; tests that share a name count as one.
 */
function runVitest(dir, env, pnpm, tests, limitMs) {
  const out = join(dir, REPORT);
  rmSync(out, { force: true });
  const args = ["vitest", "run", "--reporter=json", `--outputFile=${REPORT}`, ...tests];
  sh(dir, env, pnpm, [...EXEC, ...args], limitMs);
  const files = new Map();
  let report;
  try {
    report = JSON.parse(readFileSync(out, "utf8"));
  } catch {
    return files; // vitest did not run: no test counts as passed
  }
  for (const f of report.testResults ?? []) {
    const tests = new Map();
    const results = new Map();
    for (const t of f.assertionResults ?? [])
      results.set(t.fullName, [...(results.get(t.fullName) ?? []), t.status]);
    for (const [name, all] of results) {
      const passed = all.every((s) => s === "passed");
      tests.set(name, passed ? true : all.includes("failed") ? false : null);
    }
    files.set(relative(dir, resolve(dir, f.name)).split("\\").join("/"), tests);
  }
  return files;
}

/**
 * Prove the test files changed since `base`. Returns {why, summary}: why is null when every rule
 * holds, else what is missing; summary is one line for the tests gate. limitMs: time limit per
 * vitest or tsc run (none by default).
 */
export function proveTests({ root, base, pnpm = "pnpm", env = process.env, limitMs }) {
  const temp = [];
  const tempDir = () => {
    const d = realpathSync(mkdtempSync(join(tmpdir(), "prove-tests-")));
    temp.push(d);
    return d;
  };
  try {
    return { why: null, summary: prove({ root, base, pnpm, env, limitMs, tempDir }) };
  } catch (e) {
    if (e instanceof Unproven) return { why: e.message, summary: null };
    throw e;
  } finally {
    for (const d of temp) rmSync(d, { recursive: true, force: true });
  }
}

function prove({ root, base, pnpm, env, limitMs, tempDir }) {
  const git = (args) => {
    const r = sh(root, env, "git", args);
    if (r.status !== 0) no(`git ${args[0]} failed: ${r.stderr.trim()}`);
    return r.stdout;
  };
  const tree = nul(git(["ls-files", "-z", "-co", "--exclude-standard"]));
  const untracked = nul(git(["ls-files", "-z", "-o", "--exclude-standard"]));
  const files = [...new Set([...nul(git(["diff", "--name-only", "-z", base])), ...untracked])]
    .filter((f) => VITEST.test(f) && existsSync(join(root, f)))
    .sort();
  if (!files.length) no("no test file was added or changed");

  const dir = tempDir();
  for (const f of tree) {
    // regular files only: the sandbox puts placeholder devices at some names
    const st = lstatSync(join(root, f), { throwIfNoEntry: false });
    if (!f.startsWith("docs/") && st?.isFile()) cpSync(join(root, f), join(dir, f));
  }
  const modules = join(root, "node_modules");
  if (existsSync(modules)) symlinkSync(realpathSync(modules), join(dir, "node_modules"));
  const vitest = () => runVitest(dir, env, pnpm, files, limitMs);
  const tsc = () => sh(dir, env, pnpm, [...EXEC, "tsc", "--noEmit", "--pretty", "false"], limitMs);

  // 1. The committed stubs, before the throwaway implementation goes on top.
  const implDir = join(root, SCRATCH, "impl");
  const impl = existsSync(implDir)
    ? readdirSync(implDir, { recursive: true, withFileTypes: true })
        .filter((e) => !e.isDirectory())
        .map((e) => relative(implDir, join(e.parentPath, e.name)).split("\\").join("/"))
    : [];
  const foreign = impl.filter((f) => !isCode(f));
  if (foreign.length) no(`${SCRATCH}/impl may hold implementation files only: ${list(foreign)}`);
  const faults = readFaults(root);
  const stubs = impl.length ? vitest() : new Map();

  // 2. With the implementation, the type check and every test pass.
  for (const f of impl) {
    mkdirSync(dirname(join(dir, f)), { recursive: true });
    writeFileSync(join(dir, f), readFileSync(join(implDir, f)));
  }
  const where = impl.length ? "with the throwaway implementation" : "on the existing code";
  const types = tsc();
  if (types.status !== 0)
    no(`the type check fails ${where}: ${list(types.stdout.trim().split("\n"), 5)}`);
  const good = vitest();
  const old = namesAt(base, files);
  const bad = [];
  for (const f of files) {
    if (!good.get(f)?.size) bad.push(`${f} (no test ran)`);
    for (const [name, ok] of good.get(f) ?? []) {
      if (ok === true) continue;
      if (ok === null && old.get(f)?.has(name))
        good.get(f).delete(name); // skipped before too
      else bad.push(`${f} > ${name}${ok === null ? " (skipped)" : ""}`);
    }
  }
  if (bad.length) {
    const hint = impl.length ? "" : ` (no throwaway implementation in ${SCRATCH}/impl/)`;
    no(`${bad.length} tests do not pass ${where}${hint}: ${list(bad)}`);
  }

  // 3. Every new test fails on the stubs or on a fault. A file that does not load proves nothing.
  const proven = { stubs: new Set(), faults: new Set(), types: new Set() };
  const count = (how, report) => {
    for (const f of files) {
      const ran = report.get(f);
      if (!ran?.size) continue;
      for (const name of good.get(f).keys())
        if (ran.get(name) !== true) proven[how].add(`${f} > ${name}`);
    }
  };
  count("stubs", stubs);
  const idle = [];
  for (const b of faults) {
    const p = join(dir, b.file);
    const text = existsSync(p) ? readFileSync(p, "utf8") : "";
    if (text.split(b.find).length !== 2)
      no(`fault "${b.name}": its find text must occur exactly once in ${b.file}`);
    writeFileSync(
      p,
      text.replace(b.find, () => b.replace),
    );
    if (b.signal === "types") {
      const out = tsc().stdout;
      const hit = files.filter((f) => out.split("\n").some((l) => l.startsWith(`${f}(`)));
      if (!hit.length) idle.push(b.name);
      for (const f of hit) for (const n of good.get(f).keys()) proven.types.add(`${f} > ${n}`);
    } else {
      const report = vitest();
      const dead = files.filter((f) => !report.get(f)?.size);
      if (dead.length)
        no(`fault "${b.name}" stops ${list(dead)} from loading, so it proves nothing`);
      count("faults", report);
      const passes = (f) => [...good.get(f).keys()].every((n) => report.get(f).get(n) === true);
      if (files.every(passes)) idle.push(b.name);
    }
    writeFileSync(p, text);
  }
  if (idle.length) no(`no test notices these faults: ${list(idle)}`);

  const isProven = (key) => Object.values(proven).some((s) => s.has(key));
  const missing = [];
  let same = 0;
  let total = 0;
  for (const f of files) {
    const names = [...good.get(f).keys()];
    total += names.length;
    const rest = names.filter((n) => !isProven(`${f} > ${n}`));
    const known = rest.filter((n) => old.get(f)?.has(n));
    same += known.length;
    missing.push(...rest.filter((n) => !old.get(f)?.has(n)).map((n) => `${f} > ${n}`));
    if (rest.length === names.length && known.length === names.length)
      missing.push(`${f} (changed, but none of its tests is shown to fail)`);
  }
  if (missing.length)
    no(
      `${missing.length} tests never fail on the stubs or a fault; add a fault to ` +
        `${SCRATCH}/broken.json for: ${list(missing)}`,
    );
  const only = (how, ...others) =>
    [...proven[how]].filter((k) => !others.some((o) => proven[o].has(k))).length;
  return (
    `Proof: ${total} tests in ${files.length} files pass ${where}. Shown to fail: ` +
    `${proven.stubs.size} on the stubs, ${only("faults", "stubs")} on ` +
    `${faults.filter((b) => !b.signal).length} deliberate faults, ` +
    `${only("types", "stubs", "faults")} by the type check only. ` +
    `Not checked (names that existed before): ${same}.`
  );

  /** Names of the tests that the changed files had at `rev`; no entry for a new file. */
  function namesAt(rev, all) {
    const names = new Map();
    const had = all.filter(
      (f) => sh(root, env, "git", ["cat-file", "-e", `${rev}:${f}`]).status === 0,
    );
    if (!had.length) return names;
    const at = tempDir();
    const tar = join(at, "base.tar");
    git(["archive", "-o", tar, rev]);
    if (sh(at, env, "tar", ["-xf", tar]).status !== 0) no("tar could not unpack the base commit");
    if (existsSync(modules)) symlinkSync(realpathSync(modules), join(at, "node_modules"));
    for (const [f, tests] of runVitest(at, env, pnpm, had, limitMs))
      names.set(f, new Set(tests.keys()));
    return names;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const root = sh(process.cwd(), process.env, "git", [
    "rev-parse",
    "--show-toplevel",
  ]).stdout.trim();
  const i = process.argv.indexOf("--base");
  const base =
    (i > 0 && process.argv[i + 1]) ||
    process.env.FINANCE_TESTS_BASE ||
    sh(root, process.env, "git", ["merge-base", "main", "HEAD"]).stdout.trim();
  const r = proveTests({ root, base });
  process.stdout.write(`${r.why ? `NOT PROVEN: ${r.why}` : r.summary}\n`);
  process.exit(r.why ? 1 : 0);
}
