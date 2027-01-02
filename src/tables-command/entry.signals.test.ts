// T208 entry file of the tables command: signals (src/tables-command/SPEC.md § Entry file, § Stop signal and longest time,
// § Effect on the directory; ADR 0017; acceptance criteria TE8, TE9 and TE10). A copy of the program with the half server,
// which sends the headers and the first 1000 bytes of the zip and then nothing more, or with the whole zip.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { tempDir } from "../../tests/helpers/files.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  FLAG,
  GENEROUS_MS,
  listeningPorts,
  pause,
  startNode,
  waitUntil,
} from "../../tests/helpers/push-entry.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { namesIn, tree } from "../../tests/helpers/store-backup.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  alreadyPresent,
  configure,
  downloaded,
  putFile,
  type World,
  zipPath,
} from "../../tests/helpers/tables-command.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  ANSWER,
  doneWith,
  endedBy,
  installTablesEntryCleanup,
  LARGE_TEXT,
  machine,
  runCopy,
  startCopy,
  startWaiting,
} from "../../tests/helpers/tables-entry.js";

installTablesEntryCleanup();

const ZIP_NAME = "withholding-tables-2030.zip";
/** `.withholding-tables-<year>.<random id>.tmp` */
const TEMPORARY_NAME = /^\.withholding-tables-2030\.[^.]+\.tmp$/;

const isValid = (w: World): boolean => readFileSync(zipPath(w.tablesDir)).equals(w.zip);

describe("TE8 a stop signal, sent once while the copy waits for the rest of the body", {
  timeout: GENEROUS_MS,
}, () => {
  const WITHIN_MS = 5_000;

  describe.each([
    { directory: "an empty directory", invalidFile: false },
    { directory: "a file of the year that is not valid", invalidFile: true },
  ])("with $directory", ({ invalidFile }) => {
    it.each(["SIGINT", "SIGTERM", "SIGHUP"] as const)(
      "%s ends the process by that signal within 5 s, with no output and the directory unchanged; the next command, with the whole zip, gives the line of E15",
      async (signal) => {
        const m = await machine();
        const { w, copy, server } = m;
        if (invalidFile) putFile(w, Buffer.from("synthetic, not a zip"));
        const before = tree(w.base);

        const command = await startWaiting(m);
        expect(command.child.kill(signal)).toBe(true);
        const ended = await Promise.race([
          command.outcome,
          pause(WITHIN_MS).then(() => "still running"),
        ]);
        expect(ended).toEqual(endedBy(signal));
        expect(tree(w.base)).toEqual(before);

        server.reply(() => ANSWER.whole(w.zip));
        expect(await runCopy(w, copy)).toEqual(doneWith(downloaded(w.zip.length)));
        expect(namesIn(w.tablesDir)).toEqual([ZIP_NAME]);
        expect(isValid(w)).toBe(true);
      },
    );
  });
});

describe("TE9 ended with SIGTERM at 12 moments, spread over the time that a whole command takes", {
  timeout: 2 * GENEROUS_MS,
}, () => {
  const MOMENTS = 12;

  // The moments go evenly from the start to just before the usual end. A command that is done before its moment comes was
  // faster than those before it: it is not counted, and the moment is tried again with the shorter time.
  it("with a zip of more than 1 MiB, the file of the year is missing or valid each time, beside it is at most one temporary file, and after the next command, which gives 0, the file is valid", async () => {
    const { w: first, copy } = await machine({ text: LARGE_TEXT });
    const size = first.zip.length;
    expect(size).toBeGreaterThan(1_048_576);
    let dirs = 0;
    /** The same machine with a new, empty tables directory. */
    const withNewDirectory = (): World => {
      dirs += 1;
      const w = { ...first, tablesDir: join(first.base, `tables-${String(dirs)}`) };
      mkdirSync(w.tablesDir, { mode: 0o700 });
      configure(w);
      return w;
    };

    const whole = startCopy(withNewDirectory(), copy);
    expect(await whole.outcome).toEqual(doneWith(downloaded(size)));
    let wholeMs = whole.took();
    let ended = 0;
    for (let tries = 0; ended < MOMENTS; tries += 1) {
      if (tries === 5 * MOMENTS) throw new Error(`only ${String(ended)} commands could be ended`);
      const w = withNewDirectory();
      const command = startCopy(w, copy);
      await pause((wholeMs * ended) / MOMENTS);
      command.child.kill("SIGTERM");
      const outcome = await command.outcome;
      if (outcome.signal === null) {
        expect(outcome).toEqual(doneWith(downloaded(size)));
        wholeMs = Math.min(wholeMs, command.took());
      } else {
        // At most the line on stdout is there already.
        expect(["", doneWith(downloaded(size)).out]).toContain(outcome.out);
        expect({ ...outcome, out: "" }).toEqual(endedBy("SIGTERM"));
        ended += 1;
      }

      const stored = existsSync(zipPath(w.tablesDir));
      if (stored) expect(isValid(w), "the file of the year is valid").toBe(true);
      const others = namesIn(w.tablesDir).filter((name) => name !== ZIP_NAME);
      expect(others.length).toBeLessThanOrEqual(1);
      for (const name of others) expect(name).toMatch(TEMPORARY_NAME);

      const line = stored ? alreadyPresent(size) : downloaded(size);
      expect(await runCopy(w, copy)).toEqual(doneWith(line));
      expect(isValid(w)).toBe(true);
    }
  });
});

describe("TE10 SIGUSR1 while the copy waits for the half server", { timeout: GENEROUS_MS }, () => {
  /** Port 0 lets the system choose a free one, so that tests at the same time do not disturb each other. */
  const FREE_INSPECTOR_PORT = "--inspect-port=0";
  const LISTENING = "Debugger listening";

  it("opens no inspector and no port, and the command goes on; a program without the flag does open an inspector", async () => {
    // First a program without the flag: this test can see an inspector, and how long one takes.
    const program = join(tempDir(), "waits.mjs");
    writeFileSync(program, 'setInterval(() => {}, 1_000);\nconsole.log("ready");\n');
    const other = startNode([FREE_INSPECTOR_PORT, program]);
    await waitUntil("the program runs", () => other.out() === "ready\n");
    expect(listeningPorts(other.pid)).toEqual([]);
    const asked = performance.now();
    other.child.kill("SIGUSR1");
    await waitUntil("the program has an inspector", () => other.err().includes(LISTENING));
    expect(listeningPorts(other.pid)).toHaveLength(1);
    const watchMs = Math.ceil(Math.max(1_000, 5 * (performance.now() - asked)));

    const command = await startWaiting(await machine(), [FREE_INSPECTOR_PORT, FLAG]);
    command.child.kill("SIGUSR1");
    await pause(watchMs);
    expect(command.hasEnded()).toBe(false);
    expect(listeningPorts(command.pid)).toEqual([]);

    command.child.kill("SIGTERM");
    // The whole of stderr, so there was no inspector at any moment.
    expect(await command.outcome).toEqual(endedBy("SIGTERM"));
  });
});
