// Best-effort Bash command analysis for guard.mjs. Not a shell parser: it splits a command
// into simple commands (on ; & | && || newlines, ( ) and $( ) / backticks), honours quotes and
// backslashes, and collects output redirect targets. The sandbox's denyWrite is the real guard.

/** @returns {{words: string[], redirects: string[]}[]} */
export function segments(cmd) {
  const segs = [];
  let seg = { words: [], redirects: [] };
  let word = null;
  let redirectNext = false;
  const endWord = () => {
    if (word === null) return;
    if (redirectNext) seg.redirects.push(word);
    else seg.words.push(word);
    word = null;
    redirectNext = false;
  };
  const endSeg = () => {
    endWord();
    if (seg.words.length || seg.redirects.length) segs.push(seg);
    seg = { words: [], redirects: [] };
  };
  for (let i = 0; i < cmd.length; i++) {
    const c = cmd[i];
    if (c === "\\" && i + 1 < cmd.length) word = (word ?? "") + cmd[++i];
    else if (c === "'") {
      const j = cmd.indexOf("'", i + 1);
      word = (word ?? "") + cmd.slice(i + 1, j === -1 ? cmd.length : j);
      i = j === -1 ? cmd.length : j;
    } else if (c === '"') {
      let j = i + 1;
      let s = "";
      for (; j < cmd.length && cmd[j] !== '"'; j++) {
        if (cmd[j] === "\\" && j + 1 < cmd.length) s += cmd[++j];
        else if (cmd[j] === "$" && cmd[j + 1] === "(")
          break; // $( ) inside quotes: split
        else if (cmd[j] === "`") break;
        else s += cmd[j];
      }
      word = (word ?? "") + s;
      i = cmd[j] === '"' ? j : j - 1;
    } else if (c === "$" && cmd[i + 1] === "(") {
      endSeg();
      i++;
    } else if (";&|()`\n".includes(c)) endSeg();
    else if (c === ">" || (c === "<" && cmd[i + 1] !== "(")) {
      if (word !== null && /^\d$/.test(word)) word = null; // 2>file
      endWord();
      while (cmd[i + 1] === ">" || cmd[i + 1] === "|" || cmd[i + 1] === "&") i++;
      if (c === ">" && cmd[i] === "&" && /\d/.test(cmd[i + 1] ?? ""))
        i++; // 2>&1
      else redirectNext = c === ">";
    } else if (/\s/.test(c)) endWord();
    else word = (word ?? "") + c;
  }
  endSeg();
  return segs;
}

/** Words after leading VAR=value assignments; the command name without its directory. */
export function commandOf(seg) {
  const w = seg.words;
  let i = 0;
  while (i < w.length && /^[A-Za-z_]\w*=/.test(w[i])) i++;
  return { name: (w[i] ?? "").split("/").pop(), args: w.slice(i + 1) };
}

/** For a git segment: {sub, globalOpts, args}; null if not git. */
export function gitParts(seg) {
  const { name, args } = commandOf(seg);
  if (name !== "git") return null;
  const globalOpts = [];
  let i = 0;
  for (; i < args.length && args[i].startsWith("-"); i++) {
    globalOpts.push(args[i]);
    if (["-C", "-c", "--git-dir", "--work-tree", "--namespace"].includes(args[i])) i++;
  }
  return { sub: args[i] ?? "", globalOpts, args: args.slice(i + 1) };
}

const PROTECTED_ENV = ["GITLEAKS_BIN", "FINANCE_PRIVATE_TERMS", "ROLES_FILE", "HOOKS_DIR"];
// `git commit` short options that take a value: the rest of a combined token is that value.
const COMMIT_ARG_FLAGS = "mFcCtuS";

/** Reasons a command tries to skip or weaken the git hooks and scanners ([] if none). */
export function bypassReasons(cmd) {
  const out = [];
  if (/--no-veri/.test(cmd)) out.push("--no-verify");
  if (/core\.hookspath/i.test(cmd)) out.push("core.hooksPath");
  if (/\bGIT_CONFIG_(?:COUNT|KEY_|VALUE_|PARAMETERS|GLOBAL|SYSTEM|NOSYSTEM)/.test(cmd))
    out.push("GIT_CONFIG_* environment");
  for (const v of PROTECTED_ENV) {
    const re = new RegExp(
      `(?:\\b${v}\\s*\\+?=|\\b(?:export|declare|typeset|unset|read)\\b[^\\n;&|]*\\b${v}\\b)`,
    );
    if (re.test(cmd)) out.push(`setting ${v}`);
  }
  if (/(?:^|[\s;&|(`])SKIP=/.test(cmd)) out.push("SKIP=");
  for (const seg of segments(cmd)) {
    const g = gitParts(seg);
    if (!g) continue;
    if (g.globalOpts.some((o) => o.startsWith("-c") || o.startsWith("--config-env")))
      out.push("git -c");
    if (g.sub !== "commit") continue;
    for (let i = 0; i < g.args.length; i++) {
      const t = g.args[i];
      if (!/^-[^-]/.test(t)) continue;
      for (let k = 1; k < t.length; k++) {
        if (t[k] === "n") {
          out.push("git commit -n");
          break;
        }
        if (COMMIT_ARG_FLAGS.includes(t[k])) {
          if (k === t.length - 1 && "mFcCt".includes(t[k])) i++; // value is the next word
          break;
        }
      }
    }
  }
  return [...new Set(out)];
}

const WRITE_ALL_ARGS = "rm rmdir unlink touch truncate tee chmod chown mkdir shred".split(" ");
const WRITE_LAST_ARG = ["cp", "mv", "install", "ln", "rsync"];

/** Paths a command may write (redirect targets and arguments of file-changing commands). */
export function writeTargets(cmd) {
  const out = [];
  for (const seg of segments(cmd)) {
    out.push(...seg.redirects);
    const { name, args } = commandOf(seg);
    const files = args.filter((a) => !a.startsWith("-"));
    const inPlace = args.some((a) => /^-[a-zA-Z]*i/.test(a) || a.startsWith("--in-place"));
    if (WRITE_ALL_ARGS.includes(name)) out.push(...files);
    else if ((name === "sed" || name === "perl") && inPlace) out.push(...editedFiles(args));
    else if (WRITE_LAST_ARG.includes(name) && files.length) out.push(files.at(-1));
    else if (name === "dd")
      out.push(...args.filter((a) => a.startsWith("of=")).map((a) => a.slice(3)));
  }
  return out.filter((p) => p && p !== "/dev/null");
}

/** Files of `sed -i` / `perl -pi`: skip the script (first word, or the value of -e/-f). */
function editedFiles(args) {
  const files = [];
  let script = false;
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (/^(-[a-zA-Z]*[ef]|--expression|--file)$/.test(a)) {
      i++;
      script = true;
    } else if (!a.startsWith("-")) files.push(a);
  }
  return script ? files : files.slice(1);
}

// Fail-closed mode only. Commands that can run other programs or write files are left out
// (find, rg --pre, file -C, git grep -O, git diff --output, ...).
const READ_ONLY = "ls cat head tail wc grep pwd echo true which stat du df date whoami".split(" ");
const READ_ONLY_GIT = ["status", "diff", "log", "show", "rev-parse", "ls-files", "blame"];

/** True if every simple command is on the read-only list and nothing is redirected to a file. */
export function readOnly(cmd) {
  const segs = segments(cmd);
  return segs.every((seg) => {
    if (seg.redirects.some((r) => r !== "/dev/null")) return false;
    if (/^[A-Za-z_]\w*=/.test(seg.words[0] ?? "")) return false;
    const { name } = commandOf(seg);
    if (name === "git") {
      const g = gitParts(seg);
      return READ_ONLY_GIT.includes(g.sub) && !g.args.some((x) => x.startsWith("--output"));
    }
    return READ_ONLY.includes(name);
  });
}
