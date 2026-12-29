#!/usr/bin/env node
// Proof that new tests can pass and can fail (pnpm test:prove; the runner runs the same code
// before the tests gate). The test-writer prepares it in the gitignored .scratch/:
//   .scratch/impl/<path>   a throwaway implementation, laid over the tree (none if the code exists)
//   .scratch/broken.json   [{name, file, find, replace, signal?: "types"}]: one deliberate fault
//                          each; find occurs exactly once in file (after the overlay)
// Rules: with the implementation the type check and every test in the changed test files pass; and
// every new test then fails on the committed stubs or on a fault. Lint and all other tests must hold
// with the implementation too (tests that already fail on the base commit do not count). A fault with signal "types" must
// break the type check of a test file, and counts for the tests of that file. In a changed file,
// tests whose names existed before need no proof, but the file needs at least one proven test.
// Everything runs in a temporary copy that is removed afterwards; the working tree is not changed.
// Usage: pnpm test:prove [--base <rev>] (default: $FINANCE_TESTS_BASE, else the merge base with main).

import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync } from "node:fs";
import { lstatSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { stripVTControlCharacters } from "node:util";
import { runLimited } from "./limits.mjs";

export const SCRATCH = ".scratch";
const TEST = /\.test\.[cm]?[jt]s$/; // never implementation
const VITEST = /\.test\.ts$/; // the tool tests (*.test.mjs) run with node --test and are the owner's
/** A path a throwaway implementation or a fault may change: what the implementer may write. */
const isCode = (f) =>
  f === "config/example.json" ||
  /^src\/[^/.]+\/systemd\/[^/]+\.(service|timer|target)$/.test(f) ||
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
    no(`${args.find((a) => /^(vitest|tsc|eslint)$/.test(a)) ?? bin} was stopped at its time limit`);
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
const SLOW_MS = 1000; // vitest stops a test without a limit of its own after 5 s, sooner reached under load

/**
 * Run vitest on files in dir (all test files if there are none): Map(file -> Map(full test name ->
 * result)), from its JSON report. exec(dir, args) runs `pnpm exec <args>`.
 * Result: true passed, false failed, null skipped; tests that share a name count as one.
 * The map's `slow` holds [file, text] of every test that took longer than SLOW_MS.
 */
function runVitest(dir, exec, tests) {
  const out = join(dir, REPORT);
  rmSync(out, { force: true });
  exec(dir, ["vitest", "run", "--reporter=json", `--outputFile=${REPORT}`, ...tests]);
  const files = Object.assign(new Map(), { slow: [] });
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
    const file = relative(dir, resolve(dir, f.name)).split("\\").join("/");
    files.set(file, tests);
    for (const t of f.assertionResults ?? [])
      if (t.duration > SLOW_MS)
        files.slow.push([file, `${file} > ${t.fullName} (${(t.duration / 1000).toFixed(1)} s)`]);
  }
  return files;
}

/**
 * Prove the test files changed since `base`. Returns {why, summary}: why is null when every rule
 * holds, else what is missing; summary is one line for the tests gate. limitMs: time limit per
 * vitest, tsc or eslint run (none by default). wrap(dir, bin, args) gives {bin, args, env} for the
 * commands that run code of the copy in `dir` (the box of an unattended run).
 */
export function proveTests({ root, base, pnpm = "pnpm", env = process.env, limitMs, wrap }) {
  const temp = [];
  const tempDir = () => {
    const d = realpathSync(mkdtempSync(join(tmpdir(), "prove-tests-")));
    temp.push(d);
    return d;
  };
  try {
    return { why: null, summary: prove({ root, base, pnpm, env, limitMs, wrap, tempDir }) };
  } catch (e) {
    if (e instanceof Unproven) return { why: e.message, summary: null };
    throw e;
  } finally {
    for (const d of temp) rmSync(d, { recursive: true, force: true });
  }
}

function prove({ root, base, pnpm, env, limitMs, wrap, tempDir }) {
  const exec = (dir, args) => {
    const c = wrap?.(dir, pnpm, [...EXEC, ...args]) ?? { bin: pnpm, args: [...EXEC, ...args], env };
    return sh(dir, c.env, c.bin, c.args, limitMs);
  };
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

  let unpacked = null; // baseDir()
  const dir = tempDir();
  for (const f of tree) {
    // regular files only: the sandbox puts placeholder devices at some names
    const st = lstatSync(join(root, f), { throwIfNoEntry: false });
    if (!f.startsWith("docs/") && st?.isFile()) cpSync(join(root, f), join(dir, f));
  }
  const modules = join(root, "node_modules");
  if (existsSync(modules)) symlinkSync(realpathSync(modules), join(dir, "node_modules"));
  const vitest = () => runVitest(dir, exec, files);
  const tsc = () => exec(dir, ["tsc", "--noEmit", "--pretty", "false"]);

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
  const old = namesAtBase();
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

  // 3. Lint and all tests hold as well: a change can break a test in a file it did not touch.
  const lint = exec(dir, ["eslint", "."]);
  if (lint.status !== 0) {
    const text = stripVTControlCharacters(`${lint.stdout}\n${lint.stderr}`); // coloured in a terminal
    const lines = text.split("\n").map((l) => l.trim());
    const problems = lines.filter(Boolean).map((l) => l.replace(`${dir}/`, ""));
    no(`lint fails ${where}: ${list(problems, 8)}`);
  }
  const all = runVitest(dir, exec, []);
  if (!all.size) no(`the run of all tests ${where} gave no report`);
  const broken = failing(all);
  if (broken.size) {
    const had = [...new Set(broken.values())].filter(atBase);
    const before = failing(had.length ? runVitest(baseDir(), exec, had) : new Map());
    const caused = [...broken.keys()].filter((name) => !before.has(name));
    if (caused.length)
      no(`${caused.length} tests fail ${where} when all tests run: ${list(caused)}`);
  }

  // 4. Every new test fails on the stubs or on a fault. A file that does not load proves nothing.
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
  const slow = good.slow.filter(([f]) => files.includes(f)).map(([, text]) => text);
  return (
    `Proof: ${total} tests in ${files.length} files pass ${where}. Shown to fail: ` +
    `${proven.stubs.size} on the stubs, ${only("faults", "stubs")} on ` +
    `${faults.filter((b) => !b.signal).length} deliberate faults, ` +
    `${only("types", "stubs", "faults")} by the type check only. ` +
    `Not checked (names that existed before): ${same}. ` +
    `Slow (over ${SLOW_MS / 1000} s): ${slow.length ? list(slow) : "none"}.`
  );

  /** The failed tests of a report, and the files that did not load: Map(name -> file). */
  function failing(report) {
    const out = new Map();
    for (const [f, tests] of report) {
      if (!tests.size) out.set(`${f} (did not load)`, f);
      for (const [name, ok] of tests) if (ok === false) out.set(`${f} > ${name}`, f);
    }
    return out;
  }
  function atBase(f) {
    return sh(root, env, "git", ["cat-file", "-e", `${base}:${f}`]).status === 0;
  }
  /** The base commit in a folder of its own, unpacked once. */
  function baseDir() {
    if (unpacked) return unpacked;
    const at = tempDir();
    const tar = join(at, "base.tar");
    git(["archive", "-o", tar, base]);
    if (sh(at, env, "tar", ["-xf", tar]).status !== 0) no("tar could not unpack the base commit");
    if (existsSync(modules)) symlinkSync(realpathSync(modules), join(at, "node_modules"));
    unpacked = at;
    return at;
  }
  /** Names of the tests that the changed files had at the base commit; no entry for a new file. */
  function namesAtBase() {
    const had = files.filter(atBase);
    if (!had.length) return new Map();
    const report = runVitest(baseDir(), exec, had);
    return new Map([...report].map(([f, tests]) => [f, new Set(tests.keys())]));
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
