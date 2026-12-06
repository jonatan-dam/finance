#!/usr/bin/env node
// public-check: the single scanner that keeps private data out of this public repository.
// Library (scanText, checkPaths, checkFixture, lintWorkflow, checkAuthorEmails, runGitleaks)
// and CLI (modes: --tree | --staged | --message <file> | --range <revs> [--branch <name>] |
// --history | --stdin [--label <name>]; modifiers: --no-private-terms --json --quiet).
// Output never contains a private term or an unredacted secret: findings name a term only by
// its number, pattern hits are redacted, and paths that themselves leak are withheld.
// Exit: 0 pass, 1 findings, 2 usage or git error.

import { execFileSync } from "node:child_process";
import { lstatSync, readFileSync } from "node:fs";
import { gitleaksFiles, runGitleaks } from "../tools/gitleaks.mjs";
import { detectPatterns, redact } from "../tools/patterns.mjs";
import {
  authorAllowed,
  checkAuthorEmails,
  checkFixture,
  checkPaths,
  isFixtureJson,
  isWorkflow,
  lintWorkflow,
} from "../tools/public-check-rules.mjs";
import { hashTerm, loadPrivateTerms } from "./private-terms.mjs";

export { checkAuthorEmails, checkFixture, checkPaths, lintWorkflow, runGitleaks };

// ---- private-term candidates ------------------------------------------------------------

const NON_WORD = /[^\p{L}\p{N}]+/u;
const EDGE_PUNCT = /^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu;

/**
 * All candidate strings in the text -> set of 1-based lines where they start. Matches the
 * term variants of scripts/private-terms.mjs. Linear: at most ~5 candidates per word per list.
 */
function termCandidates(text) {
  const a = []; // whitespace tokens, edge punctuation stripped
  const b = []; // tokens split on every non-letter/non-digit run
  text.split("\n").forEach((raw, i) => {
    const norm = raw.normalize("NFKC").toLowerCase();
    for (const t of norm.split(/\s+/)) {
      const s = t.replace(EDGE_PUNCT, "");
      if (s) a.push([s, i + 1]);
    }
    for (const t of norm.split(NON_WORD)) if (t) b.push([t, i + 1]);
  });
  const out = new Map();
  const add = (cand, line) => {
    if (!out.has(cand)) out.set(cand, new Set());
    out.get(cand).add(line);
  };
  for (const list of [a, b]) {
    for (let i = 0; i < list.length; i++) {
      add(list[i][0], list[i][1]);
      for (let n = 2; n <= 5 && i + n <= list.length; n++) {
        add(
          list
            .slice(i, i + n)
            .map((w) => w[0])
            .join(" "),
          list[i][1],
        );
      }
    }
  }
  // (e) runs of 2..5 purely numeric words of list b, joined with nothing: "1234 56 78901",
  // "1234-56-78901" and "1234.56.78901" all yield "12345678901" (a term's digits variant).
  for (let i = 0; i < b.length; i++) {
    let joined = b[i][0];
    for (let n = 2; n <= 5 && i + n <= b.length && /^\p{N}+$/u.test(joined); n++) {
      if (!/^\p{N}+$/u.test(b[i + n - 1][0])) break;
      joined += b[i + n - 1][0];
      add(joined, b[i][1]);
    }
  }
  return out;
}

/**
 * Scan text for pattern hits and private terms.
 * @param {string} text
 * @param {{source?: string, privateTerms?: {salt: string, hashes: Map<string, number>}|null,
 *          kind?: 'repo'|'prompt', lineMap?: number[]}} [opts] lineMap: text line -> real line
 * @returns {{check: string, source: string, line: number, detail: string}[]}
 */
export function scanText(
  text,
  { source = "text", privateTerms = null, kind = "repo", lineMap = null } = {},
) {
  const real = (line) => (lineMap ? lineMap[line - 1] : line);
  const findings = detectPatterns(text, { kind }).map((p) => ({
    check: p.id,
    source,
    line: real(p.line),
    detail: `value ${p.redacted} (column ${p.column})`,
  }));
  if (privateTerms) {
    const seen = new Set();
    for (const [cand, lines] of termCandidates(text)) {
      const n = privateTerms.hashes.get(hashTerm(privateTerms.salt, cand));
      if (!n) continue;
      for (const line of lines) {
        if (seen.has(`${n}:${line}`)) continue;
        seen.add(`${n}:${line}`);
        findings.push({
          check: "private-term",
          source,
          line: real(line),
          detail: `private term #${n}`,
        });
      }
    }
  }
  return findings.sort((x, y) => x.line - y.line);
}

// ---- helpers ----------------------------------------------------------------------------

function git(args, opts = {}) {
  return execFileSync("git", ["-c", "core.quotePath=false", ...args], {
    maxBuffer: 1 << 30,
    stdio: ["ignore", "pipe", "pipe"],
    ...opts,
  });
}
const gitText = (args) => git(args).toString("utf8");
const nulList = (buf) => buf.toString("utf8").split("\0").filter(Boolean);
const isBinary = (buf) => buf.subarray(0, 8192).includes(0);

/** Per-run state: loaded terms, findings, and labels for paths that must not be printed. */
function makeContext(terms) {
  const ctx = { terms, findings: [], labels: new Map() };
  ctx.add = (list) => ctx.findings.push(...list);
  ctx.label = (path) => {
    if (!ctx.labels.has(path)) {
      const hits = scanText(path, { source: "path", privateTerms: terms });
      let label = path;
      if (hits.length) {
        label = `[path withheld #${[...ctx.labels.values()].filter((l) => l.startsWith("[")).length + 1}]`;
        const what = [
          ...new Set(hits.map((h) => (h.check === "private-term" ? h.detail : h.check))),
        ];
        ctx.findings.push({
          check: "path-name",
          source: label,
          line: null,
          detail: `path contains ${what.join(", ")}`,
        });
      }
      ctx.labels.set(path, label);
    }
    return ctx.labels.get(path);
  };
  ctx.relabel = (list) => list.map((f) => ({ ...f, source: ctx.label(f.source) }));
  /** Replace any output line that leaks a term or pattern. */
  ctx.withhold = (text) =>
    text
      .split("\n")
      .map((l) => (scanText(l, { privateTerms: terms }).length ? "[line withheld]" : l))
      .join("\n");
  return ctx;
}

/** Content checks for one file version. */
function scanFile(ctx, path, buf, source = ctx.label(path)) {
  if (isBinary(buf)) return;
  const text = buf.toString("utf8");
  ctx.add(scanText(text, { source, privateTerms: ctx.terms }));
  const rel = (list) => list.map((f) => ({ ...f, source }));
  if (isFixtureJson(path)) ctx.add(rel(checkFixture(path, text)));
  if (isWorkflow(path)) ctx.add(rel(lintWorkflow(path, text)));
}

// ---- modes ------------------------------------------------------------------------------

function modeTree(ctx) {
  const tracked = new Set(nulList(git(["ls-files", "-z"])));
  const listed = [
    ...new Set([...tracked, ...nulList(git(["ls-files", "-z", "-o", "--exclude-standard"]))]),
  ];
  const files = [];
  const pathsToCheck = [];
  const sizes = new Map();
  for (const p of listed) {
    let st;
    try {
      st = lstatSync(p);
    } catch {
      continue;
    } // deleted in the work tree
    if (st.isSymbolicLink() && tracked.has(p)) pathsToCheck.push(p);
    if (!st.isFile()) continue; // symlinks, devices (sandbox /dev/null mounts), FIFOs, dirs
    pathsToCheck.push(p);
    sizes.set(p, st.size);
    files.push([p, readFileSync(p)]);
  }
  ctx.add(ctx.relabel(checkPaths(pathsToCheck, sizes)));
  for (const [p, buf] of files) scanFile(ctx, p, buf);
  ctx.add(gitleaksFiles(files, { label: ctx.label, withhold: ctx.withhold }));
}

function modeStaged(ctx) {
  const staged = nulList(git(["diff", "--cached", "--name-only", "-z", "--diff-filter=ACMR"]));
  const index = new Map();
  for (const entry of nulList(git(["ls-files", "-s", "-z"]))) {
    const m = /^(\d+) ([0-9a-f]+) \d\t(.*)$/s.exec(entry);
    if (m) index.set(m[3], { mode: m[1], sha: m[2] });
  }
  const files = [];
  const sizes = new Map();
  for (const p of staged) {
    const e = index.get(p);
    if (!e || e.mode === "160000") continue; // submodule pointer: no content
    const buf = git(["cat-file", "blob", e.sha]);
    sizes.set(p, buf.length);
    files.push([p, buf]);
  }
  ctx.add(ctx.relabel(checkPaths(staged, sizes)));
  for (const [p, buf] of files) scanFile(ctx, p, buf);
  let email = "";
  try {
    email = gitText(["config", "user.email"]).trim();
  } catch {
    /* unset */
  }
  if (!authorAllowed(email)) {
    ctx.add([
      {
        check: "author",
        source: "git config user.email",
        line: null,
        detail: `not an allowed author email (${redact(email)})`,
      },
    ]);
  }
  ctx.add(gitleaksFiles(files, { label: ctx.label, withhold: ctx.withhold }));
}

function modeMessage(ctx, file) {
  const lines = [];
  for (const l of readFileSync(file, "utf8").split("\n")) {
    if (/^# -+ >8 -+$/.test(l)) break; // `git commit -v` scissors: the diff follows
    lines.push(l.startsWith("#") ? "" : l);
  }
  ctx.add(scanText(lines.join("\n"), { source: "commit-message", privateTerms: ctx.terms }));
}

/** Added lines per file from `git show --unified=0`: Map path -> {text, lineMap}. */
function addedLines(sha) {
  const diff = gitText([
    "show",
    "--format=",
    "--unified=0",
    "--no-color",
    "--no-ext-diff",
    "--no-textconv",
    "--diff-merges=first-parent",
    "--src-prefix=a/",
    "--dst-prefix=b/",
    sha,
  ]);
  const files = new Map();
  let cur = null;
  let lineNo = 0;
  for (const l of diff.split("\n")) {
    if (l.startsWith("+++ ")) {
      const p = l.slice(4).replace(/^"(.*)"$/, "$1");
      cur = p.startsWith("b/") ? { path: p.slice(2), lines: [], map: [] } : null;
      if (cur) files.set(cur.path, cur);
    } else if (l.startsWith("@@")) {
      lineNo = Number(/\+(\d+)/.exec(l)?.[1] ?? 0);
    } else if (cur && l.startsWith("+")) {
      cur.lines.push(l.slice(1));
      cur.map.push(lineNo++);
    }
  }
  return files;
}

function modeRange(ctx, revs, branch) {
  const commits = gitText(["rev-list", ...revs])
    .split("\n")
    .filter(Boolean);
  const meta = [];
  for (const sha of commits) {
    const short = sha.slice(0, 10);
    const [authorEmail, committerEmail, message] = gitText([
      "show",
      "-s",
      "--format=%ae%x00%ce%x00%B",
      sha,
    ]).split("\0");
    meta.push({ sha, authorEmail, committerEmail });
    ctx.add(scanText(message, { source: `commit ${short} message`, privateTerms: ctx.terms }));
    const paths = nulList(
      git([
        "show",
        "--format=",
        "--name-only",
        "-z",
        "--diff-filter=ACMR",
        "--diff-merges=first-parent",
        sha,
      ]),
    );
    ctx.add(checkPaths(paths).map((f) => ({ ...f, source: `${short}:${ctx.label(f.source)}` })));
    for (const [path, { lines, map }] of addedLines(sha)) {
      ctx.add(
        scanText(lines.join("\n"), {
          source: `${short}:${ctx.label(path)}`,
          privateTerms: ctx.terms,
          lineMap: map,
        }),
      );
    }
    for (const path of paths.filter((p) => isWorkflow(p) || isFixtureJson(p))) {
      const text = gitText(["show", `${sha}:${path}`]);
      const src = `${short}:${ctx.label(path)}`;
      ctx.add(
        [...checkFixture(path, text), ...(isWorkflow(path) ? lintWorkflow(path, text) : [])].map(
          (f) => ({ ...f, source: src }),
        ),
      );
    }
  }
  ctx.add(checkAuthorEmails(meta));
  if (branch) ctx.add(scanText(branch, { source: "branch", privateTerms: ctx.terms }));
  ctx.add(
    runGitleaks(["git", `--log-opts=${revs.join(" ")}`, "."], {
      label: ctx.label,
      withhold: ctx.withhold,
    }),
  );
}

function modeHistory(ctx) {
  modeRange(ctx, ["--all"]);
  for (const ref of gitText(["for-each-ref", "--format=%(refname:short)"])
    .split("\n")
    .filter(Boolean)) {
    ctx.add(scanText(ref, { source: "ref-name", privateTerms: ctx.terms }));
  }
  modeTree(ctx);
}

function modeStdin(ctx, label) {
  const text = readFileSync(0, "utf8");
  ctx.add(scanText(text, { source: label || "stdin", privateTerms: ctx.terms }));
  ctx.add(runGitleaks(["stdin"], { input: text, withhold: ctx.withhold }));
}

// ---- CLI --------------------------------------------------------------------------------

const USAGE =
  "usage: public-check.mjs [--tree | --staged | --message <file> | --range <revs> [--branch <name>] | --history | --stdin [--label <name>]] [--no-private-terms] [--json] [--quiet]";

function parseArgs(argv) {
  const o = { modes: [], terms: true, json: false, quiet: false };
  const value = (i) => {
    if (argv[i + 1] === undefined) throw new Error(`${argv[i]} needs a value`);
    return argv[i + 1];
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (["--tree", "--staged", "--history", "--stdin"].includes(a)) o.modes.push(a.slice(2));
    else if (a === "--message") {
      o.modes.push("message");
      o.file = value(i++);
    } else if (a === "--range") {
      o.modes.push("range");
      o.revs = value(i++).trim().split(/\s+/).filter(Boolean);
    } else if (a === "--branch") o.branch = value(i++);
    else if (a === "--label") o.label = value(i++);
    else if (a === "--no-private-terms") o.terms = false;
    else if (a === "--json") o.json = true;
    else if (a === "--quiet") o.quiet = true;
    else throw new Error(`unknown argument ${a}`);
  }
  if (o.modes.length === 0) o.modes.push("tree");
  if (o.modes.length > 1) throw new Error("give exactly one mode");
  if (o.branch && o.modes[0] !== "range") throw new Error("--branch only with --range");
  if (o.label && o.modes[0] !== "stdin") throw new Error("--label only with --stdin");
  if (o.revs && o.revs.length === 0) throw new Error("--range needs revisions");
  return o;
}

function formatFinding(f) {
  if (!f.source) return `public-check: ${f.check}: ${f.detail}`;
  return `public-check: ${f.check} ${f.source}${f.line ? `:${f.line}` : ""} ${f.detail}`;
}

function main(argv) {
  let o;
  try {
    o = parseArgs(argv);
  } catch (e) {
    console.error(`public-check: ${e.message}\n${USAGE}`);
    return 2;
  }
  let terms = null;
  const loadErrors = [];
  if (o.terms) {
    try {
      terms = loadPrivateTerms();
    } catch (e) {
      loadErrors.push({ check: "private-terms", source: "", line: null, detail: e.message });
    }
  }
  const ctx = makeContext(terms);
  ctx.add(loadErrors);
  try {
    const mode = o.modes[0];
    if (mode === "tree") modeTree(ctx);
    else if (mode === "staged") modeStaged(ctx);
    else if (mode === "message") modeMessage(ctx, o.file);
    else if (mode === "range") modeRange(ctx, o.revs, o.branch);
    else if (mode === "history") modeHistory(ctx);
    else modeStdin(ctx, o.label);
  } catch (e) {
    const why = ctx.withhold(e.stderr?.length ? e.stderr.toString().trim() : e.message);
    console.error(`public-check: error (failing closed): ${why}`);
    return 2;
  }
  const findings = ctx.findings;
  if (o.json) {
    console.log(JSON.stringify({ ok: findings.length === 0, findings }));
  } else {
    for (const f of findings) console.log(formatFinding(f));
    if (findings.length) console.log(`public-check: FAIL (${findings.length} findings)`);
    else if (!o.quiet) console.log(`public-check: PASS (${o.modes[0]})`);
  }
  return findings.length ? 1 : 0;
}

if (import.meta.main) process.exitCode = main(process.argv.slice(2));
