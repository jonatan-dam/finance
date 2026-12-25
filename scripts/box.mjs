// The box for checks of the unattended runner: bubblewrap (bwrap) with no network and only the files
// a check needs. Tests are code that a session wrote, and the runner itself runs as the owner, so
// without the box they could reach the owner's logins. Everything that is not listed here does not
// exist in the box: the home folder is empty except for the repository, and the environment is
// reduced to ENV_KEEP. The box has its own localhost, so tests may use local servers.

import {
  existsSync,
  lstatSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  realpathSync,
} from "node:fs";
import { delimiter, dirname, join } from "node:path";
import { runLimited } from "./limits.mjs";

const ENV_KEEP = ["LANG", "LC_ALL", "LC_CTYPE", "TZ", "TERM", "CI", "NO_COLOR", "FORCE_COLOR"];
const SYSTEM = ["/bin", "/sbin", "/lib", "/lib32", "/lib64"];
const ETC = ["ssl", "ca-certificates", "passwd", "group", "hosts", "nsswitch.conf", "localtime"];
const ETC_MORE = ["timezone", "alternatives", "ld.so.cache", "ld.so.conf", "ld.so.conf.d"];
/** In the repository: read-only, because a test has no reason to change them. */
const READ_ONLY = [".git", ".claude", "scripts", ".githooks", ".github", "tools"];
/** In the repository: empty in the box (runner state, session logs, and what no session may read). */
const HIDDEN = [".claude/state", ".claude/runs", "secrets", "exports", "backups"];
const HIDDEN_FILES = [/^\.env/, /^config\/instance/];

/** The full path of a command, as the shell would find it, or null. */
export function findCommand(name, path) {
  if (name.includes("/")) return existsSync(name) ? realpathSync(name) : null;
  for (const d of String(path ?? "").split(delimiter))
    if (d && existsSync(join(d, name))) return realpathSync(join(d, name));
  return null;
}

/** What a command needs besides itself: the npm package it is in, else only the file. */
function commandFiles(file) {
  for (let d = dirname(file); d !== dirname(d); d = dirname(d)) {
    try {
      const { name } = JSON.parse(readFileSync(join(d, "package.json"), "utf8"));
      return typeof name === "string" && /pnpm|corepack/.test(name) ? d : file;
    } catch {} // no package.json here
  }
  return file;
}

/**
 * A command in the box: {bin, args, env} for spawn. root: the repository; cwd: where the command
 * runs (default root); write: more folders it may write (temporary copies); env: the runner's.
 */
export function boxed(
  { bwrap = "bwrap", root, cwd = root, write = [], env, extraEnv = {} },
  bin,
  args,
) {
  const file = findCommand(bin, env.PATH);
  if (!file) throw new Error(`${bin} was not found`);
  const node = realpathSync(process.execPath);
  const home = env.HOME || "/home/box";
  const a = ["--unshare-all", "--die-with-parent", "--new-session"];
  a.push("--ro-bind", "/usr", "/usr");
  for (const d of SYSTEM) {
    const st = lstatSync(d, { throwIfNoEntry: false });
    if (st?.isSymbolicLink()) a.push("--symlink", readlinkSync(d), d);
    else if (st) a.push("--ro-bind", d, d);
  }
  for (const f of [...ETC, ...ETC_MORE]) a.push("--ro-bind-try", `/etc/${f}`, `/etc/${f}`);
  a.push("--proc", "/proc", "--dev", "/dev", "--tmpfs", "/tmp", "--tmpfs", home);
  a.push("--ro-bind", node, node);
  const tool = commandFiles(file);
  if (tool !== node) a.push("--ro-bind", tool, tool);
  a.push("--bind", root, root);
  for (const d of READ_ONLY) if (existsSync(join(root, d))) a.push("--ro-bind", ...twice(root, d));
  for (const d of HIDDEN) if (existsSync(join(root, d))) a.push("--tmpfs", join(root, d));
  for (const f of hiddenFiles(root)) a.push("--ro-bind", "/dev/null", join(root, f));
  const modules = join(root, "node_modules"); // a link in a copy of the repository
  if (lstatSync(modules, { throwIfNoEntry: false })?.isSymbolicLink()) {
    const real = realpathSync(modules);
    a.push("--ro-bind", real, real);
  }
  for (const d of write) a.push("--bind", d, d);
  a.push("--chdir", cwd, "--", file, ...args);
  const kept = Object.fromEntries(
    ENV_KEEP.filter((k) => env[k] !== undefined).map((k) => [k, env[k]]),
  );
  const PATH = [...new Set([dirname(node), dirname(file), "/usr/local/bin", "/usr/bin", "/bin"])];
  return {
    bin: bwrap,
    args: a,
    env: { ...kept, ...extraEnv, HOME: home, PATH: PATH.join(delimiter), TMPDIR: "/tmp" },
  };
}

const twice = (root, d) => [join(root, d), join(root, d)];

/** Files of the repository's top level and config/ that must not be readable in the box. */
function hiddenFiles(root) {
  const names = (d) => (existsSync(join(root, d)) ? readdirSync(join(root, d)) : []);
  return [...names("."), ...names("config").map((n) => `config/${n}`)].filter(
    (f) =>
      HIDDEN_FILES.some((p) => p.test(f)) &&
      lstatSync(join(root, f), { throwIfNoEntry: false })?.isFile(),
  );
}

/** Why the box does not work on this machine, or null. */
export function boxProblem(box) {
  let c;
  try {
    c = boxed(box, process.execPath, ["-e", "0"]);
  } catch (e) {
    return e.message;
  }
  const r = runLimited(c.bin, c.args, { env: c.env, encoding: "utf8", limitMs: 30_000 });
  if (r.error) return `${c.bin}: ${r.error.code ?? r.error.message}`;
  return r.status === 0 ? null : `${c.bin}: ${(r.stderr ?? "").trim().split("\n")[0]}`;
}
