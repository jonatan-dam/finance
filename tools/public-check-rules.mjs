// Rule checks used by scripts/public-check.mjs: forbidden paths, fixture marker, GitHub
// Actions workflow lint, and commit author/committer emails. Pure functions; no git calls.
// Finding shape everywhere: {check, source, line, detail} (line may be null).

import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { redact } from "./patterns.mjs";

const CONFIG_PATH = join(dirname(fileURLToPath(import.meta.url)), "public-check.config.json");
export const MAX_FILE_BYTES = 512 * 1024;

// ---- forbidden paths --------------------------------------------------------------------

const PATH_RULES = [
  [/(^|\/)config\/instance/, "instance config"],
  [/(^|\/)[^/]+\.private\./, "*.private.* file"],
  [/(^|\/)\.env(\.[^/]*)?(\/|$)/, ".env file"],
  [/(^|\/)(secrets|exports|backups|\.cache|node_modules)\//, "forbidden directory"],
  [/(^|\/)CLAUDE\.local\.md$/, "local Claude notes"],
  [/(^|\/)\.claude\/(settings\.local\.json$|state\/|runs\/|\.cc-writes\/)/, "local Claude state"],
  [/(^|\/)[^/]*(trekk|tabell)[^/]*\.(txt|csv|zip|xml)$/i, "third-party data file"],
];
const inFixtures = (p) => /(^|\/)fixtures\//.test(p);

/**
 * Forbidden tracked paths.
 * @param {string[]} paths repo-relative, '/' separated
 * @param {Map<string, number>} [sizes] path -> bytes; when given, files > 512 KiB are flagged
 */
export function checkPaths(paths, sizes = null) {
  const findings = [];
  for (const p of paths) {
    for (const [re, why] of PATH_RULES) {
      if (re.test(p))
        findings.push({ check: "path", source: p, line: null, detail: `forbidden path (${why})` });
    }
    if (/(^|\/)[^/]*\.sqlite[^/]*$/.test(p) && !inFixtures(p)) {
      findings.push({
        check: "path",
        source: p,
        line: null,
        detail: "forbidden path (database outside fixtures/)",
      });
    }
    const size = sizes?.get(p);
    if (size > MAX_FILE_BYTES && !/(^|\/)pnpm-lock\.yaml$/.test(p)) {
      findings.push({
        check: "size",
        source: p,
        line: null,
        detail: `file larger than 512 KiB (${size} bytes)`,
      });
    }
  }
  return findings;
}

// ---- fixtures ---------------------------------------------------------------------------

export const isFixtureJson = (p) => /(^|\/)fixtures\/.*\.json$/.test(p);

/** fixtures/**\/*.json must parse and carry top-level "_synthetic": true. */
export function checkFixture(path, text) {
  if (!isFixtureJson(path)) return [];
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    return [{ check: "fixture", source: path, line: null, detail: "fixture is not valid JSON" }];
  }
  if (
    data === null ||
    typeof data !== "object" ||
    Array.isArray(data) ||
    data._synthetic !== true
  ) {
    return [
      {
        check: "fixture",
        source: path,
        line: null,
        detail: 'fixture lacks top-level "_synthetic": true',
      },
    ];
  }
  return [];
}

// ---- workflow lint ----------------------------------------------------------------------

export const isWorkflow = (p) => /(^|\/)\.github\/workflows\/[^/]+\.ya?ml$/.test(p);

/** Remove a trailing "# comment" (a '#' after whitespace, outside quotes). */
function stripComment(line) {
  let quote = null;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (quote) {
      if (c === quote) quote = null;
      continue;
    }
    if (c === '"' || c === "'") quote = c;
    else if (c === "#" && (i === 0 || /\s/.test(line[i - 1]))) return line.slice(0, i).trimEnd();
  }
  return line;
}

const indentOf = (l) => l.length - l.trimStart().length;
const DANGEROUS_TRIGGER = /\b(pull_request_target|workflow_run)\b/;
const UNTRUSTED_EXPR = /\$\{\{[^}]*\b(github\.event\.|github\.head_ref)/;
const PINNED_USES = /@[0-9a-f]{40}$/;
const PINNED_DOCKER = /^docker:\/\/.+@sha256:[0-9a-f]{64}$/;

/** Indexes of the lines after `i` that are blank or indented deeper than `col`. */
function blockAfter(raw, i, col) {
  const out = [];
  for (let j = i + 1; j < raw.length; j++) {
    if (raw[j].trim() !== "" && indentOf(raw[j]) <= col) break;
    out.push(j);
  }
  return out;
}

/** Line-based lint of a GitHub Actions workflow (no YAML parser). */
export function lintWorkflow(path, text) {
  const raw = text.split(/\r?\n/);
  const code = raw.map((l) => (/^\s*#/.test(l) ? "" : stripComment(l)));
  const findings = [];
  const flag = (i, detail) =>
    findings.push({ check: "workflow", source: path, line: i + 1, detail });
  let inOn = false;
  let hasPermissions = false;

  code.forEach((line, i) => {
    if (line.trim() === "") return;
    const top = indentOf(line) === 0;
    if (top) inOn = /^["']?on["']?\s*:/.test(line);
    if (top && /^permissions\s*:/.test(line)) hasPermissions = true;

    // (1) dangerous triggers: anywhere inside the on: section, or as a key elsewhere.
    const isKey = new RegExp(`^\\s*(-\\s+)?${DANGEROUS_TRIGGER.source}\\s*:`).test(line);
    if ((inOn && DANGEROUS_TRIGGER.test(line)) || isKey) {
      flag(i, `dangerous trigger ${DANGEROUS_TRIGGER.exec(line)[1]}`);
    }

    // (2) every remote action pinned to a full commit SHA.
    const uses = /^\s*(?:-\s+)?uses\s*:\s*(.+)$/.exec(line);
    if (uses) {
      const ref = uses[1].trim().replace(/^(["'])(.*)\1$/, "$2");
      if (!ref.startsWith("./") && !PINNED_DOCKER.test(ref) && !PINNED_USES.test(ref)) {
        flag(i, "uses: not pinned to a 40-hex commit SHA");
      }
    }

    // (4) untrusted event data interpolated into a run: script (inline or block).
    const run = /^(\s*(?:-\s+)?)run\s*:(.*)$/.exec(raw[i]);
    if (run) {
      const col = run[1].length;
      for (const j of [i, ...blockAfter(raw, i, col)]) {
        if (UNTRUSTED_EXPR.test(raw[j]))
          flag(j, "github.event / github.head_ref expression inside run:");
      }
    }

    // (5) no self-hosted runners.
    const runsOn = /^(\s*(?:-\s+)?)runs-on\s*:(.*)$/.exec(line);
    if (runsOn) {
      const lines = [i, ...blockAfter(code, i, runsOn[1].length)];
      if (lines.some((j) => /self-hosted/.test(code[j])))
        flag(i, "runs-on uses a self-hosted runner");
    }
  });

  // (3) explicit top-level permissions.
  if (!hasPermissions)
    findings.push({
      check: "workflow",
      source: path,
      line: null,
      detail: "missing top-level permissions:",
    });
  return findings;
}

// ---- commit emails ----------------------------------------------------------------------

export function loadConfig(path = CONFIG_PATH) {
  return JSON.parse(readFileSync(path, "utf8"));
}

export function authorAllowed(email, config = loadConfig()) {
  const e = String(email).toLowerCase();
  return (
    config.allowedAuthorEmails.includes(e) || new RegExp(config.allowedBotAuthorPattern).test(e)
  );
}

/** @param {{sha: string, authorEmail: string, committerEmail: string}[]} commits */
export function checkAuthorEmails(commits, config = loadConfig()) {
  const findings = [];
  for (const c of commits) {
    const source = `commit ${c.sha.slice(0, 10)}`;
    if (!authorAllowed(c.authorEmail, config)) {
      findings.push({
        check: "author",
        source,
        line: null,
        detail: `author email not allowed (${redact(c.authorEmail)})`,
      });
    }
    if (!config.allowedCommitterEmails.includes(String(c.committerEmail).toLowerCase())) {
      findings.push({
        check: "author",
        source,
        line: null,
        detail: `committer email not allowed (${redact(c.committerEmail)})`,
      });
    }
  }
  return findings;
}
