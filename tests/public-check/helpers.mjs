// Shared test helpers: runtime generators for "real-looking" values (so no literal valid
// value is ever committed), temporary git repositories, a fake gitleaks, and a synthetic
// private-terms file. Everything is created under os.tmpdir().

import { execFileSync, spawnSync } from "node:child_process";
import { randomBytes, randomInt } from "node:crypto";
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { loadConfig } from "../../tools/public-check-rules.mjs";
import { normaliseTerm, termHashes } from "../../scripts/private-terms.mjs";

export const REPO = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
export const CHECK = join(REPO, "scripts", "public-check.mjs");
export const TERMS_CLI = join(REPO, "scripts", "private-terms.mjs");
export const HOOKS = join(REPO, ".githooks");
export const ALLOWED_EMAIL = loadConfig().allowedAuthorEmails[0];

/** Synthetic private terms used by the tests (numbered 1..n in this order). */
export const TERMS = ["zebrafjord", "Quillon Vettestad", "Blåbærbanken"];
/** True if any synthetic term (or a word of one) leaks into the output. */
export const leaksTerm = (out) => /zebrafjord|quillon|vettestad|blåbærbanken/i.test(out);

// ---- generators -------------------------------------------------------------------------

const randDigits = (n) => Array.from({ length: n }, () => randomInt(10)).join("");
const mod11 = (digits, weights) => {
  const k = 11 - (weights.reduce((s, w, i) => s + w * Number(digits[i]), 0) % 11);
  return k === 11 ? 0 : k; // 10 means "no valid control digit"
};
const W1 = [3, 7, 6, 1, 8, 9, 4, 5, 2];
const W2 = [5, 4, 3, 2, 7, 6, 5, 4, 3, 2];

/** A MOD11-valid 11-digit account number. */
export function genAccount() {
  for (;;) {
    const base = randDigits(10);
    const c = mod11(base, W2);
    if (c !== 10) return base + c;
  }
}

/** A national ID with valid control digits; synthetic=true adds 80 to the month (Tenor). */
export function genNationalId({ synthetic = false } = {}) {
  for (;;) {
    const day = String(randomInt(1, 29)).padStart(2, "0");
    const month = String(randomInt(1, 13) + (synthetic ? 80 : 0)).padStart(2, "0");
    const base = day + month + randDigits(2) + randDigits(3);
    const k1 = mod11(base, W1);
    if (k1 === 10) continue;
    const k2 = mod11(base + k1, W2);
    if (k2 !== 10) return base + k1 + k2;
  }
}

/** Luhn check digit computed independently of the library. */
function luhnDigit(partial) {
  let sum = 0;
  for (let i = 0; i < partial.length; i++) {
    let n = Number(partial[partial.length - 1 - i]);
    if (i % 2 === 0) {
      n *= 2;
      if (n > 9) n -= 9;
    }
    sum += n;
  }
  return (10 - (sum % 10)) % 10;
}

/** A Luhn-valid 16-digit card number starting with 4. */
export function genCard() {
  const partial = "4" + randDigits(14);
  return partial + luhnDigit(partial);
}

/** A mod-97-valid Norwegian IBAN for the given BBAN (11 digits). */
export function genIban(bban = genAccount()) {
  const check = 98 - Number(BigInt(`${bban}2324` + "00") % 97n); // N=23, O=24
  return `NO${String(check).padStart(2, "0")}${bban}`;
}

const b64url = (obj) => Buffer.from(JSON.stringify(obj)).toString("base64url");
export const genJwt = () =>
  `${b64url({ alg: "HS256", typ: "JWT" })}.${b64url({ sub: "synthetic-user" })}.${randomBytes(24).toString("base64url")}`;
export const genBearer = () => "Bearer " + randomBytes(24).toString("base64url");
export const pemHeader = (kind) => "-----BEGIN " + kind + "-----";

// ---- processes and repositories ---------------------------------------------------------

const tempDirs = [];
process.on("exit", () => {
  for (const d of tempDirs) rmSync(d, { recursive: true, force: true });
});
/** A new directory under os.tmpdir(), removed when the test process exits. */
export function tempDir(prefix = "pc-test-") {
  const d = mkdtempSync(join(tmpdir(), prefix));
  tempDirs.push(d);
  return d;
}

/** Git env isolated from the user's global/system config. */
export const GIT_ENV = {
  GIT_CONFIG_GLOBAL: "/dev/null",
  GIT_CONFIG_NOSYSTEM: "1",
  GIT_TERMINAL_PROMPT: "0",
};

export function git(cwd, args, env = {}) {
  return execFileSync("git", args, {
    cwd,
    env: { ...process.env, ...GIT_ENV, ...env },
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  });
}

/** Like git() but never throws: {status, out}. */
export function gitTry(cwd, args, env = {}) {
  const r = spawnSync("git", args, {
    cwd,
    env: { ...process.env, ...GIT_ENV, ...env },
    encoding: "utf8",
  });
  return { status: r.status, out: `${r.stdout}\n${r.stderr}` };
}

/** New repo with an allowed identity configured locally. */
export function makeRepo({ hooks = false } = {}) {
  const dir = tempDir("pc-repo-");
  git(dir, ["init", "-q", "-b", "main"]);
  git(dir, ["config", "user.name", "Test Owner"]);
  git(dir, ["config", "user.email", ALLOWED_EMAIL]);
  git(dir, ["config", "commit.gpgsign", "false"]);
  if (hooks) git(dir, ["config", "core.hooksPath", HOOKS]);
  return dir;
}

export function write(dir, rel, content) {
  const p = join(dir, rel);
  execFileSync("mkdir", ["-p", dirname(p)]);
  writeFileSync(p, content);
  return p;
}

/** Commit everything without hooks. */
export function commitAll(dir, message, env = {}) {
  git(dir, ["add", "-A"]);
  git(dir, ["commit", "-q", "--no-verify", "-m", message], env);
  return git(dir, ["rev-parse", "HEAD"]).trim();
}

let fakeDir;
/** Path to a fake gitleaks: exit 0, or exit 1 printing a redacted report. */
export function fakeGitleaks(fail = false) {
  fakeDir ??= tempDir("pc-fake-gitleaks-");
  const p = join(fakeDir, fail ? "gitleaks-fail" : "gitleaks-ok");
  writeFileSync(
    p,
    fail
      ? '#!/bin/sh\ncat >/dev/null\necho "Finding: REDACTED"\necho "leaks found: 1" >&2\nexit 1\n'
      : "#!/bin/sh\ncat >/dev/null\nexit 0\n",
  );
  chmodSync(p, 0o755);
  return p;
}

/** Write a terms file (current format: variant hashes per line) with a random salt. */
export function makeTermsFile(terms = TERMS) {
  const salt = randomBytes(32).toString("hex");
  const p = join(tempDir("pc-terms-"), "private-terms.hashes");
  const lines = terms.map((t) => termHashes(salt, normaliseTerm(t)).join(" "));
  writeFileSync(p, ["# finance private-terms v1", `salt ${salt}`, ...lines, ""].join("\n"), {
    mode: 0o600,
  });
  return p;
}

/** Env for running the scanner or hooks: fake gitleaks, isolated git, given terms file. */
export function scanEnv({ terms = null, gitleaks = fakeGitleaks(), extra = {} } = {}) {
  return {
    ...process.env,
    ...GIT_ENV,
    GITLEAKS_BIN: gitleaks,
    FINANCE_PRIVATE_TERMS: terms ?? join(tempDir("pc-noterms-"), "missing.hashes"),
    ...extra,
  };
}

/** Run public-check.mjs; returns {status, out} with stdout and stderr combined. */
export function runCheck(cwd, args, { env = scanEnv(), input } = {}) {
  const r = spawnSync(process.execPath, [CHECK, ...args], { cwd, env, input, encoding: "utf8" });
  return { status: r.status, out: `${r.stdout}\n${r.stderr}` };
}

/** Run git with a given env (for hook-driven commands); never throws. */
export function gitRun(cwd, args, env) {
  const r = spawnSync("git", args, { cwd, env, encoding: "utf8" });
  return { status: r.status, out: `${r.stdout}\n${r.stderr}` };
}
