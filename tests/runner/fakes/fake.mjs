// Shared core of the fake binaries used by the runner tests (no tokens, no network).
// Each call appends {bin, argv, env (FINANCE_* only), cwd} as one JSON line to $FAKE_LOG, then
// plays the first unused entry of $FAKE_SCRIPT[bin] whose `match` (a regular expression over
// the arguments joined by spaces) fits. Entry fields, all optional:
//   match, repeat (never used up), exit (default 0), stdout (string or JSON value),
//   stream (array of objects, printed as JSON lines), stderr (string), actions (run in the cwd, in order):
//   {write: [path, text]} | {append: [path, text]} | {rm: path} | {commit: message}
//   helper: path (starts a process in its own process group that ignores SIGTERM and outlives this
//   one; its pid goes to that absolute path), hang: true (prints its output and then never ends)
// No matching entry: claude exits 97 (an unexpected session); gh and pnpm exit 0 silently.

import { execFileSync, spawn } from "node:child_process";
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";

export function fake(bin) {
  const argv = process.argv.slice(2);
  const env = Object.fromEntries(
    Object.entries(process.env).filter(([k]) => /^(?:FINANCE_|DISABLE_AUTOUPDATER$)/.test(k)),
  );
  appendFileSync(
    process.env.FAKE_LOG,
    `${JSON.stringify({ bin, argv, env, cwd: process.cwd() })}\n`,
  );
  const scriptFile = process.env.FAKE_SCRIPT;
  const usedFile = `${scriptFile}.used.json`;
  const script = JSON.parse(readFileSync(scriptFile, "utf8"))[bin] ?? [];
  const used = existsSync(usedFile) ? JSON.parse(readFileSync(usedFile, "utf8")) : {};
  const mine = used[bin] ?? [];
  const line = argv.join(" ");
  const i = script.findIndex(
    (e, k) => (e.repeat || !mine.includes(k)) && (!e.match || new RegExp(e.match).test(line)),
  );
  if (i < 0) {
    if (bin !== "claude") process.exit(0);
    process.stderr.write(`fake claude: no scripted step for: ${line}\n`);
    process.exit(97);
  }
  const e = script[i];
  if (!e.repeat) writeFileSync(usedFile, JSON.stringify({ ...used, [bin]: [...mine, i] }));
  for (const a of e.actions ?? []) {
    const [rel, text] = a.write ?? a.append ?? [];
    if (rel) {
      const p = join(process.cwd(), rel);
      mkdirSync(dirname(p), { recursive: true });
      (a.write ? writeFileSync : appendFileSync)(p, text);
    }
    if (a.rm) rmSync(join(process.cwd(), a.rm), { force: true });
    if (a.commit) {
      execFileSync("git", ["add", "-A"]);
      execFileSync("git", ["commit", "-q", "-m", a.commit]);
    }
  }
  if (e.helper) {
    const code = 'process.on("SIGTERM", () => {}); setInterval(() => {}, 1e6);';
    const p = spawn(process.execPath, ["-e", code], { detached: true, stdio: "ignore" });
    writeFileSync(e.helper, String(p.pid));
    p.unref();
  }
  if (e.stream) process.stdout.write(`${e.stream.map((m) => JSON.stringify(m)).join("\n")}\n`);
  else if (e.stdout !== undefined)
    process.stdout.write(typeof e.stdout === "string" ? e.stdout : JSON.stringify(e.stdout));
  if (e.stderr) process.stderr.write(e.stderr);
  if (e.hang) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0);
  process.exit(e.exit ?? 0);
}
