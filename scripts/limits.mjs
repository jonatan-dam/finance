// Time limits for the processes the runner starts, and stopping a process with everything it
// started. Every limited process gets an id in FINANCE_RUN_ID, which all its descendants inherit,
// also those that leave its process group (servers, test workers, sandbox helpers). stopRun()
// finds them by that id in /proc (Linux only; elsewhere only the process itself is stopped).

import { spawn, spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";

/** Exit status of a command that was stopped at its limit (as coreutils' timeout has it). */
export const TIMED_OUT = 124;

const marked = (env, id) => ({
  ...env,
  FINANCE_RUN_ID: [env?.FINANCE_RUN_ID, id].filter(Boolean).join(" "), // a run inside a run
});

/** Running processes whose environment carries the id. */
function processesOf(id) {
  let pids = [];
  try {
    pids = readdirSync("/proc").filter((n) => /^\d+$/.test(n) && Number(n) !== process.pid);
  } catch {
    return [];
  }
  return pids.map(Number).filter((pid) => {
    try {
      return readFileSync(`/proc/${pid}/environ`, "utf8").includes(id);
    } catch {
      return false; // gone, or another user's
    }
  });
}

const sleepSync = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

/** Stop every process of a run: SIGTERM (git then removes its lock files), and SIGKILL after graceMs. */
export function stopRun(id, graceMs) {
  for (const signal of ["SIGTERM", "SIGKILL"]) {
    const end = Date.now() + graceMs;
    let left = processesOf(id);
    for (const pid of left) {
      try {
        process.kill(pid, signal);
      } catch {} // gone already
    }
    while (left.length && Date.now() < end) {
      sleepSync(50);
      left = processesOf(id);
    }
    if (!left.length) return;
  }
}

/**
 * spawnSync with a limit. At limitMs the process and everything it started are stopped, and the
 * result has timedOut: true. Without limitMs it is plain spawnSync.
 */
export function runLimited(bin, args, options = {}) {
  const { limitMs, graceMs = 5000, env = process.env, ...opts } = options;
  if (!limitMs) return { ...spawnSync(bin, args, { ...opts, env }), timedOut: false };
  const id = randomUUID();
  const r = spawnSync(bin, args, {
    ...opts,
    env: marked(env, id),
    timeout: Math.max(1, Math.ceil(limitMs)),
    killSignal: "SIGKILL", // a process that ignores SIGTERM would keep spawnSync waiting
  });
  const timedOut = r.error?.code === "ETIMEDOUT";
  if (timedOut) stopRun(id, graceMs);
  return { ...r, timedOut };
}

/**
 * Run a headless session: {code, timedOut}. At limitMs it is stopped with everything it started.
 * SIGTERM comes first here, so claude and its commands can clean up.
 */
export function runSession(bin, args, { limitMs, graceMs = 5000, env, ...opts }) {
  const id = randomUUID();
  return new Promise((resolve) => {
    let timedOut = false;
    const child = spawn(bin, args, { ...opts, env: marked(env, id) });
    const timer = setTimeout(() => {
      timedOut = true;
      stopRun(id, graceMs);
      child.kill("SIGKILL"); // where there is no /proc
    }, limitMs);
    const end = (code) => {
      clearTimeout(timer);
      resolve({ code, timedOut });
    };
    child.once("error", () => end(127));
    child.once("exit", (code) => end(code ?? 1));
  });
}
