// gitleaks wrapper for scripts/public-check.mjs. Always runs with --redact --no-banner
// --ignore-gitleaks-allow and this repository's .gitleaks.toml, and fails closed: a missing
// binary or any non-zero exit is a finding. Findings never contain the secret.

import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const CONFIG = join(resolve(dirname(fileURLToPath(import.meta.url)), ".."), ".gitleaks.toml");

/**
 * Run gitleaks. Binary: $GITLEAKS_BIN or `gitleaks` on PATH.
 * @param {string[]} args subcommand and its arguments, e.g. ['dir', '.']
 * @param {{cwd?: string, input?: string, label?: (path: string) => string,
 *          withhold?: (text: string) => string}} [opts] label: how to print a file path;
 *        withhold: filter for raw output lines (private terms)
 * @returns {{check: string, source: string, line: number|null, detail: string}[]}
 */
export function runGitleaks(
  args,
  { cwd = process.cwd(), input, label = (p) => p, withhold = (t) => t } = {},
) {
  const bin = process.env.GITLEAKS_BIN || "gitleaks";
  const r = spawnSync(
    bin,
    [
      ...args,
      "--redact",
      "--no-banner",
      "--ignore-gitleaks-allow",
      "--config",
      CONFIG,
      "--report-format",
      "json",
      "--report-path",
      "-",
    ],
    { cwd, input, encoding: "utf8", maxBuffer: 1 << 28 },
  );
  if (r.error) {
    const detail =
      r.error.code === "ENOENT"
        ? "binary not found (failing closed)"
        : `could not run (${r.error.code})`;
    return [{ check: "gitleaks", source: "", line: null, detail }];
  }
  if (r.status === 0) return [];
  let leaks = null;
  try {
    leaks = JSON.parse(r.stdout);
  } catch {
    /* not a JSON report: fall back to raw output */
  }
  if (Array.isArray(leaks) && leaks.length) {
    return leaks.map((l) => ({
      check: "gitleaks",
      source: l.File ? label(l.File) : "stdin",
      line: l.StartLine ?? null,
      detail: `${l.RuleID}${l.Commit ? ` in commit ${l.Commit.slice(0, 10)}` : ""} (secret redacted)`,
    }));
  }
  const out = `${r.stdout}\n${r.stderr}`.trim().split("\n").slice(0, 40).join("\n");
  return [
    {
      check: "gitleaks",
      source: "",
      line: null,
      detail: `exit ${r.status ?? r.signal}\n${withhold(out)}`,
    },
  ];
}

/**
 * Copy exact file versions ([path, Buffer] pairs) to a temp dir, run `gitleaks dir` on it,
 * delete it. Used instead of scanning the work tree so that ignored files (local .env,
 * settings) are not scanned and staged content is scanned as staged.
 */
export function gitleaksFiles(files, opts = {}) {
  const tmp = mkdtempSync(join(process.env.TMPDIR || tmpdir(), "public-check-"));
  try {
    for (const [path, buf] of files) {
      mkdirSync(dirname(join(tmp, path)), { recursive: true });
      writeFileSync(join(tmp, path), buf);
    }
    return runGitleaks(["dir", "."], { ...opts, cwd: tmp });
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}
